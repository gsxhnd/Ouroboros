package app

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/gsxhnd/ourboros/internal/history"
	"github.com/gsxhnd/ourboros/internal/jobs"
	"github.com/gsxhnd/ourboros/internal/notify"
	"github.com/gsxhnd/ourboros/internal/paths"
	"github.com/gsxhnd/ourboros/internal/settings"
	"github.com/gsxhnd/ourboros/internal/workspace"
)

func TestReconcileInterruptedRunsUpdatesLastResult(t *testing.T) {
	dir := t.TempDir()
	local := filepath.Join(dir, "src")
	target := filepath.Join(dir, "dst")
	for _, p := range []string{local, target} {
		if err := os.MkdirAll(p, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	ws, err := workspace.LoadOrCreate(filepath.Join(dir, "workspace.json"), dir)
	if err != nil {
		t.Fatal(err)
	}
	task, _, err := ws.CreateSyncTask(workspace.CreateSyncTask{
		Name:      "interrupted",
		Operation: workspace.OpCopy,
		Source:    workspace.TaskEndpoint{Kind: "local", Path: local},
		Target:    workspace.TaskEndpoint{Kind: "local", Path: target},
	}, nil, false)
	if err != nil {
		t.Fatal(err)
	}
	db := filepath.Join(dir, "history.db")
	hist, err := history.Open(db)
	if err != nil {
		t.Fatal(err)
	}
	if err := hist.Start(history.Run{
		ID:        "run-1",
		TaskID:    task.ID,
		Status:    history.StatusRunning,
		StartedAt: time.Now().UTC(),
	}); err != nil {
		t.Fatal(err)
	}
	if err := hist.Close(); err != nil {
		t.Fatal(err)
	}
	hist, err = history.Open(db) // repairs the running row to interrupted
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = hist.Close() }()

	reconcileInterruptedRuns(ws, hist)
	doc := ws.Get()
	edge := doc.Edge(task.ID)
	if edge == nil || edge.Sync == nil || edge.Sync.LastResult == nil {
		t.Fatalf("last_result missing: %+v", edge)
	}
	last := edge.Sync.LastResult
	if last.JobID != "run-1" || last.Status != history.StatusInterrupted || last.FinishedAt == nil || last.Error == nil {
		t.Fatalf("unexpected last_result: %+v", last)
	}

	revision := doc.Revision
	reconcileInterruptedRuns(ws, hist)
	if got := ws.Get().Revision; got != revision {
		t.Fatalf("reconcile was not idempotent: revision %d -> %d", revision, got)
	}
}

func TestRecordJobResultStoresOutcomeOnTheTask(t *testing.T) {
	dir := t.TempDir()
	local := filepath.Join(dir, "src")
	target := filepath.Join(dir, "dst")
	for _, p := range []string{local, target} {
		if err := os.MkdirAll(p, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	ws, err := workspace.LoadOrCreate(filepath.Join(dir, "workspace.json"), dir)
	if err != nil {
		t.Fatal(err)
	}
	task, _, err := ws.CreateSyncTask(workspace.CreateSyncTask{
		Name:      "t",
		Operation: workspace.OpCopy,
		Source:    workspace.TaskEndpoint{Kind: "local", Path: local},
		Target:    workspace.TaskEndpoint{Kind: "local", Path: target},
	}, nil, false)
	if err != nil {
		t.Fatal(err)
	}

	finished := time.Now().UTC()
	message := "boom"
	hist, err := history.Open(filepath.Join(dir, "history.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = hist.Close() }()
	started := finished.Add(-time.Minute)
	recordJobStart(hist)(jobs.Snapshot{
		ID: "job-1", EdgeID: task.ID, Operation: workspace.OpCopy,
		Status: jobs.StatusRunning, Trigger: jobs.TriggerManual, StartedAt: started,
		Source: paths.Locator{Kind: paths.KindLocal, FS: local},
	})
	recordJobResult(ws, hist, nil, nil)(task.ID, jobs.Snapshot{
		ID: "job-1", Status: jobs.StatusFailed, FinishedAt: &finished,
		Error: &message, StartedAt: started,
		Progress: jobs.Progress{Bytes: 2048, Transfers: 2}, LogTruncated: true,
	})

	tasks, _ := ws.SyncTasks()
	last := tasks[0].LastResult
	if last == nil || last.JobID != "job-1" || last.Status != string(jobs.StatusFailed) ||
		last.Error == nil || *last.Error != "boom" {
		t.Fatalf("last result = %+v", last)
	}

	runs, total, err := hist.List(task.ID, 0, 0)
	if err != nil || total != 1 {
		t.Fatalf("history should hold one run: %d %v", total, err)
	}
	if runs[0].Status != string(jobs.StatusFailed) || runs[0].Error != "boom" {
		t.Fatalf("run = %+v", runs[0])
	}
	if runs[0].Stats == nil || runs[0].Stats.Bytes != 2048 {
		t.Fatalf("run stats = %+v", runs[0].Stats)
	}
	if !runs[0].LogTruncated {
		t.Fatal("truncated preview flag was not persisted")
	}
}

func TestRecordJobResultIgnoresUnknownTask(t *testing.T) {
	ws, err := workspace.LoadOrCreate(filepath.Join(t.TempDir(), "workspace.json"), t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	// A task deleted while its job was running must not panic or corrupt state.
	recordJobResult(ws, nil, nil, nil)("gone", jobs.Snapshot{ID: "job-1", Status: jobs.StatusSucceeded})
}

func TestRecordJobStartWritesRunningRecord(t *testing.T) {
	hist, err := history.Open(filepath.Join(t.TempDir(), "history.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = hist.Close() }()
	started := time.Now().UTC()
	recordJobStart(hist)(jobs.Snapshot{
		ID: "job-1", EdgeID: "task-1", Operation: workspace.OpCopy,
		Status: jobs.StatusRunning, Trigger: jobs.TriggerManual,
		StartedAt: started,
		Source:    paths.Locator{Kind: paths.KindLocal, FS: "/tmp/src"},
	})
	runs, total, err := hist.List("task-1", 0, 0)
	if err != nil || total != 1 {
		t.Fatalf("start should record a run: %d %v", total, err)
	}
	if runs[0].Status != history.StatusRunning || runs[0].Trigger != string(jobs.TriggerManual) {
		t.Fatalf("run = %+v", runs[0])
	}
}

// 未显式指定 HistoryPath 时，历史库默认落在数据目录下，与 workspace/settings 同住。
func TestAppOpensHistoryInDataDir(t *testing.T) {
	dir := t.TempDir()
	state, err := New(context.Background(), Config{DataDir: dir})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { state.Close() })
	if state.History == nil {
		t.Fatal("history store should open by default under the data dir")
	}
	if _, err := os.Stat(filepath.Join(dir, "ourboros.db")); err != nil {
		t.Fatalf("history db file missing: %v", err)
	}
	if err := state.History.Start(history.Run{
		ID: "run-1", TaskID: "task-1", Status: history.StatusRunning,
		StartedAt: time.Now().UTC(),
	}); err != nil {
		t.Fatalf("history store should be writable: %v", err)
	}
}

// 任务收尾的通知决策：失败（含部分失败/过期）触发、成功默认不触发、
// 预演与主动取消不触发、OnSuccess 显式开启时成功也触发。
func TestRecordJobResultNotificationDecisions(t *testing.T) {
	dir := t.TempDir()
	ws, err := workspace.LoadOrCreate(filepath.Join(dir, "workspace.json"), dir)
	if err != nil {
		t.Fatal(err)
	}
	task, _, err := ws.CreateSyncTask(workspace.CreateSyncTask{
		Name:      "notify-task",
		Operation: workspace.OpCopy,
		Source:    workspace.TaskEndpoint{Kind: "local", Path: filepath.Join(dir, "src")},
		Target:    workspace.TaskEndpoint{Kind: "local", Path: filepath.Join(dir, "dst")},
	}, nil, false)
	if err != nil {
		t.Fatal(err)
	}

	notified := make(chan notify.Event, 8)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var event notify.Event
		_ = json.NewDecoder(r.Body).Decode(&event)
		notified <- event
		w.WriteHeader(http.StatusOK)
	}))
	defer server.Close()

	settingsStore, err := settings.LoadOrCreate(filepath.Join(dir, "settings.json"))
	if err != nil {
		t.Fatal(err)
	}
	cfg := notify.Config{Enabled: true, URL: server.URL}
	if _, err := settingsStore.Patch(settings.Patch{Notifications: &cfg}); err != nil {
		t.Fatal(err)
	}
	notifier := notify.NewSender()
	finish := recordJobResult(ws, nil, settingsStore, notifier)

	send := func(snapshot jobs.Snapshot) *notify.Event {
		finish(task.ID, snapshot)
		select {
		case event := <-notified:
			return &event
		case <-time.After(2 * time.Second):
			return nil
		}
	}

	// 失败要通知，带任务名与错误信息。
	event := send(jobs.Snapshot{ID: "j1", Status: jobs.StatusFailed, EdgeID: task.ID,
		Operation: workspace.OpCopy, Error: ptrString("boom"),
		StartedAt: time.Now().UTC(), Progress: jobs.Progress{Bytes: 10, Errors: 1}})
	if event == nil {
		t.Fatal("failed job should notify")
	}
	if event.TaskName != "notify-task" || event.Error != "boom" || event.Status != "failed" {
		t.Fatalf("event = %+v", event)
	}

	// 成功默认不通知。
	if got := send(jobs.Snapshot{ID: "j2", Status: jobs.StatusSucceeded, StartedAt: time.Now().UTC()}); got != nil {
		t.Fatalf("success should not notify by default: %+v", got)
	}
	// 预演与取消不通知。
	if got := send(jobs.Snapshot{ID: "j3", Status: jobs.StatusFailed, DryRun: true, StartedAt: time.Now().UTC()}); got != nil {
		t.Fatalf("dry-run should not notify: %+v", got)
	}
	if got := send(jobs.Snapshot{ID: "j4", Status: jobs.StatusCancelled, StartedAt: time.Now().UTC()}); got != nil {
		t.Fatalf("cancelled should not notify: %+v", got)
	}

	// 开启 OnSuccess 后成功也通知。
	cfg.OnSuccess = true
	if _, err := settingsStore.Patch(settings.Patch{Notifications: &cfg}); err != nil {
		t.Fatal(err)
	}
	if got := send(jobs.Snapshot{ID: "j5", Status: jobs.StatusSucceeded, StartedAt: time.Now().UTC()}); got == nil {
		t.Fatal("success should notify when on_success is set")
	}
}

func ptrString(value string) *string { return &value }
