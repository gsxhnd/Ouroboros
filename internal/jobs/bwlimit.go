package jobs

import (
	"log/slog"

	"github.com/gsxhnd/ourboros/internal/units"
)

// reapplyBwLimit 计算当前所有运行中任务的限速最小值并应用到共享 rclone 进程。
// 没有带限速的任务时恢复为不限速。
//
// 计算与 RC 调用整体持有 bwMu：两个并发 reapply 若各自记账后在锁外交错
// 完成网络调用，rclone 的真实限速会与 appliedBwLimit 记录不一致，且之后
// desired == applied 命中直接 return，永远不会纠正。并发的 reapply 会在这
// 里排队，后者总是基于前一次落地后的最新状态重新计算。
func (s *Store) reapplyBwLimit() {
	s.bwMu.Lock()
	defer s.bwMu.Unlock()

	s.mu.Lock()
	if s.rc == nil {
		s.mu.Unlock()
		return
	}
	var active []string
	for _, record := range s.jobs {
		if record.snapshot.Status.Terminal() {
			continue
		}
		if limit := normalizedLimit(record.bwlimit); limit != "" {
			active = append(active, limit)
		}
	}
	desired := minBwLimit(active)
	if desired == s.appliedBwLimit && s.appliedOK {
		s.mu.Unlock()
		return
	}
	rc := s.rc
	s.mu.Unlock()

	rate := "off"
	if desired != "" {
		rate = desired
	}
	if _, err := rc.CallInternal(s.ctx, "core/bwlimit", map[string]any{"rate": rate}); err != nil {
		slog.Warn("failed to apply bandwidth limit", "rate", rate, "err", err)
		// 下发失败就不记账：appliedOK=false 让下一次 reapply 重试，
		// 避免记录值与 rclone 真实状态永久分叉。
		s.mu.Lock()
		s.appliedOK = false
		s.mu.Unlock()
		return
	}
	s.mu.Lock()
	s.appliedBwLimit = desired
	s.appliedOK = true
	s.mu.Unlock()
}

// minBwLimit 返回多个限速值中最小的一个（按字节数比较），空列表返回 ""。
// rclone 的带宽限制器是进程全局的，多个任务并发运行时取最小值才能保证
// 每个任务的限速都不被超过。
func minBwLimit(values []string) string {
	desired := ""
	var desiredBytes int64
	for _, value := range values {
		limit := normalizedLimit(value)
		if limit == "" {
			continue
		}
		bytes, err := units.ParseSize(limit)
		if err != nil {
			continue
		}
		if desired == "" || bytes < desiredBytes {
			desired = limit
			desiredBytes = bytes
		}
	}
	return desired
}
