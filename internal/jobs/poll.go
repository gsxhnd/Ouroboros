package jobs

import (
	"time"
)

const pollInterval = 500 * time.Millisecond

// jobIDGrace 是等待 rclone 为任务分配 jobid 的上限：正常情况下 jobid 随
// Start 的应答返回，一直拿不到说明上游行为异常，不设上限会让 poller
// 永远轮询、边锁与 dryRunActive 永久卡死。
const jobIDGrace = 2 * time.Minute

// statusGrace 是 job/status 连续失败的容忍窗口：rclone 还在、状态却一直
// 查不到时，超过窗口按失败收尾，避免无限轮询。
const statusGrace = 2 * time.Minute

// maxDryRunLogEntries 限制预演变更列表的条数：rclone 每个分组只保留最近
// 约 100 条已完成条目，这里与它对齐，避免快照与执行历史被超长清单撑大。
const maxDryRunLogEntries = 100

// pollUntilDone follows one rclone job until it reaches a terminal state,
// publishing progress on every pass and handing the final snapshot to the
// onFinish callback.
func (s *Store) pollUntilDone(jobID, edgeID string) {
	started := time.Now()
	var statusLostAt time.Time
	for {
		select {
		case <-s.ctx.Done():
			return
		case <-time.After(pollInterval):
		}
		s.mu.Lock()
		record, ok := s.jobs[jobID]
		if !ok || record.snapshot.Status.Terminal() {
			s.mu.Unlock()
			return
		}
		rcloneJobID := record.rcloneJobID
		s.mu.Unlock()

		if !s.rc.Status().Running {
			s.expire(jobID, edgeID)
			return
		}

		observed, unavailable, statusOK := s.observe(jobID, rcloneJobID)
		if unavailable {
			s.expire(jobID, edgeID)
			return
		}
		// 兜底超时：拿不到 jobid 或 job/status 持续失败时按失败收尾，
		// 否则 poller 与边锁会无限期占用该任务。
		if rcloneJobID == nil && time.Since(started) > jobIDGrace {
			message := "rclone did not assign a job id"
			_, _ = s.finish(jobID, edgeID, StatusFailed, &message, nil, nil)
			return
		}
		if statusOK {
			statusLostAt = time.Time{}
		} else {
			if statusLostAt.IsZero() {
				statusLostAt = time.Now()
			}
			if time.Since(statusLostAt) > statusGrace {
				message := "job status is unavailable from rclone"
				_, _ = s.finish(jobID, edgeID, StatusFailed, &message, nil, nil)
				return
			}
		}
		if !s.publishProgress(jobID, rcloneJobID, observed.progress) {
			return
		}
		if observed.finished {
			s.complete(jobID, edgeID, observed)
			return
		}
	}
}

// observation is what one poll learned about a job from rclone.
type observation struct {
	progress  Progress
	finished  bool
	success   bool
	err       *string
	lastError string
}

// observe asks rclone for the job's grouped stats and, once rclone has
// assigned the job an ID, its status. unavailable reports that rclone went
// away during the check; statusOK reports whether the job/status query
// succeeded (trivially true before a jobid exists).
func (s *Store) observe(jobID string, rcloneJobID *int64) (observed observation, unavailable bool, statusOK bool) {
	if stats, err := s.rc.CallInternal(s.ctx, "core/stats", map[string]any{"group": jobID, "short": true}); err == nil && stats.OK() {
		observed.progress = parseStats(stats.Body)
		if message, ok := stats.Body["lastError"].(string); ok {
			observed.lastError = message
		}
	}
	if rcloneJobID == nil {
		return observed, false, true
	}
	response, err := s.rc.CallInternal(s.ctx, "job/status", map[string]any{"jobid": *rcloneJobID})
	if err != nil || !response.OK() {
		return observed, !s.rc.Status().Running, false
	}
	observed.finished, _ = response.Body["finished"].(bool)
	observed.success, _ = response.Body["success"].(bool)
	if message, ok := response.Body["error"].(string); ok && message != "" {
		observed.err = &message
	}
	if raw, ok := response.Body["progress"].(map[string]any); ok {
		mergeProgress(&observed.progress, raw)
	}
	return observed, false, true
}

// expire ends a job whose rclone process disappeared.
func (s *Store) expire(jobID, edgeID string) {
	message := "rclone became unavailable"
	_, _ = s.finish(jobID, edgeID, StatusExpired, &message, nil, nil)
}

// publishProgress stores and emits the latest progress. It also enforces the
// per-job transfer cap: rclone does not abort MaxTransfer for some paths
// (for example server-side copies), so once the job's own byte count reaches
// the cap it is stopped here. It returns false when the job is already gone or
// terminal and polling should end.
func (s *Store) publishProgress(jobID string, rcloneJobID *int64, progress Progress) bool {
	s.mu.Lock()
	record, ok := s.jobs[jobID]
	if !ok || record.snapshot.Status.Terminal() {
		s.mu.Unlock()
		return false
	}
	record.snapshot.Progress = progress
	snapshot := record.snapshot
	triggerLimit := record.limitBytes > 0 && !record.limitTriggered && progress.Bytes >= uint64(record.limitBytes)
	if triggerLimit {
		record.limitTriggered = true
		message := "max transfer limit reached: " + record.limitDisplay
		record.snapshot.Status = StatusCancelling
		record.snapshot.Error = &message
		snapshot = record.snapshot
	}
	s.mu.Unlock()

	if triggerLimit && rcloneJobID != nil {
		_, _ = s.rc.CallInternal(s.ctx, "job/stop", map[string]any{"jobid": *rcloneJobID})
	}
	s.emit(snapshot)
	return true
}

// complete moves a finished job to its terminal status and reports it.
func (s *Store) complete(jobID, edgeID string, observed observation) {
	progress := observed.progress
	// 瞬时完成的任务（例如本地之间的服务器端复制）可能在首次统计
	// 前就结束，结束时再补读一次分组统计，避免快照显示 0 字节。
	if progress.Bytes == 0 {
		if stats, err := s.rc.CallInternal(s.ctx, "core/stats", map[string]any{"group": jobID}); err == nil && stats.OK() {
			if parsed := parseStats(stats.Body); parsed.Bytes > 0 {
				progress = parsed
			}
		}
	}

	// 达到单次大小上限被 Ourboros 主动停止的任务按失败收尾，
	// 并覆盖错误信息，避免显示成普通的取消。
	s.mu.Lock()
	limitTriggered := false
	limitDisplay := ""
	if record, ok := s.jobs[jobID]; ok {
		limitTriggered = record.limitTriggered
		limitDisplay = record.limitDisplay
	}
	s.mu.Unlock()
	if limitTriggered {
		message := "max transfer limit reached: " + limitDisplay
		s.finishAndNotify(jobID, edgeID, StatusFailed, &message, &progress)
		return
	}

	status := StatusSucceeded
	if !observed.success {
		status = StatusFailed
	} else if progress.Errors > 0 {
		status = StatusPartialFailed
	}
	jobErr := observed.err
	if jobErr == nil && observed.lastError != "" {
		message := observed.lastError
		jobErr = &message
	}
	if final := reconcileCancel(s.currentStatus(jobID), status); final != status {
		status = final
		jobErr = nil
	}
	s.finishAndNotify(jobID, edgeID, status, jobErr, &progress)
}

func (s *Store) finishAndNotify(jobID, edgeID string, status Status, message *string, progress *Progress) {
	s.mu.Lock()
	dryRun := false
	if record, ok := s.jobs[jobID]; ok {
		dryRun = record.snapshot.DryRun
	}
	s.mu.Unlock()
	// 普通运行只留失败项作为运行日志；预演运行读取完整变更清单（托管
	// rclone 的 JSON 日志，外部 RC 退回 core/transferred 最近 100 条）。
	// 日志是增强信息，读取失败不阻塞收尾。
	entries, truncated := s.previewLog(jobID, dryRun, progress)
	snapshot, changed, err := s.transition(jobID, edgeID, status, message, progress, entries, truncated)
	if err != nil || !changed {
		return
	}
	// 先把终态交给调用方持久化（工作区最近结果、bbolt 执行历史、webhook），
	// 再广播 SSE：订阅者收到终态后立刻回拉历史时，记录已经落盘，不会读到
	// 旧的 running 行。
	s.notifyFinished(edgeID, snapshot)
	s.emit(snapshot)
}

// captureLog 把一次运行的传输条目取回来（文件名、阶段、错误、大小）。
// 普通运行只保留有错误信息的条目（最多 maxRunLogEntries 条）；预演运行
// 保留全部真正会发生的变更，作为“哪些文件会同步/删除”的预览。rclone 的
// core/transferred 在预演时也会记录比较（checking）与计划中的传输/删除，
// 其中无错误的 checking 表示文件已一致，不属于变更，需要剔除。
func (s *Store) captureLog(group string, dryRun bool) []LogEntry {
	response, err := s.rc.CallInternal(s.ctx, "core/transferred", map[string]any{"group": group})
	if err != nil || !response.OK() {
		return nil
	}
	raw, _ := response.Body["transferred"].([]any)
	limit := maxRunLogEntries
	if dryRun {
		limit = maxDryRunLogEntries
	}
	entries := make([]LogEntry, 0, len(raw))
	seen := map[string]struct{}{}
	for _, item := range raw {
		object, ok := item.(map[string]any)
		if !ok {
			continue
		}
		message, _ := object["error"].(string)
		name, _ := object["name"].(string)
		what, _ := object["what"].(string)
		if name == "" {
			continue
		}
		if message == "" {
			if !dryRun || what == "checking" {
				continue
			}
		}
		if dryRun {
			key := name + "\x00" + what
			if _, exists := seen[key]; exists {
				continue
			}
			seen[key] = struct{}{}
		}
		entries = append(entries, LogEntry{
			Name:  name,
			What:  what,
			Error: message,
			Size:  asUint(object["size"]),
		})
		if len(entries) >= limit {
			break
		}
	}
	if len(entries) == 0 {
		return nil
	}
	return entries
}
