package jobs

import (
	"context"
	"sort"
	"sync"
	"time"

	"github.com/gsxhnd/ourboros/internal/core"
	"github.com/gsxhnd/ourboros/internal/events"
	"github.com/gsxhnd/ourboros/internal/rclone"
)

type record struct {
	snapshot    Snapshot
	rcloneJobID *int64
	bwlimit     string
	// limitBytes 是单次大小上限（字节，0 表示不限）。rclone 自身的
	// MaxTransfer 检查对服务器端复制等路径不可靠，因此由轮询器按任务
	// 分组的统计字节在达到上限时主动 job/stop。
	limitBytes     int64
	limitDisplay   string
	limitTriggered bool
	// done 在 poller 完全退出后关闭；poller 退出前会同步完成 onFinish
	// 持久化（工作区、历史），因此 Stop 等到它关闭就能保证收尾已经落盘。
	// 没有 poller 的记录为 nil。
	done chan struct{}
	// dryRunLogPath/Offset 记录托管的 rclone JSON 日志里本次预演的起始位置，
	// 收尾时从这里读取全部 skipped 变更（core/transferred 只保留最近 100 条）。
	dryRunLogPath   string
	dryRunLogOffset int64
}

// maxFinishedJobs 限制已完成任务的保留数量，避免长期运行的实例无限累积快照。
const maxFinishedJobs = 100

type Store struct {
	mu           sync.Mutex
	jobs         map[string]*record
	runningEdges map[string]struct{}
	events       *events.Bus
	ctx          context.Context
	// rc 是共享的 rclone supervisor，用于下发任务与调整进程全局限速。
	rc *rclone.Supervisor
	// onStart 在任务启动时被调用（状态 running、RC 调用之前），让调用方
	// 把执行历史记进自己的持久层。可为 nil。
	onStart StartFunc
	// onFinish 在任务以终态收尾后被调用，把结果交给调用方持久化。可为 nil。
	onFinish FinishFunc
	// bwMu 串行化“计算目标限速 + 下发 RC 调用”这对操作：rclone 的限速是
	// 进程全局的，计算与调用分开加锁会让两个并发 reapply 的网络完成顺序
	// 与记账顺序不一致，之后 desired == applied 命中便不再纠正。
	bwMu sync.Mutex
	// appliedBwLimit 记录当前已应用到 rclone 的限速值，避免重复下发相同设置。
	appliedBwLimit string
	// appliedOK 为 false 时表示上一次下发失败（或尚未下发过），
	// appliedBwLimit 不可信，需要重新计算。
	appliedOK bool
	// dryRunActive 保证同一时间只跑一个预演：预演清单从共享 rclone 日志
	// 的偏移窗口读取，并发预演的变更会互相串台。
	dryRunActive bool
}

// Quiesce 等待仍在收尾的 poller 退出（最多 timeout）。关停时先让它们把
// 任务结局写进工作区与历史，再关闭 bbolt，否则并发的 onFinish 会以
// ErrDatabaseNotOpen 失败，运行记录只能在下次启动时被改写成 interrupted。
func (s *Store) Quiesce(timeout time.Duration) {
	s.mu.Lock()
	dones := make([]<-chan struct{}, 0, len(s.jobs))
	for _, record := range s.jobs {
		if record.done != nil {
			dones = append(dones, record.done)
		}
	}
	s.mu.Unlock()
	if len(dones) == 0 {
		return
	}
	deadline := time.After(timeout)
	for _, done := range dones {
		select {
		case <-done:
		case <-deadline:
			return
		case <-s.ctx.Done():
			// ctx 已取消：poller 会自行退出，最多再等一轮。
			select {
			case <-done:
			case <-time.After(time.Second):
			}
			return
		}
	}
}

// StartFunc receives a job's initial snapshot (status running) before the
// rclone call. Callers record the run in their own persistence behind it, so
// this package never writes history itself. Even a start that fails against
// RC is reported: finish() fires synchronously right after the failure.
type StartFunc func(snapshot Snapshot)

// FinishFunc receives a job's final snapshot. The scheduler's persistence
// lives behind it so this package never writes to the workspace itself.
type FinishFunc func(edgeID string, snapshot Snapshot)

// New builds a Store that talks to rc. onStart and onFinish may be nil.
func New(ctx context.Context, bus *events.Bus, rc *rclone.Supervisor, onStart StartFunc, onFinish FinishFunc) *Store {
	if ctx == nil {
		ctx = context.Background()
	}
	return &Store{
		rc:           rc,
		onStart:      onStart,
		onFinish:     onFinish,
		jobs:         map[string]*record{},
		runningEdges: map[string]struct{}{},
		events:       bus,
		ctx:          ctx,
	}
}

func (s *Store) List() []Snapshot {
	s.mu.Lock()
	defer s.mu.Unlock()
	jobs := make([]Snapshot, 0, len(s.jobs))
	for _, record := range s.jobs {
		jobs = append(jobs, record.snapshot)
	}
	sort.Slice(jobs, func(i, j int) bool { return jobs[i].StartedAt.After(jobs[j].StartedAt) })
	return jobs
}

func (s *Store) Get(id string) (Snapshot, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	record, ok := s.jobs[id]
	if !ok {
		return Snapshot{}, core.NotFound("job " + id)
	}
	return record.snapshot, nil
}

func (s *Store) IsRunning(edgeID string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	_, ok := s.runningEdges[edgeID]
	return ok
}

// Ready reports whether the shared rclone session is usable. The scheduler
// checks it before launching a due task so a stopped rclone does not create a
// failed run (and notification) on every tick.
func (s *Store) Ready() bool {
	return s.rc != nil && s.rc.Status().Running
}

func (s *Store) fail(id, message string) {
	s.mu.Lock()
	edgeID := ""
	if record, ok := s.jobs[id]; ok {
		edgeID = record.snapshot.EdgeID
	}
	s.mu.Unlock()
	_, _ = s.finish(id, edgeID, StatusFailed, &message, nil, nil)
}

// transition moves a job to a terminal state exactly once. Later calls (for
// example a poller that observed the job finishing just after it was cancelled)
// return the existing snapshot unchanged, so they cannot overwrite the final
// status or release the edge lock now held by a newer job on the same edge.
// changed reports whether this call performed the transition; callers decide
// whether to persist and emit.
func (s *Store) transition(id, edgeID string, status Status, message *string, progress *Progress, log []LogEntry, logTruncated bool) (snapshot Snapshot, changed bool, err error) {
	s.mu.Lock()
	record, ok := s.jobs[id]
	if !ok {
		s.mu.Unlock()
		return Snapshot{}, false, core.NotFound("job " + id)
	}
	if record.snapshot.Status.Terminal() {
		snapshot := record.snapshot
		s.mu.Unlock()
		return snapshot, false, nil
	}
	delete(s.runningEdges, edgeID)
	record.snapshot.Status = status
	record.snapshot.Error = message
	record.snapshot.Log = log
	record.snapshot.LogTruncated = logTruncated
	if record.snapshot.DryRun {
		s.dryRunActive = false
	}
	now := time.Now().UTC()
	record.snapshot.FinishedAt = &now
	if progress != nil {
		record.snapshot.Progress = *progress
	}
	snapshot = record.snapshot
	s.mu.Unlock()
	s.pruneFinished()
	s.reapplyBwLimit()
	return snapshot, true, nil
}

// finish transitions a job to a terminal state, persists it through onFinish
// and publishes the snapshot. It is used by paths without captured logs (start
// failures, rclone disappearing, cancel fallback); finishAndNotify additionally
// captures transfer and dry-run logs before transitioning.
func (s *Store) finish(id, edgeID string, status Status, message *string, progress *Progress, log []LogEntry) (Snapshot, error) {
	snapshot, changed, err := s.transition(id, edgeID, status, message, progress, log, false)
	if err != nil {
		return snapshot, err
	}
	if changed {
		// Every terminal transition must reach onFinish, including start
		// failures, rclone disappearing and the cancel fallback. Otherwise the
		// history row stays "running" and the task's last_result is stale.
		s.notifyFinished(edgeID, snapshot)
		s.emit(snapshot)
	}
	return snapshot, nil
}

// pruneFinished keeps at most maxFinishedJobs terminal jobs, dropping the
// oldest ones. Running jobs are never dropped.
func (s *Store) pruneFinished() {
	s.mu.Lock()
	defer s.mu.Unlock()
	var finished []string
	for id, record := range s.jobs {
		if record.snapshot.Status.Terminal() {
			finished = append(finished, id)
		}
	}
	if len(finished) <= maxFinishedJobs {
		return
	}
	sort.Slice(finished, func(i, j int) bool {
		return s.jobs[finished[i]].snapshot.StartedAt.Before(s.jobs[finished[j]].snapshot.StartedAt)
	})
	for _, id := range finished[:len(finished)-maxFinishedJobs] {
		delete(s.jobs, id)
	}
}

func (s *Store) notifyFinished(edgeID string, snapshot Snapshot) {
	if s.onFinish != nil {
		s.onFinish(edgeID, snapshot)
	}
}

func (s *Store) notifyStarted(snapshot Snapshot) {
	if s.onStart != nil {
		s.onStart(snapshot)
	}
}

func (s *Store) emit(snapshot Snapshot) {
	if s.events != nil {
		s.events.Publish(events.NameJob, snapshot)
	}
}

// currentStatus 在锁内读取一次快照状态；记录不存在时返回 queued（非取消态）。
func (s *Store) currentStatus(jobID string) Status {
	s.mu.Lock()
	defer s.mu.Unlock()
	record, ok := s.jobs[jobID]
	if !ok {
		return StatusQueued
	}
	return record.snapshot.Status
}
