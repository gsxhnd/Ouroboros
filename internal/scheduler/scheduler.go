package scheduler

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"time"

	"github.com/gsxhnd/ourboros/internal/jobs"
	"github.com/gsxhnd/ourboros/internal/paths"
	"github.com/gsxhnd/ourboros/internal/workspace"
)

func Run(ctx context.Context, ws *workspace.Store, jobStore *jobs.Store) {
	// Presets support second-level time details and one-shot times are
	// absolute instants, so evaluate at the same granularity.
	ticker := time.NewTicker(time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			if err := tick(ws, jobStore); err != nil {
				slog.Warn("sync scheduler tick failed", "err", err)
			}
		}
	}
}

func tick(ws *workspace.Store, jobStore *jobs.Store) error {
	// 先取边清单，再对每个边重新读取最新文档求值：整轮共用一份快照会在
	// 用户并发编辑时按旧状态启动刚被禁用的任务，或用旧计划覆盖刚写入的
	// next_run（SetNextRun 写的是当前文档，但求值依据来自轮次开头的快照）。
	doc := ws.Get()
	edgeIDs := make([]string, 0, len(doc.Edges))
	for _, edge := range doc.Edges {
		if edge.Kind == workspace.EdgeSync && edge.Sync != nil {
			edgeIDs = append(edgeIDs, edge.ID)
		}
	}
	var errs []error
	for _, id := range edgeIDs {
		doc := ws.Get()
		edge := doc.Edge(id)
		if edge == nil || edge.Sync == nil {
			// 求值间隙任务被删除：跳过本轮。
			continue
		}
		// 双向同步（bisync）必须先手动完成一次 resync 初始化，否则计划任务
		// 每轮都会失败。
		if edge.Sync.Operation.TwoWay() && edge.Sync.LastResult == nil {
			continue
		}
		unit := runUnit{
			id:        edge.ID,
			enabled:   edge.Sync.Enabled,
			schedule:  edge.Sync.Schedule,
			nextRun:   edge.Sync.NextRun,
			operation: edge.Sync.Operation,
			options: jobs.Options{
				BWLimit:     edge.Sync.BWLimit,
				MaxTransfer: edge.Sync.MaxTransfer,
				Filters:     edge.Sync.Filters,
				Tuning:      edge.Sync.Tuning,
				Checksum:    edge.Sync.Checksum,
				Trigger:     jobs.TriggerScheduled,
			},
			endpoints: func() (paths.Locator, paths.Locator, error) {
				source, err := doc.NodeLocator(edge.Source, ws.Home())
				if err != nil {
					return paths.Locator{}, paths.Locator{}, err
				}
				target, err := doc.NodeLocator(edge.Target, ws.Home())
				return source, target, err
			},
		}
		if err := runDue(ws, jobStore, unit); err != nil {
			// 一个坏掉的单元（例如无效的 cron 表达式）不应阻塞同一轮里其他单元的求值。
			errs = append(errs, fmt.Errorf("edge %s: %w", id, err))
		}
	}
	return errors.Join(errs...)
}

// runUnit 是一个可按计划运行的单元：同步边。
type runUnit struct {
	id        string
	enabled   bool
	schedule  workspace.Schedule
	nextRun   *time.Time
	operation workspace.Operation
	options   jobs.Options
	endpoints func() (paths.Locator, paths.Locator, error)
}

func runDue(ws *workspace.Store, jobStore *jobs.Store, unit runUnit) error {
	now := time.Now().UTC()
	if !unit.enabled || !unit.schedule.Enabled {
		return nil
	}
	if jobStore.IsRunning(unit.id) {
		return nil
	}
	if unit.nextRun == nil {
		computed, err := NextRunAt(unit.schedule, now)
		if err != nil {
			return err
		}
		if computed != nil {
			return ws.SetNextRun(unit.id, computed)
		}
		return nil
	}
	if unit.nextRun.After(now) {
		return nil
	}
	source, target, err := unit.endpoints()
	if err != nil {
		return err
	}
	if !jobStore.Ready() {
		// Leave next_run in the past: the task runs on the first tick after the
		// rclone session comes back, without recording a failed run each tick.
		return nil
	}
	if _, err := jobStore.Start(unit.id, unit.operation, source, target, unit.options); err != nil {
		slog.Warn("scheduled run failed to start", "id", unit.id, "err", err)
		// Start has already persisted the failure. Do not retry every tick: a
		// one-shot is consumed, and a recurring task waits for its next slot.
		if unit.schedule.Mode == workspace.ModeOnce {
			if err := ws.DisableSchedule(unit.id); err != nil {
				slog.Warn("scheduled once run failed to start and could not disable its schedule", "id", unit.id, "err", err)
			}
		} else {
			computed, nextErr := NextRunAt(unit.schedule, time.Now().UTC())
			if nextErr != nil || computed == nil {
				fallback := time.Now().UTC().Add(time.Hour)
				computed = &fallback
			}
			if err := ws.SetNextRun(unit.id, computed); err != nil {
				slog.Warn("scheduled run failed to start and could not advance next_run", "id", unit.id, "err", err)
			}
		}
		return nil
	}
	// 单次计划触发即完成：停用计划并清掉 next_run，避免下个 tick 再次命中。
	if unit.schedule.Mode == workspace.ModeOnce {
		if err := ws.DisableSchedule(unit.id); err != nil {
			slog.Warn("scheduled once run finished but disabling the schedule failed", "id", unit.id, "err", err)
		}
		return nil
	}
	computed, err := NextRunAt(unit.schedule, time.Now().UTC())
	if err != nil || computed == nil {
		slog.Warn("scheduled run finished but next occurrence could not be computed; backing off one hour", "id", unit.id, "err", err)
		fallback := time.Now().UTC().Add(time.Hour)
		computed = &fallback
	}
	return ws.SetNextRun(unit.id, computed)
}

// NextRunAt 保留给调度器测试与 tick 使用；具体计算在 workspace.Schedule.NextAt，
// 这样创建工作区时也能把 next_run 一并算好。
func NextRunAt(schedule workspace.Schedule, from time.Time) (*time.Time, error) {
	return schedule.NextAt(from)
}
