package mounts

import (
	"sync"
	"time"

	"github.com/gsxhnd/ourboros/internal/core"
	"github.com/gsxhnd/ourboros/internal/events"
	"github.com/gsxhnd/ourboros/internal/rclone"
	"github.com/gsxhnd/ourboros/internal/workspace"
)

type Status string

const (
	StatusStarting Status = "starting"
	StatusMounted  Status = "mounted"
	StatusStopping Status = "stopping"
	StatusStopped  Status = "stopped"
	StatusFailed   Status = "failed"
)

type Snapshot struct {
	EdgeID   string  `json:"edge_id"`
	Status   Status  `json:"status"`
	Source   string  `json:"source"`
	Target   string  `json:"target"`
	ExitCode *int    `json:"exit_code,omitempty"`
	Error    *string `json:"error,omitempty"`
}

type mountInstance struct {
	snapshot Snapshot
	spawn    *rclone.SpawnedMount
}

type Supervisor struct {
	mu sync.Mutex
	// opMu 串行化同一个挂载的 Start/Stop：没有它，Stop 可能落在 Start 的
	// Starting 窗口里（此时 spawn 还是 nil），被当成“没有进程可停”直接
	// 返回成功，随后 Start 继续完成，用户的停止请求就被静默吞掉。
	opMu   sync.Mutex
	items  map[string]*mountInstance
	events *events.Bus
	rc     *rclone.Supervisor
	ws     *workspace.Store
}

func New(bus *events.Bus, rc *rclone.Supervisor, ws *workspace.Store) *Supervisor {
	return &Supervisor{items: map[string]*mountInstance{}, events: bus, rc: rc, ws: ws}
}

func (s *Supervisor) List() []Snapshot {
	doc := s.ws.Get()
	s.mu.Lock()
	defer s.mu.Unlock()
	mounts := []Snapshot{}
	for _, edge := range doc.Edges {
		if edge.Kind != workspace.EdgeMount {
			continue
		}
		if item, ok := s.items[edge.ID]; ok {
			mounts = append(mounts, item.snapshot)
			continue
		}
		mounts = append(mounts, Snapshot{
			EdgeID: edge.ID,
			Status: StatusStopped,
			Source: s.nodeDisplay(doc, edge.Source),
			Target: s.nodeDisplay(doc, edge.Target),
		})
	}
	return mounts
}

// nodeDisplay keeps snapshots consistent before a mount starts: the API
// exposes display strings after Start, not internal node IDs.
func (s *Supervisor) nodeDisplay(doc workspace.Document, nodeID string) string {
	node := doc.Node(nodeID)
	if node == nil {
		return nodeID
	}
	locator, err := node.Locator(s.ws.Home())
	if err != nil {
		return nodeID
	}
	return locator.Display()
}

func (s *Supervisor) IsActive(edgeID string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	item, ok := s.items[edgeID]
	if !ok {
		return false
	}
	switch item.snapshot.Status {
	case StatusStarting, StatusMounted, StatusStopping:
		return true
	default:
		return false
	}
}

func (s *Supervisor) Start(edgeID string) (Snapshot, error) {
	s.opMu.Lock()
	defer s.opMu.Unlock()
	doc := s.ws.Get()
	edge := doc.Edge(edgeID)
	if edge == nil {
		return Snapshot{}, core.NotFound("edge " + edgeID)
	}
	if edge.Kind != workspace.EdgeMount {
		return Snapshot{}, core.InvalidRequest("edge " + edgeID + " is not a mount edge")
	}
	sourceNode := doc.Node(edge.Source)
	if sourceNode == nil {
		return Snapshot{}, core.NotFound("node " + edge.Source)
	}
	targetNode := doc.Node(edge.Target)
	if targetNode == nil {
		return Snapshot{}, core.NotFound("node " + edge.Target)
	}
	if sourceNode.Kind != workspace.NodeRemote || targetNode.Kind != workspace.NodeLocal {
		return Snapshot{}, core.InvalidRequest("mount edges must go from a remote source to a local target")
	}
	home := s.ws.Home()
	source, err := sourceNode.Locator(home)
	if err != nil {
		return Snapshot{}, err
	}
	target, err := targetNode.Locator(home)
	if err != nil {
		return Snapshot{}, err
	}
	s.mu.Lock()
	if item, ok := s.items[edgeID]; ok && (item.snapshot.Status == StatusStarting || item.snapshot.Status == StatusMounted) {
		s.mu.Unlock()
		return Snapshot{}, core.Conflict("edge " + edgeID + " is already mounted")
	}
	snapshot := Snapshot{
		EdgeID: edgeID,
		Status: StatusStarting,
		Source: source.Display(),
		Target: target.Display(),
	}
	s.items[edgeID] = &mountInstance{snapshot: snapshot}
	s.mu.Unlock()
	s.emit(snapshot)

	spawned, err := rclone.SpawnMount(s.rc.Settings(), source, target.FS, mountExtraOptions(edge.Mount))
	if err != nil {
		failed := snapshot
		failed.Status = StatusFailed
		message := err.Error()
		failed.Error = &message
		s.store(edgeID, failed, nil)
		s.emit(failed)
		return Snapshot{}, err
	}
	if !waitRunning(spawned, mountStartGrace, mountStartStep) {
		message := rclone.DrainStderr(spawned.Stderr)
		if message == "" {
			message = "rclone mount exited immediately"
		}
		failed := snapshot
		failed.Status = StatusFailed
		failed.ExitCode = spawned.ExitCode()
		failed.Error = &message
		s.store(edgeID, failed, nil)
		s.emit(failed)
		return failed, nil
	}
	mounted := snapshot
	mounted.Status = StatusMounted
	s.store(edgeID, mounted, spawned)
	s.emit(mounted)
	core.Go("mounts.watch", func() { s.watch(edgeID) })
	return mounted, nil
}

// mountExtraOptions turns a validated per-mount override into rclone flags.
// Empty means the platform default stays in effect.
func mountExtraOptions(config *workspace.MountConfig) []string {
	if config == nil || config.VFSCacheMode == "" {
		return nil
	}
	return []string{"--vfs-cache-mode", config.VFSCacheMode}
}

// mountStartGrace is the settle window a mount process gets before we
// declare it mounted. One that exits inside the window is reported as failed
// with its buffered stderr; one that survives is treated healthy and handed to
// watch. It is a variable only so tests can widen it on loaded machines.
var mountStartGrace = 400 * time.Millisecond

const mountStartStep = 25 * time.Millisecond

// waitRunning reports whether the mount process is still alive after the
// settle window. It returns as soon as the process exits, so a mount that
// fails fast (bad remote, bad mount point) surfaces in tens of milliseconds
// instead of always paying the whole grace period.
func waitRunning(spawned *rclone.SpawnedMount, grace, step time.Duration) bool {
	deadline := time.Now().Add(grace)
	for {
		if spawned.Exited() {
			return false
		}
		if !time.Now().Before(deadline) {
			return true
		}
		time.Sleep(step)
	}
}

func (s *Supervisor) Stop(edgeID string) (Snapshot, error) {
	s.opMu.Lock()
	defer s.opMu.Unlock()
	s.mu.Lock()
	item, ok := s.items[edgeID]
	if !ok {
		s.mu.Unlock()
		return Snapshot{}, core.NotFound("mount " + edgeID)
	}
	item.snapshot.Status = StatusStopping
	spawn := item.spawn
	s.mu.Unlock()
	if spawn != nil {
		spawn.Stop()
	}
	s.mu.Lock()
	item.snapshot.Status = StatusStopped
	if spawn != nil {
		item.snapshot.ExitCode = spawn.ExitCode()
	}
	item.snapshot.Error = nil
	item.spawn = nil
	snapshot := item.snapshot
	s.mu.Unlock()
	s.emit(snapshot)
	return snapshot, nil
}

// StopAll unmounts every mount that currently has a live rclone process. It is
// called on shutdown so rclone mount children never outlive Ourboros.
func (s *Supervisor) StopAll() {
	s.mu.Lock()
	active := make([]string, 0, len(s.items))
	for edgeID, item := range s.items {
		// Starting 也要停：此时 spawn 尚未写入，但 Start 持有 opMu，
		// 这里的 Stop 会排在它后面，等进程落地后立即停掉。
		if item.spawn != nil || item.snapshot.Status == StatusStarting || item.snapshot.Status == StatusMounted {
			active = append(active, edgeID)
		}
	}
	s.mu.Unlock()
	for _, edgeID := range active {
		_, _ = s.Stop(edgeID)
	}
}

// watchInterval is the fallback pace of the mount watcher. The primary signal
// is the process exit channel; the interval only re-checks liveness in case
// the channel is missed (for example when Stop ran concurrently).
const watchInterval = 750 * time.Millisecond

func (s *Supervisor) watch(edgeID string) {
	for {
		s.mu.Lock()
		item, ok := s.items[edgeID]
		if !ok || item.snapshot.Status != StatusMounted || item.spawn == nil {
			s.mu.Unlock()
			return
		}
		spawn := item.spawn
		exited := spawn.Done()
		s.mu.Unlock()

		select {
		case <-exited:
			// 进程已退出，确认仍是当前 mount 的进程且未被 Stop 抢先处理。
			s.mu.Lock()
			item, ok := s.items[edgeID]
			stillMounted := ok && item.spawn == spawn && item.snapshot.Status == StatusMounted
			if stillMounted {
				item.snapshot.Status = StatusFailed
				item.snapshot.ExitCode = spawn.ExitCode()
				message := "rclone mount exited unexpectedly"
				item.snapshot.Error = &message
				item.spawn = nil
				snapshot := item.snapshot
				s.mu.Unlock()
				s.emit(snapshot)
				return
			}
			s.mu.Unlock()
			return
		case <-time.After(watchInterval):
			// fallback 轮询：Alive 则回到循环重新取最新的状态与进程句柄。
		}
	}
}

func (s *Supervisor) store(edgeID string, snapshot Snapshot, spawn *rclone.SpawnedMount) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.items[edgeID] = &mountInstance{snapshot: snapshot, spawn: spawn}
}

func (s *Supervisor) emit(snapshot Snapshot) {
	if s.events != nil {
		s.events.Publish(events.NameMount, snapshot)
	}
}
