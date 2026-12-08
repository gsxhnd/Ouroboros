package app

import (
	"log/slog"
	"time"

	"github.com/gsxhnd/ourboros/internal/history"
	"github.com/gsxhnd/ourboros/internal/jobs"
	"github.com/gsxhnd/ourboros/internal/notify"
	"github.com/gsxhnd/ourboros/internal/settings"
	"github.com/gsxhnd/ourboros/internal/workspace"
)

// recordJobStart returns the callback that writes a run's opening record into
// the bbolt history. It fires before the rclone call, so a start that fails
// immediately (rclone offline) is still recorded once finish() fires.
func recordJobStart(hist *history.Store) jobs.StartFunc {
	return func(snapshot jobs.Snapshot) {
		err := hist.Start(history.Run{
			ID:        snapshot.ID,
			TaskID:    snapshot.EdgeID,
			Operation: string(snapshot.Operation),
			Source: history.Locator{
				Kind:   string(snapshot.Source.Kind),
				FS:     snapshot.Source.FS,
				Remote: snapshot.Source.Remote,
			},
			Target: history.Locator{
				Kind:   string(snapshot.Target.Kind),
				FS:     snapshot.Target.FS,
				Remote: snapshot.Target.Remote,
			},
			Trigger:   string(snapshot.Trigger),
			Status:    history.StatusRunning,
			StartedAt: snapshot.StartedAt,
			DryRun:    snapshot.DryRun,
		})
		if err != nil {
			slog.Warn("could not record run start", "job", snapshot.ID, "err", err)
		}
	}
}

// recordJobResult returns the callback that stores a finished job's outcome on
// its sync task (the "last result" the task list shows) and finalizes its run
// record in the bbolt history. notifications 触发也在这里统一挂接。
func recordJobResult(ws *workspace.Store, hist *history.Store, settings *settings.Store, notifier *notify.Sender) jobs.FinishFunc {
	return func(edgeID string, snapshot jobs.Snapshot) {
		_, err := ws.RecordJobResult(edgeID, workspace.LastResult{
			JobID:      snapshot.ID,
			Status:     string(snapshot.Status),
			FinishedAt: snapshot.FinishedAt,
			Error:      snapshot.Error,
		}, nil)
		if err != nil {
			slog.Warn("could not record job result", "edge", edgeID, "job", snapshot.ID, "err", err)
		}
		finishHistory(hist, edgeID, snapshot)
		notifyJobFinished(settings, notifier, ws, edgeID, snapshot)
	}
}

// finishHistory 把终态快照写进执行历史；历史库不可用时静默跳过。
func finishHistory(hist *history.Store, edgeID string, snapshot jobs.Snapshot) {
	finishedAt := time.Now().UTC()
	if snapshot.FinishedAt != nil {
		finishedAt = *snapshot.FinishedAt
	}
	err := hist.Finish(history.FinishInput{
		TaskID:     edgeID,
		RunID:      snapshot.ID,
		StartedAt:  snapshot.StartedAt,
		Status:     string(snapshot.Status),
		Error:      errorMessage(snapshot.Error),
		FinishedAt: finishedAt,
		Stats: &history.RunStats{
			Bytes:      snapshot.Progress.Bytes,
			Transfers:  snapshot.Progress.Transfers,
			Deletes:    snapshot.Progress.Deletes,
			Checks:     snapshot.Progress.Checks,
			Errors:     snapshot.Progress.Errors,
			Percentage: snapshot.Progress.Percentage,
			Speed:      snapshot.Progress.Speed,
		},
		Log:          runLogEntries(snapshot.Log),
		LogTruncated: snapshot.LogTruncated,
	})
	if err != nil {
		slog.Warn("could not record run finish", "job", snapshot.ID, "err", err)
	}
}

// runLogEntries 把 jobs 的失败传输摘要映射成历史包自己的类型。
func runLogEntries(entries []jobs.LogEntry) []history.RunLogEntry {
	if len(entries) == 0 {
		return nil
	}
	mapped := make([]history.RunLogEntry, 0, len(entries))
	for _, entry := range entries {
		mapped = append(mapped, history.RunLogEntry{
			Name:  entry.Name,
			What:  entry.What,
			Error: entry.Error,
			Size:  entry.Size,
		})
	}
	return mapped
}

// notifyJobFinished 在任务以终态收尾后按设置触发 webhook。预演运行和
// 用户主动取消不通知；成功通知仅在显式开启时发送。
func notifyJobFinished(settingsStore *settings.Store, notifier *notify.Sender, ws *workspace.Store, edgeID string, snapshot jobs.Snapshot) {
	if notifier == nil || settingsStore == nil {
		return
	}
	cfg := settingsStore.Get().Notifications
	if !cfg.Ready() {
		return
	}
	if snapshot.DryRun || snapshot.Status == jobs.StatusCancelled {
		return
	}
	if !cfg.OnSuccess && !isFailureStatus(snapshot.Status) {
		return
	}
	event := notify.Event{
		Event:       "job.finished",
		Status:      string(snapshot.Status),
		TaskID:      edgeID,
		TaskName:    syncTaskName(ws, edgeID),
		Operation:   string(snapshot.Operation),
		Source:      snapshot.Source.Display(),
		Target:      snapshot.Target.Display(),
		Trigger:     string(snapshot.Trigger),
		Error:       errorMessage(snapshot.Error),
		StartedAt:   snapshot.StartedAt.Format(time.RFC3339),
		Transferred: snapshot.Progress.Bytes,
		Transfers:   snapshot.Progress.Transfers,
		Checks:      snapshot.Progress.Checks,
		Errors:      snapshot.Progress.Errors,
	}
	if snapshot.FinishedAt != nil {
		event.FinishedAt = snapshot.FinishedAt.Format(time.RFC3339)
	}
	notifier.SendAsync(cfg, event)
}

// isFailureStatus 判断终态是否算“失败”，与前端 StatusChip 的语义一致。
func isFailureStatus(status jobs.Status) bool {
	return status == jobs.StatusFailed ||
		status == jobs.StatusPartialFailed ||
		status == jobs.StatusExpired
}

// syncTaskName 查任务的显示名；找不到（任务刚被删除）时退回任务 ID。
func syncTaskName(ws *workspace.Store, edgeID string) string {
	edge := ws.Get().Edge(edgeID)
	if edge == nil || edge.Sync == nil || edge.Sync.Name == "" {
		return edgeID
	}
	return edge.Sync.Name
}

func errorMessage(err *string) string {
	if err == nil {
		return ""
	}
	return *err
}

// reconcileInterruptedRuns brings workspace.last_result in line with history
// after a crash or an unclean shutdown. history.Open has already rewritten
// leftover "running" rows to "interrupted"; without this pass the task cards
// would keep showing an older successful result.
func reconcileInterruptedRuns(ws *workspace.Store, hist *history.Store) {
	if ws == nil || hist == nil {
		return
	}
	runs, err := hist.LatestByTask()
	if err != nil {
		slog.Warn("could not read interrupted runs", "err", err)
		return
	}
	doc := ws.Get()
	for _, run := range runs {
		if run.Status != history.StatusInterrupted {
			continue
		}
		if edge := doc.Edge(run.TaskID); edge != nil && edge.Sync != nil && edge.Sync.LastResult != nil &&
			edge.Sync.LastResult.JobID == run.ID && edge.Sync.LastResult.Status == run.Status {
			continue
		}
		var message *string
		if run.Error != "" {
			text := run.Error
			message = &text
		}
		if _, err := ws.RecordJobResult(run.TaskID, workspace.LastResult{
			JobID:      run.ID,
			Status:     run.Status,
			FinishedAt: run.FinishedAt,
			Error:      message,
		}, nil); err != nil {
			slog.Warn("could not reconcile interrupted run", "task", run.TaskID, "job", run.ID, "err", err)
		}
	}
}
