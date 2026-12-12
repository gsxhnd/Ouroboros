package jobs

import (
	"os"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/gsxhnd/ourboros/internal/core"
	"github.com/gsxhnd/ourboros/internal/paths"
	"github.com/gsxhnd/ourboros/internal/units"
	"github.com/gsxhnd/ourboros/internal/workspace"
)

func (s *Store) Start(taskID string, operation workspace.Operation, source, target paths.Locator, opts Options) (Snapshot, error) {
	// 预演的完整清单来自托管 rclone 的 JSON 日志：先记下当前文件末尾，
	// 收尾时只读本次运行新写入的 skipped 记录。外部 RC 没有日志路径。
	var logPath string
	var logOffset int64
	if opts.DryRun {
		logPath = s.rc.SpawnedLogFile()
		if logPath != "" {
			if info, err := os.Stat(logPath); err == nil {
				logOffset = info.Size()
			} else if !os.IsNotExist(err) {
				logPath = ""
			}
		}
	}

	s.mu.Lock()
	if _, ok := s.runningEdges[taskID]; ok {
		s.mu.Unlock()
		return Snapshot{}, core.Conflict("task " + taskID + " already has a running job")
	}
	if opts.DryRun && s.dryRunActive {
		s.mu.Unlock()
		return Snapshot{}, core.Conflict("another dry run is already running")
	}
	if opts.DryRun {
		s.dryRunActive = true
	}
	id := uuid.NewString()
	snapshot := Snapshot{
		ID:          id,
		EdgeID:      taskID,
		Operation:   operation,
		Status:      StatusRunning,
		Destructive: operation.Destructive(),
		Trigger:     opts.Trigger,
		DryRun:      opts.DryRun,
		Impact:      operation.Impact(source.Display(), target.Display()),
		Source:      source,
		Target:      target,
		StartedAt:   time.Now().UTC(),
	}
	s.runningEdges[taskID] = struct{}{}
	limitBytes, limitDisplay := maxTransferLimit(opts)
	// done 由 poller 负责关闭；RC 调用失败等没有 poller 的分支在这里收尾。
	done := make(chan struct{})
	s.jobs[id] = &record{snapshot: snapshot, bwlimit: opts.BWLimit, limitBytes: limitBytes, limitDisplay: limitDisplay, done: done, dryRunLogPath: logPath, dryRunLogOffset: logOffset}
	s.mu.Unlock()
	// 与收尾一致：先把 running 记录持久化（bbolt 执行历史），再广播 SSE——
	// 订阅者收到 started 事件后立刻回拉历史时能读到这行，而不是空列表。
	s.notifyStarted(snapshot)
	s.emit(snapshot)
	s.reapplyBwLimit()

	body := buildJobBody(operation, source, target, opts, snapshot.ID)
	response, err := s.rc.CallInternal(s.ctx, operation.RcloneCommand(), body)
	if err != nil {
		s.fail(id, err.Error())
		close(done)
		return Snapshot{}, err
	}
	if !response.OK() {
		message := response.ErrorMessage("rclone job failed")
		s.fail(id, message)
		close(done)
		return Snapshot{}, core.Upstream(message)
	}
	if jobID, ok := asInt64(response.Body["jobid"]); ok {
		s.mu.Lock()
		if record, exists := s.jobs[id]; exists {
			record.rcloneJobID = &jobID
		}
		s.mu.Unlock()
	}
	go func() {
		defer close(done)
		defer core.Recover("jobs.poller")
		s.pollUntilDone(id, taskID)
	}()
	return s.Get(id)
}

// normalizedLimit 把 "off" 归一为空串（不设置），其余原样返回。
func normalizedLimit(value string) string {
	if strings.EqualFold(strings.TrimSpace(value), "off") {
		return ""
	}
	return strings.TrimSpace(value)
}

// maxTransferLimit 解析单次大小上限，返回（字节数, 原始显示值）。0 表示无上限。
func maxTransferLimit(opts Options) (int64, string) {
	limit := normalizedLimit(opts.MaxTransfer)
	if limit == "" {
		return 0, ""
	}
	bytes, err := units.ParseSize(limit)
	if err != nil || bytes <= 0 {
		return 0, ""
	}
	return bytes, limit
}

// buildJobBody 构造 RC 请求体。单向命令使用 srcFs/dstFs；双向同步使用
// path1/path2 并按需携带 resync。MaxTransfer 与 DryRun/CheckSum 通过 _config
// 只对本次调用生效，过滤器通过 _filter 生效；硬停止模式下按任务自身的
// 传输量计算。
func buildJobBody(operation workspace.Operation, source, target paths.Locator, opts Options, group string) map[string]any {
	body := map[string]any{
		"_async": true,
		"_group": group,
	}
	if operation.TwoWay() {
		body["path1"] = source.CombinedFS()
		body["path2"] = target.CombinedFS()
		if opts.Resync {
			body["resync"] = true
		}
	} else {
		body["srcFs"] = source.CombinedFS()
		body["dstFs"] = target.CombinedFS()
	}
	config := map[string]any{}
	if maxTransfer := normalizedLimit(opts.MaxTransfer); maxTransfer != "" {
		config["MaxTransfer"] = maxTransfer
		config["CutoffMode"] = "HARD"
	}
	if opts.DryRun {
		config["DryRun"] = true
		// move 的 dry-run 默认可能只记录一次“server-side directory move”，
		// 预演也就看不到具体文件；禁用目录移动后 rclone 会逐文件记录。
		config["DisableFeatures"] = []string{"DirMove"}
	}
	if opts.Checksum {
		config["CheckSum"] = true
	}
	applyTuning(config, opts.Tuning)
	if len(config) > 0 {
		body["_config"] = config
	}
	if filter := buildFilterBlock(opts.Filters); filter != nil {
		body["_filter"] = filter
	}
	return body
}

// applyTuning 把任务级运行参数合并进 _config：并行度与删除保护只显式下发
// 用户设置过的值，其余保持 rclone 进程默认。
func applyTuning(config map[string]any, tuning *workspace.SyncTuning) {
	if tuning.Empty() {
		return
	}
	if tuning.Transfers != nil {
		config["Transfers"] = *tuning.Transfers
	}
	if tuning.Checkers != nil {
		config["Checkers"] = *tuning.Checkers
	}
	if tuning.MaxDelete != nil {
		config["MaxDelete"] = *tuning.MaxDelete
	}
	if tuning.SizeOnly {
		config["SizeOnly"] = true
	}
	if tuning.NoTraverse {
		config["NoTraverse"] = true
	}
	if tuning.IgnoreExisting {
		config["IgnoreExisting"] = true
	}
	if tuning.Immutable {
		config["Immutable"] = true
	}
}

// buildFilterBlock 把过滤器组映射成 RC _filter 参数的字段名
// （IncludeRule/ExcludeRule/MinSize/MaxSize）。空过滤器返回 nil 不下发。
func buildFilterBlock(filters *workspace.SyncFilters) map[string]any {
	if filters.Empty() {
		return nil
	}
	filter := map[string]any{}
	if len(filters.Include) > 0 {
		filter["IncludeRule"] = filters.Include
	}
	if len(filters.Exclude) > 0 {
		filter["ExcludeRule"] = filters.Exclude
	}
	if filters.MinSize != "" {
		filter["MinSize"] = filters.MinSize
	}
	if filters.MaxSize != "" {
		filter["MaxSize"] = filters.MaxSize
	}
	if len(filter) == 0 {
		return nil
	}
	return filter
}
