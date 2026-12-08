package jobs

import (
	"context"
	"testing"
	"time"

	"github.com/gsxhnd/ourboros/internal/events"
	"github.com/gsxhnd/ourboros/internal/paths"
	"github.com/gsxhnd/ourboros/internal/rclone"
	"github.com/gsxhnd/ourboros/internal/workspace"
)

func unixTime(unix int) time.Time {
	return time.Unix(int64(unix), 0).UTC()
}

// A poller that notices a job finished after it was cancelled must not
// overwrite the cancelled status, nor release the edge lock that a newer job
// on the same edge now holds.
func TestFinishIsIdempotentAndKeepsNewerEdgeLock(t *testing.T) {
	store := New(context.Background(), events.New(), nil, nil, nil)
	const edge = "edge-1"

	store.jobs["old"] = &record{snapshot: Snapshot{ID: "old", EdgeID: edge, Status: StatusRunning}}
	store.runningEdges[edge] = struct{}{}
	if _, err := store.finish("old", edge, StatusCancelled, nil, nil, nil); err != nil {
		t.Fatalf("cancel old job: %v", err)
	}

	// A new job starts on the same edge once the old one is cancelled.
	store.jobs["new"] = &record{snapshot: Snapshot{ID: "new", EdgeID: edge, Status: StatusRunning}}
	store.runningEdges[edge] = struct{}{}

	// The old job's poller reports success late.
	snapshot, err := store.finish("old", edge, StatusSucceeded, nil, nil, nil)
	if err != nil {
		t.Fatalf("late finish: %v", err)
	}
	if snapshot.Status != StatusCancelled {
		t.Fatalf("status overwritten: got %q, want %q", snapshot.Status, StatusCancelled)
	}
	if !store.IsRunning(edge) {
		t.Fatal("late finish of old job released the lock held by the new job")
	}
}

// 多余的已完成任务裁剪掉最旧的一批，且永远不会裁掉正在运行的任务。
func TestPruneFinishedKeepsNewestAndRunning(t *testing.T) {
	store := New(context.Background(), events.New(), nil, nil, nil)
	const edge = "edge-1"

	// 3 finished jobs beyond the cap plus one that is still running and older.
	oldIDs := []string{}
	for i := 0; i < maxFinishedJobs+2; i++ {
		id := "done-" + string(rune('a'+i))
		snapshot := Snapshot{
			ID:        id,
			EdgeID:    edge,
			Status:    StatusSucceeded,
			StartedAt: unixTime(i),
		}
		store.jobs[id] = &record{snapshot: snapshot}
		oldIDs = append(oldIDs, id)
	}
	running := Snapshot{ID: "running", EdgeID: edge, Status: StatusRunning, StartedAt: unixTime(0)}
	store.jobs["running"] = &record{snapshot: running}

	store.pruneFinished()

	for _, id := range oldIDs[:2] {
		if _, ok := store.jobs[id]; ok {
			t.Fatalf("oldest finished job %q should have been pruned", id)
		}
	}
	if _, ok := store.jobs["running"]; !ok {
		t.Fatal("running job must never be pruned")
	}
	remaining := 0
	for _, record := range store.jobs {
		if record.snapshot.Status.Terminal() {
			remaining++
		}
	}
	if remaining > maxFinishedJobs {
		t.Fatalf("finished jobs = %d, want <= %d", remaining, maxFinishedJobs)
	}
}

// 取消中的任务不应被 poller 的失败判定覆盖成 failed，最终应为 cancelled。
func TestReconcileCancel(t *testing.T) {
	if got := reconcileCancel(StatusCancelling, StatusFailed); got != StatusCancelled {
		t.Fatalf("reconcileCancel(cancelling, failed) = %q", got)
	}
	if got := reconcileCancel(StatusCancelling, StatusSucceeded); got != StatusCancelled {
		t.Fatalf("reconcileCancel(cancelling, succeeded) = %q", got)
	}
	if got := reconcileCancel(StatusRunning, StatusPartialFailed); got != StatusPartialFailed {
		t.Fatalf("reconcileCancel(running, partial) = %q", got)
	}
}

// waitForTerminal 在任务运行期间超时返回 false；任务终态后立即返回快照。
func TestWaitForTerminal(t *testing.T) {
	store := New(context.Background(), events.New(), nil, nil, nil)
	store.jobs["j"] = &record{snapshot: Snapshot{ID: "j", EdgeID: "e", Status: StatusRunning}}

	if _, ok := store.waitForTerminal("j", 50*time.Millisecond); ok {
		t.Fatal("running job must not be reported terminal")
	}

	store.finish("j", "e", StatusSucceeded, nil, nil, nil)
	snapshot, ok := store.waitForTerminal("j", time.Second)
	if !ok || snapshot.Status != StatusSucceeded {
		t.Fatalf("ok=%v status=%q", ok, snapshot.Status)
	}
}

// waitForTerminal 感知 context 取消，避免关停时阻塞 cancelWait。
func TestWaitForTerminalHonorsContext(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	store := New(ctx, events.New(), nil, nil, nil)
	store.jobs["j"] = &record{snapshot: Snapshot{ID: "j", Status: StatusRunning}}
	cancel()
	if _, ok := store.waitForTerminal("j", 5*time.Second); ok {
		t.Fatal("cancelled context must stop the wait")
	}
}

// 启动时 rclone 不可用也要走完一遍持久化：历史行不能停在 running，
// 任务卡片也不能继续显示上一次的 last_result。
func TestStartFailureNotifiesFinish(t *testing.T) {
	var started, finished int
	var gotEdge string
	var gotSnapshot Snapshot
	store := New(context.Background(), events.New(), rclone.NewSupervisor(rclone.Settings{}),
		func(Snapshot) { started++ },
		func(edge string, snapshot Snapshot) {
			gotEdge = edge
			gotSnapshot = snapshot
			finished++
		})

	_, err := store.Start("edge-1", workspace.OpCopy, locatorFor("/tmp/src", ""), locatorFor("/tmp/dst", ""), Options{})
	if err == nil {
		t.Fatal("expected a start failure while rclone is not running")
	}
	if started != 1 || finished != 1 {
		t.Fatalf("callbacks started=%d finished=%d", started, finished)
	}
	if gotEdge != "edge-1" || gotSnapshot.Status != StatusFailed {
		t.Fatalf("finish got (%q, %+v)", gotEdge, gotSnapshot)
	}
}

// Stop 必须等 poller 退出（onFinish 写完工作区与历史）后再返回，否则调用方
// 的清理流程会与收尾写入竞争同一个数据目录。
func TestStopWaitsForPollerToSettle(t *testing.T) {
	store := New(context.Background(), events.New(), nil, nil, nil)
	done := make(chan struct{})
	store.jobs["j"] = &record{
		snapshot: Snapshot{ID: "j", EdgeID: "e", Status: StatusSucceeded},
		done:     done,
	}

	returned := make(chan struct{})
	go func() {
		_, _ = store.Stop("j")
		close(returned)
	}()
	select {
	case <-returned:
		t.Fatal("Stop returned before the poller settled")
	case <-time.After(50 * time.Millisecond):
	}

	close(done)
	select {
	case <-returned:
	case <-time.After(time.Second):
		t.Fatal("Stop did not return after the poller settled")
	}
}

// 没有 rclone 任务 ID 的记录：Stop 会先发 cancelling 事件，再快速收尾为 cancelled。
func TestStopFastPathWithoutRcloneJobID(t *testing.T) {
	bus := events.New()
	sub, done := bus.Subscribe()
	defer done()
	var finished Snapshot
	store := New(context.Background(), bus, nil, nil, func(_ string, snapshot Snapshot) {
		finished = snapshot
	})
	store.jobs["j"] = &record{snapshot: Snapshot{ID: "j", EdgeID: "e", Status: StatusRunning}}
	store.runningEdges["e"] = struct{}{}

	snapshot, err := store.Stop("j")
	if err != nil {
		t.Fatal(err)
	}
	if snapshot.Status != StatusCancelled {
		t.Fatalf("status %q", snapshot.Status)
	}
	if store.IsRunning("e") {
		t.Fatal("edge lock must be released")
	}
	if finished.Status != StatusCancelled {
		t.Fatalf("cancel fallback did not persist: %+v", finished)
	}
	select {
	case ev := <-sub:
		if ev.Name != events.NameJob {
			t.Fatalf("event name %q", ev.Name)
		}
		s := ev.Payload.(Snapshot)
		if s.Status != StatusCancelling && s.Status != StatusCancelled {
			t.Fatalf("event status %q", s.Status)
		}
	default:
		t.Fatal("cancelling snapshot was never emitted")
	}
}

// 记录存在 rclone 任务 ID 时，Stop 等待 poller 收尾；这里只覆盖 awaitJobID
// 的竞态窗口行为（完整链路需要真实 rclone）。
func TestAwaitJobID(t *testing.T) {
	store := New(context.Background(), events.New(), nil, nil, nil)
	const id int64 = 42
	store.jobs["j"] = &record{snapshot: Snapshot{ID: "j", EdgeID: "e", Status: StatusRunning}}
	store.runningEdges["e"] = struct{}{}

	// jobid 未落账：awaitJobID 超时返回 nil。
	if got := store.awaitJobID("j", 30*time.Millisecond); got != nil {
		t.Fatalf("unexpected id %v", got)
	}
	// 落账后立即可取。
	store.mu.Lock()
	jobID := id
	store.jobs["j"].rcloneJobID = &jobID
	store.mu.Unlock()
	if got := store.awaitJobID("j", time.Second); got == nil || *got != id {
		t.Fatalf("got %v", got)
	}
}

func TestBuildJobBodyOneWay(t *testing.T) {
	source := locatorFor("/tmp/src", "")
	target := locatorFor("/tmp/dst", "")
	body := buildJobBody("copy", source, target, Options{}, "group-1")
	if body["srcFs"] != "/tmp/src" || body["dstFs"] != "/tmp/dst" {
		t.Fatalf("unexpected body %v", body)
	}
	if body["_async"] != true || body["_group"] != "group-1" {
		t.Fatalf("unexpected async fields %v", body)
	}
	if _, ok := body["_config"]; ok {
		t.Fatal("unexpected _config without options")
	}
}

func TestBuildJobBodyMaxTransfer(t *testing.T) {
	source := locatorFor("/tmp/src", "")
	target := locatorFor("/tmp/dst", "")
	body := buildJobBody("sync", source, target, Options{MaxTransfer: "1GiB"}, "group-1")
	config, ok := body["_config"].(map[string]any)
	if !ok {
		t.Fatalf("missing _config %v", body)
	}
	if config["MaxTransfer"] != "1GiB" || config["CutoffMode"] != "HARD" {
		t.Fatalf("unexpected config %v", config)
	}
	// "off" 表示不限，不应携带 _config。
	body = buildJobBody("sync", source, target, Options{MaxTransfer: "off"}, "group-1")
	if _, ok := body["_config"]; ok {
		t.Fatalf("off should omit _config %v", body)
	}
}

func TestBuildJobBodyBisync(t *testing.T) {
	source := locatorFor("/tmp/src", "")
	target := locatorFor("remote", "docs")
	body := buildJobBody("bisync", source, target, Options{}, "group-1")
	if body["path1"] != "/tmp/src" || body["path2"] != "remote:docs" {
		t.Fatalf("unexpected bisync body %v", body)
	}
	if _, ok := body["resync"]; ok {
		t.Fatal("resync should be omitted by default")
	}
	body = buildJobBody("bisync", source, target, Options{Resync: true}, "group-1")
	if body["resync"] != true {
		t.Fatalf("resync flag missing %v", body)
	}
	if _, ok := body["srcFs"]; ok {
		t.Fatal("bisync must not send srcFs")
	}
}

func TestBuildJobBodyFilters(t *testing.T) {
	source := locatorFor("/tmp/src", "")
	target := locatorFor("/tmp/dst", "")
	body := buildJobBody("copy", source, target, Options{
		Filters: &workspace.SyncFilters{
			Include: []string{"photos/**"},
			Exclude: []string{"*.tmp", "cache/**"},
			MinSize: "10M",
			MaxSize: "1GiB",
		},
	}, "group-1")
	filter, ok := body["_filter"].(map[string]any)
	if !ok {
		t.Fatalf("missing _filter %v", body)
	}
	include, ok := filter["IncludeRule"].([]string)
	if !ok || len(include) != 1 || include[0] != "photos/**" {
		t.Fatalf("unexpected include %v", filter["IncludeRule"])
	}
	exclude, ok := filter["ExcludeRule"].([]string)
	if !ok || len(exclude) != 2 {
		t.Fatalf("unexpected exclude %v", filter["ExcludeRule"])
	}
	if filter["MinSize"] != "10M" || filter["MaxSize"] != "1GiB" {
		t.Fatalf("unexpected sizes %v", filter)
	}

	// 空过滤器不下发 _filter。
	body = buildJobBody("copy", source, target, Options{Filters: &workspace.SyncFilters{}}, "group-1")
	if _, ok := body["_filter"]; ok {
		t.Fatalf("empty filters should omit _filter %v", body)
	}
}

func TestBuildJobBodyDryRunAndChecksum(t *testing.T) {
	source := locatorFor("/tmp/src", "")
	target := locatorFor("/tmp/dst", "")
	body := buildJobBody("sync", source, target, Options{DryRun: true, Checksum: true}, "group-1")
	config, ok := body["_config"].(map[string]any)
	if !ok {
		t.Fatalf("missing _config %v", body)
	}
	if config["DryRun"] != true || config["CheckSum"] != true {
		t.Fatalf("unexpected config %v", config)
	}
	if disabled, ok := config["DisableFeatures"].([]string); !ok || len(disabled) != 1 || disabled[0] != "DirMove" {
		t.Fatalf("dry-run should disable DirMove to list files, got %v", config["DisableFeatures"])
	}
	body = buildJobBody("sync", source, target, Options{}, "group-1")
	if _, ok := body["_config"]; ok {
		t.Fatalf("plain run should omit _config %v", body)
	}
}

func TestBuildJobBodyTuning(t *testing.T) {
	source := locatorFor("/tmp/src", "")
	target := locatorFor("/tmp/dst", "")
	transfers := uint(2)
	checkers := uint(4)
	maxDelete := uint(100)
	body := buildJobBody("sync", source, target, Options{
		Tuning: &workspace.SyncTuning{
			Transfers:      &transfers,
			Checkers:       &checkers,
			MaxDelete:      &maxDelete,
			SizeOnly:       true,
			NoTraverse:     true,
			IgnoreExisting: true,
			Immutable:      true,
		},
	}, "group-1")
	config, ok := body["_config"].(map[string]any)
	if !ok {
		t.Fatalf("missing _config %v", body)
	}
	for key, want := range map[string]any{
		"Transfers": uint(2), "Checkers": uint(4), "MaxDelete": uint(100),
		"SizeOnly": true, "NoTraverse": true, "IgnoreExisting": true, "Immutable": true,
	} {
		if config[key] != want {
			t.Fatalf("_config[%s] = %v, want %v", key, config[key], want)
		}
	}

	// 未设置 tuning 时不带 _config。
	body = buildJobBody("sync", source, target, Options{}, "group-1")
	if _, ok := body["_config"]; ok {
		t.Fatalf("no tuning should omit _config %v", body)
	}
}

func TestMinBwLimit(t *testing.T) {
	if got := minBwLimit(nil); got != "" {
		t.Fatalf("empty list should be unlimited, got %q", got)
	}
	if got := minBwLimit([]string{"", "off"}); got != "" {
		t.Fatalf("off values should be ignored, got %q", got)
	}
	if got := minBwLimit([]string{"10MiB", "1M", "5G"}); got != "1M" {
		t.Fatalf("expected smallest limit, got %q", got)
	}
	if got := minBwLimit([]string{"bogus", "2G"}); got != "2G" {
		t.Fatalf("unparsable values should be skipped, got %q", got)
	}
}

func locatorFor(fs, remote string) paths.Locator {
	if remote != "" {
		return paths.Locator{Kind: paths.KindRemote, FS: fs, Remote: remote}
	}
	return paths.Locator{Kind: paths.KindLocal, FS: fs}
}

func TestMaxTransferLimit(t *testing.T) {
	if bytes, display := maxTransferLimit(Options{}); bytes != 0 || display != "" {
		t.Fatalf("empty options should have no limit, got %d %q", bytes, display)
	}
	if bytes, display := maxTransferLimit(Options{MaxTransfer: "off"}); bytes != 0 || display != "" {
		t.Fatalf("off should have no limit, got %d %q", bytes, display)
	}
	bytes, display := maxTransferLimit(Options{MaxTransfer: "300k"})
	if bytes != 300*1024 || display != "300k" {
		t.Fatalf("unexpected limit %d %q", bytes, display)
	}
	if bytes, _ := maxTransferLimit(Options{MaxTransfer: "bogus"}); bytes != 0 {
		t.Fatalf("bogus value should be no limit, got %d", bytes)
	}
}

// notifyFinished 负责把终态交给调用方持久化；finish 在广播 SSE 前调用它，
// 保证订阅者看到终态时执行历史已经落盘。
func TestNotifyFinishedCallsOnFinish(t *testing.T) {
	var gotEdge string
	var got Snapshot
	store := New(context.Background(), events.New(), nil, nil, func(edgeID string, snapshot Snapshot) {
		gotEdge, got = edgeID, snapshot
	})
	store.notifyFinished("edge-1", Snapshot{ID: "j1", Status: StatusSucceeded})
	if gotEdge != "edge-1" || got.ID != "j1" || got.Status != StatusSucceeded {
		t.Fatalf("callback got (%q, %+v)", gotEdge, got)
	}
}

func TestNotifyFinishedToleratesNilCallback(t *testing.T) {
	store := New(context.Background(), events.New(), nil, nil, nil)
	store.notifyFinished("edge-1", Snapshot{ID: "j1"}) // must not panic
}

// 预演与普通同步都关心删除数量：core/stats 的 deletes 必须进入进度快照。
func TestParseStatsReadsDeletes(t *testing.T) {
	progress := parseStats(map[string]any{
		"bytes":     float64(10),
		"transfers": float64(2),
		"deletes":   float64(3),
		"checks":    float64(4),
	})
	if progress.Deletes != 3 {
		t.Fatalf("deletes = %d, want 3", progress.Deletes)
	}
	if progress.Transfers != 2 || progress.Checks != 4 {
		t.Fatalf("progress = %+v", progress)
	}
}
