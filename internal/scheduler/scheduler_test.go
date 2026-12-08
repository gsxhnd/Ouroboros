package scheduler

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/gsxhnd/ourboros/internal/events"
	"github.com/gsxhnd/ourboros/internal/jobs"
	"github.com/gsxhnd/ourboros/internal/workspace"
)

func TestNextRunHourly(t *testing.T) {
	preset := workspace.PresetHourly
	schedule := workspace.Schedule{
		Mode:     workspace.ModePreset,
		Preset:   &preset,
		Timezone: "UTC",
		Enabled:  true,
	}
	from := time.Date(2026, 9, 9, 10, 15, 0, 0, time.UTC)
	next, err := NextRunAt(schedule, from)
	if err != nil {
		t.Fatal(err)
	}
	want := time.Date(2026, 9, 9, 11, 0, 0, 0, time.UTC)
	if next == nil || !next.Equal(want) {
		t.Fatalf("next %v", next)
	}
}

func TestNextRunDisabled(t *testing.T) {
	next, err := NextRunAt(workspace.DisabledSchedule(), time.Now().UTC())
	if err != nil {
		t.Fatal(err)
	}
	if next != nil {
		t.Fatal("expected nil")
	}
}

// 一个损坏的调度单元（例如无效时区）只应让自身报错，不能中断同一轮 tick
// 中其他单元的求值：坏单元排在前面，好单元仍要完成 NextRun 的落盘。
func TestTickContinuesPastBrokenUnit(t *testing.T) {
	home := t.TempDir()
	dir := filepath.Join(home, "a")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	// 直接落一个磁盘文档（绕过 API 校验，模拟手改文件）：第一个 sync 边带无效
	// 时区（每次求值必失败），第二个是健康的 hourly 计划、NextRun 为空。
	doc := `{
	  "schema_version": 1,
	  "revision": 1,
	  "nodes": [
	    {"id": "a", "kind": "local", "label": "a", "local_path": "%s"},
	    {"id": "b", "kind": "local", "label": "b", "local_path": "%s"}
	  ],
	  "edges": [
	    {"id": "bad", "source": "a", "target": "b", "kind": "sync",
	     "sync": {"operation": "copy", "enabled": true,
	              "schedule": {"mode": "preset", "preset": "hourly", "timezone": "Not/AZone", "enabled": true}}},
	    {"id": "good", "source": "a", "target": "b", "kind": "sync",
	     "sync": {"operation": "copy", "enabled": true,
	              "schedule": {"mode": "preset", "preset": "hourly", "timezone": "UTC", "enabled": true}}}
	  ]
	}`
	target := filepath.Join(home, "b")
	if err := os.MkdirAll(target, 0o755); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(home, "workspace.json")
	if err := os.WriteFile(path, []byte(fmt.Sprintf(doc, dir, target)), 0o644); err != nil {
		t.Fatal(err)
	}
	ws, err := workspace.LoadOrCreate(path, home)
	if err != nil {
		t.Fatal(err)
	}

	err = tick(ws, jobs.New(context.Background(), events.New(), nil, nil, nil))
	if err == nil {
		t.Fatal("expected error about edge bad")
	}
	if !strings.Contains(err.Error(), "edge bad") {
		t.Fatalf("expected joined error to mention edge bad: %v", err)
	}
	after := ws.Get()
	found := false
	for _, edge := range after.Edges {
		if edge.ID == "good" && edge.Sync != nil && edge.Sync.NextRun != nil {
			found = true
		}
	}
	if !found {
		t.Fatal("healthy edge did not get its next run computed; the broken edge still blocks the tick")
	}
}

func TestTickSkipsDueTaskWhenRcloneNotReady(t *testing.T) {
	home := t.TempDir()
	source := filepath.Join(home, "src")
	target := filepath.Join(home, "dst")
	for _, dir := range []string{source, target} {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	ws, err := workspace.LoadOrCreate(filepath.Join(home, "workspace.json"), home)
	if err != nil {
		t.Fatal(err)
	}
	preset := workspace.PresetDaily
	task, _, err := ws.CreateSyncTask(workspace.CreateSyncTask{
		Name:      "due",
		Operation: workspace.OpCopy,
		Source:    workspace.TaskEndpoint{Kind: "local", Path: source},
		Target:    workspace.TaskEndpoint{Kind: "local", Path: target},
		Schedule: &workspace.Schedule{
			Mode: workspace.ModePreset, Preset: &preset, Timezone: "UTC", Enabled: true,
		},
	}, nil, false)
	if err != nil {
		t.Fatal(err)
	}
	past := time.Now().UTC().Add(-time.Minute)
	if err := ws.SetNextRun(task.ID, &past); err != nil {
		t.Fatal(err)
	}
	jobStore := jobs.New(context.Background(), events.New(), nil, nil, nil)
	if err := tick(ws, jobStore); err != nil {
		t.Fatal(err)
	}
	after := ws.Get()
	edge := after.Edge(task.ID)
	if edge == nil || edge.Sync == nil || edge.Sync.NextRun == nil || !edge.Sync.NextRun.Equal(past) {
		t.Fatalf("next_run changed without a ready rclone: %+v", edge)
	}
	if got := jobStore.List(); len(got) != 0 {
		t.Fatalf("a job was started while rclone was not ready: %+v", got)
	}
}

func TestNextRunOnce(t *testing.T) {
	future := time.Date(2026, 12, 25, 8, 0, 0, 0, time.UTC)
	past := time.Date(2026, 1, 1, 8, 0, 0, 0, time.UTC)
	from := time.Date(2026, 9, 9, 10, 15, 0, 0, time.UTC)

	next, err := NextRunAt(workspace.Schedule{Mode: workspace.ModeOnce, At: &future, Timezone: "UTC", Enabled: true}, from)
	if err != nil {
		t.Fatal(err)
	}
	if next == nil || !next.Equal(future) {
		t.Fatalf("next %v, want %v", next, future)
	}

	// A past one-shot is still returned so an enabled legacy schedule can be
	// caught up by the scheduler, instead of being silently dropped.
	next, err = NextRunAt(workspace.Schedule{Mode: workspace.ModeOnce, At: &past, Timezone: "UTC", Enabled: true}, from)
	if err != nil {
		t.Fatal(err)
	}
	if next == nil || !next.Equal(past) {
		t.Fatalf("past once = %v, want %v", next, past)
	}

	if _, err = NextRunAt(workspace.Schedule{Mode: workspace.ModeOnce, Timezone: "UTC", Enabled: true}, from); err == nil {
		t.Fatal("once without a time should error")
	}
}
