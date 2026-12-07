package jobs

import (
	"time"

	"github.com/gsxhnd/ourboros/internal/paths"
	"github.com/gsxhnd/ourboros/internal/workspace"
)

type Status string

const (
	StatusQueued        Status = "queued"
	StatusRunning       Status = "running"
	StatusCancelling    Status = "cancelling"
	StatusSucceeded     Status = "succeeded"
	StatusFailed        Status = "failed"
	StatusPartialFailed Status = "partial_failed"
	StatusCancelled     Status = "cancelled"
	StatusExpired       Status = "expired"
)

func (s Status) Terminal() bool {
	switch s {
	case StatusSucceeded, StatusFailed, StatusPartialFailed, StatusCancelled, StatusExpired:
		return true
	default:
		return false
	}
}

type Progress struct {
	Bytes      uint64   `json:"bytes"`
	Transfers  uint64   `json:"transfers"`
	Deletes    uint64   `json:"deletes"`
	Checks     uint64   `json:"checks"`
	Errors     uint64   `json:"errors"`
	Percentage float64  `json:"percentage"`
	Speed      float64  `json:"speed"`
	ETASeconds *float64 `json:"eta_seconds"`
}

// LogEntry 是一次运行里的单条传输摘要，来自 rclone 的 core/transferred
// 统计，随终态快照写入执行历史：普通运行只保留失败条目；预演运行保留
// 计划中的传输/删除条目，供界面展示“哪些文件会同步到目标”。
type LogEntry struct {
	Name  string `json:"name"`
	What  string `json:"what,omitempty"`
	Error string `json:"error,omitempty"`
	Size  uint64 `json:"size,omitempty"`
}

// maxRunLogEntries 限制单次运行保留的失败条目数：rclone 每组最多返回
// 100 条完成传输，这里再截断，避免历史记录与 SSE 负载过大。预演清单的
// 上限在 poll.go 的 maxDryRunLogEntries 中单独定义。
const maxRunLogEntries = 20

type Snapshot struct {
	ID          string              `json:"id"`
	EdgeID      string              `json:"edge_id"`
	Operation   workspace.Operation `json:"operation"`
	Status      Status              `json:"status"`
	Destructive bool                `json:"destructive"`
	Trigger     Trigger             `json:"trigger,omitempty"`
	DryRun      bool                `json:"dry_run,omitempty"`
	Source      paths.Locator       `json:"source"`
	Target      paths.Locator       `json:"target"`
	Impact      string              `json:"impact"`
	Progress    Progress            `json:"progress"`
	Log         []LogEntry          `json:"log,omitempty"`
	// LogTruncated 表示预演变更清单被截断（外部 RC 只保留最近 100 条，
	// 或超过本地上限），界面需要提示清单不完整。
	LogTruncated bool       `json:"log_truncated,omitempty"`
	Error        *string    `json:"error,omitempty"`
	StartedAt    time.Time  `json:"started_at"`
	FinishedAt   *time.Time `json:"finished_at,omitempty"`
}

// Trigger 说明一次运行由谁触发，写入执行历史。
type Trigger string

const (
	TriggerManual    Trigger = "manual"
	TriggerScheduled Trigger = "scheduled"
)

// Options 携带一次同步运行的参数。
type Options struct {
	// BWLimit 限速值（rclone 容量字符串，"off"/"" 表示不限）。rclone 的带宽
	// 限制器是进程全局的：运行期间 Ourboros 会把当前所有带限速任务的最小值
	// 应用到共享的 rclone 进程上，全部结束后恢复不限速。
	BWLimit string
	// MaxTransfer 单次同步大小上限（rclone 容量字符串，"off"/"" 表示不限）。
	// 通过 _config 按调用生效，按本任务自身的传输量计算。
	MaxTransfer string
	// Filters 过滤规则（include/exclude/大小），通过 RC 的 _filter 参数只对
	// 本次调用生效。双向同步不接受过滤器。
	Filters *workspace.SyncFilters
	// Tuning rclone 运行参数覆盖（并行度、删除保护、比较策略），通过
	// _config 只对本次调用生效。
	Tuning *workspace.SyncTuning
	// Checksum 用校验和比较代替大小/修改时间，通过 _config 按调用生效。
	Checksum bool
	// Resync 仅对 bisync 有意义：执行重新初始化运行，建立两侧基线。
	Resync bool
	// DryRun 预演运行：rclone 只报告会做什么，不实际改动数据，通过
	// _config 按调用生效。
	DryRun bool
	// Trigger 触发来源（手动 / 计划），随快照写入执行历史。
	Trigger Trigger
}
