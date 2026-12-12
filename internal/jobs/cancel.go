package jobs

import (
	"log/slog"
	"time"

	"github.com/gsxhnd/ourboros/internal/core"
)

// cancelWait 是 job/stop 之后等待 rclone 真正收尾（poller 观察到 job/status
// finished）的最长时间。超时后按取消兜底收尾并释放边锁。
const cancelWait = 5 * time.Second

// settleWait 是任务进入终态后等待 poller 退出的上限。poller 在退出前会同步
// 执行 onFinish 回调（写工作区与历史），Stop 必须等它完成再返回，否则调用方
// （例如测试清理或关停流程）可能和收尾写入并发操作同一个数据目录。
const settleWait = 2 * time.Second

func (s *Store) Stop(jobID string) (Snapshot, error) {
	s.mu.Lock()
	record, ok := s.jobs[jobID]
	if !ok {
		s.mu.Unlock()
		return Snapshot{}, core.NotFound("job " + jobID)
	}
	// 提前取出 poller 的 done：任务收尾后记录可能被 pruneFinished 删除，
	// 但通道本身仍然有效，Stop 仍需等它关闭。
	done := record.done
	if record.snapshot.Status.Terminal() {
		snapshot := record.snapshot
		s.mu.Unlock()
		s.waitPollDone(done)
		return snapshot, nil
	}
	previous := record.snapshot.Status
	record.snapshot.Status = StatusCancelling
	rcloneJobID := record.rcloneJobID
	edgeID := record.snapshot.EdgeID
	cancelling := record.snapshot
	s.mu.Unlock()
	s.emit(cancelling)

	// restore 把“正在取消”回退到原状态并把错误交还调用方：stop 没送达时
	// 绝不能宣布 cancelled，否则 UI/历史记“已取消”而 rclone 仍在传输
	// （幽灵任务），边锁被释放后同一任务还能重复启动。
	restore := func(cause error) (Snapshot, error) {
		s.mu.Lock()
		var restored Snapshot
		if current, ok := s.jobs[jobID]; ok {
			if current.snapshot.Status == StatusCancelling {
				current.snapshot.Status = previous
			}
			restored = current.snapshot
		}
		s.mu.Unlock()
		if restored.EdgeID != "" {
			s.emit(restored)
		}
		return Snapshot{}, cause
	}

	// rcloneJobID 可能还没落账（Start 的应答仍在路上）；给一个短暂的窗口。
	if rcloneJobID == nil {
		rcloneJobID = s.awaitJobID(jobID, time.Second)
	}
	if rcloneJobID != nil {
		stop := func() error {
			_, err := s.rc.CallInternal(s.ctx, "job/stop", map[string]any{"jobid": *rcloneJobID})
			return err
		}
		if err := stop(); err != nil {
			return restore(err)
		}
		// 等 poller 观察 rclone 真正结束后再收尾，而不是立刻宣布 cancelled：
		// 这期间传输可能仍在跑，边锁也必须保持。
		if snapshot, terminal := s.waitForTerminal(jobID, cancelWait); terminal {
			s.waitPollDone(done)
			return snapshot, nil
		}
		// rclone 收下了 stop 但没收尾（慢远端、大 purge）：补发一次 stop
		// 再等一轮，尽量不让“已取消但传输仍在跑”的任务落到兜底路径。
		if err := stop(); err != nil {
			return restore(err)
		}
		if snapshot, terminal := s.waitForTerminal(jobID, cancelWait); terminal {
			s.waitPollDone(done)
			return snapshot, nil
		}
		slog.Warn("job did not confirm stop before cancel timeout; marking cancelled", "job_id", jobID)
	}
	message := "job cancelled"
	snapshot, err := s.finish(jobID, edgeID, StatusCancelled, &message, nil, nil)
	s.waitPollDone(done)
	return snapshot, err
}

// waitPollDone 等待 poller 退出，确保 onFinish 的工作区/历史写入已经完成。
// 没有 poller、ctx 已取消或超时都会直接返回，避免 Stop 被卡住。
func (s *Store) waitPollDone(done <-chan struct{}) {
	if done == nil {
		return
	}
	select {
	case <-done:
	case <-s.ctx.Done():
	case <-time.After(settleWait):
	}
}

// awaitJobID 以小步长轮询记录里的 rclone 任务 ID，最多等待 max；用于缓解
// Start 应答与 Stop 并发时的竞态。
func (s *Store) awaitJobID(jobID string, max time.Duration) *int64 {
	deadline := time.Now().Add(max)
	for {
		s.mu.Lock()
		record, ok := s.jobs[jobID]
		if ok && record.rcloneJobID != nil {
			id := record.rcloneJobID
			s.mu.Unlock()
			return id
		}
		s.mu.Unlock()
		if !time.Now().Before(deadline) {
			return nil
		}
		select {
		case <-s.ctx.Done():
			return nil
		case <-time.After(20 * time.Millisecond):
		}
	}
}

func (s *Store) waitForTerminal(jobID string, timeout time.Duration) (Snapshot, bool) {
	deadline := time.Now().Add(timeout)
	for {
		s.mu.Lock()
		record, ok := s.jobs[jobID]
		if ok && record.snapshot.Status.Terminal() {
			snapshot := record.snapshot
			s.mu.Unlock()
			return snapshot, true
		}
		s.mu.Unlock()
		if !time.Now().Before(deadline) {
			return Snapshot{}, false
		}
		select {
		case <-s.ctx.Done():
			return Snapshot{}, false
		case <-time.After(50 * time.Millisecond):
		}
	}
}

// reconcileCancel 把 poller 决定的终态与“正在取消”的当前状态合并：
// 用户主动取消的优先，最终状态应为 cancelled 而不是 failed。
func reconcileCancel(current, decided Status) Status {
	if current == StatusCancelling {
		return StatusCancelled
	}
	return decided
}
