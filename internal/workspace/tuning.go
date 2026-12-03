package workspace

import (
	"github.com/gsxhnd/ourboros/internal/core"
)

// 并行度与删除保护的取值边界：任务级覆盖 rclone 默认值（4 传输 / 8 比较），
// 上限防止单个任务把 NAS 的内存和远端 API 配额吃光。
const (
	maxParallelTransfers = 64
	maxParallelCheckers  = 64
)

// SyncTuning 是通过 RC `_config` 参数按调用生效的 rclone 运行参数：
// 并行度、删除保护与比较策略。nil 表示全部使用 rclone 默认值。
type SyncTuning struct {
	Transfers      *uint `json:"transfers,omitempty"`
	Checkers       *uint `json:"checkers,omitempty"`
	MaxDelete      *uint `json:"max_delete,omitempty"`
	SizeOnly       bool  `json:"size_only,omitempty"`
	NoTraverse     bool  `json:"no_traverse,omitempty"`
	IgnoreExisting bool  `json:"ignore_existing,omitempty"`
	Immutable      bool  `json:"immutable,omitempty"`
}

// Empty reports whether no tuning override is configured.
func (t *SyncTuning) Empty() bool {
	return t == nil ||
		(t.Transfers == nil && t.Checkers == nil && t.MaxDelete == nil &&
			!t.SizeOnly && !t.NoTraverse && !t.IgnoreExisting && !t.Immutable)
}

// ValidateTuning 校验运行参数的取值范围，并就地归一化（0 视为未设置）。
func ValidateTuning(tuning *SyncTuning) error {
	if tuning == nil {
		return nil
	}
	if tuning.Transfers != nil {
		if *tuning.Transfers > maxParallelTransfers {
			return core.InvalidRequest("transfers must be between 1 and 64")
		}
		if *tuning.Transfers == 0 {
			tuning.Transfers = nil
		}
	}
	if tuning.Checkers != nil {
		if *tuning.Checkers > maxParallelCheckers {
			return core.InvalidRequest("checkers must be between 1 and 64")
		}
		if *tuning.Checkers == 0 {
			tuning.Checkers = nil
		}
	}
	if tuning.MaxDelete != nil && *tuning.MaxDelete == 0 {
		// 0 会传成 MaxDelete=0：rclone 语义是“禁止一切删除”，这里按
		// 未设置处理，想完全禁止删除应该禁用任务或改用别的操作类型。
		tuning.MaxDelete = nil
	}
	return nil
}
