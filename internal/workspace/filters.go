package workspace

import (
	"strings"

	"github.com/gsxhnd/ourboros/internal/core"
	"github.com/gsxhnd/ourboros/internal/units"
)

// 过滤规则的数量与长度上限：防止 workspace 文档与 RC 请求体无限膨胀。
const (
	maxFilterPatterns   = 64
	maxFilterPatternLen = 512
)

// SyncFilters 是一次同步运行的过滤规则，通过 RC 的 _filter 参数只对本次
// 调用生效，不会影响共享 rclone 进程的全局过滤器。
type SyncFilters struct {
	Include []string `json:"include,omitempty"`
	Exclude []string `json:"exclude,omitempty"`
	MinSize string   `json:"min_size,omitempty"`
	MaxSize string   `json:"max_size,omitempty"`
}

// Empty reports whether no filter is configured.
func (f *SyncFilters) Empty() bool {
	return f == nil ||
		(len(f.Include) == 0 && len(f.Exclude) == 0 && f.MinSize == "" && f.MaxSize == "")
}

// ValidateFilters 校验过滤器组。双向同步（bisync）的基线机制与过滤器耦合，
// 通过 RC _filter 传入会产生不可预期的基线，因此直接拒绝。
func ValidateFilters(operation Operation, filters *SyncFilters) error {
	if filters == nil {
		return nil
	}
	if operation.TwoWay() && !filters.Empty() {
		return core.InvalidRequest("two-way sync (bisync) does not support include/exclude filters")
	}
	cleaned, err := cleanFilterPatterns(filters.Include)
	if err != nil {
		return err
	}
	filters.Include = cleaned
	exclude, err := cleanFilterPatterns(filters.Exclude)
	if err != nil {
		return err
	}
	filters.Exclude = exclude
	filters.MinSize, err = validateSizeFilter(filters.MinSize)
	if err != nil {
		return err
	}
	filters.MaxSize, err = validateSizeFilter(filters.MaxSize)
	return err
}

// cleanFilterPatterns 去掉空白项并做数量/长度上限检查；nil 输入保持 nil。
func cleanFilterPatterns(patterns []string) ([]string, error) {
	if len(patterns) == 0 {
		return nil, nil
	}
	cleaned := make([]string, 0, len(patterns))
	for _, pattern := range patterns {
		trimmed := strings.TrimSpace(pattern)
		if trimmed == "" {
			continue
		}
		if len(trimmed) > maxFilterPatternLen {
			return nil, core.InvalidRequest("filter pattern is too long (max 512)")
		}
		cleaned = append(cleaned, trimmed)
	}
	if len(cleaned) > maxFilterPatterns {
		return nil, core.InvalidRequest("too many filter patterns (max 64)")
	}
	if len(cleaned) == 0 {
		return nil, nil
	}
	return cleaned, nil
}

// validateSizeFilter 校验 min/max size：空表示不限制，其余必须是 rclone
// 容量字符串（"off" 对大小过滤无意义，不接受）。
func validateSizeFilter(value string) (string, error) {
	trimmed := strings.TrimSpace(value)
	if trimmed == "" {
		return "", nil
	}
	parsed, err := units.ParseSize(trimmed)
	if err != nil {
		return "", core.InvalidRequest("filter size must be a rclone size value like 10M or 1GiB")
	}
	if parsed <= 0 {
		return "", core.InvalidRequest("filter size must be greater than zero")
	}
	return trimmed, nil
}
