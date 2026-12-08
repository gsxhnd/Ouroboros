package workspace

import (
	"testing"
	"time"
)

func TestCreateSyncTaskReusesNodes(t *testing.T) {
	store := newTaskStore(t)
	local := tempLocalDir(t)
	first, _, err := store.CreateSyncTask(CreateSyncTask{
		Revision:  0,
		Name:      "backup",
		Operation: OpSync,
		Source:    TaskEndpoint{Kind: "local", Path: local},
		Target:    TaskEndpoint{Kind: "remote", Remote: "archive", Path: "docs"},
		BWLimit:   "10MiB",
	}, nil, false)
	if err != nil {
		t.Fatal(err)
	}
	if first.Destructive != true || first.BWLimit != "10MiB" {
		t.Fatalf("unexpected task %+v", first)
	}
	if first.Source.Kind != "local" || first.Target.Remote != "archive" {
		t.Fatalf("unexpected endpoints %+v", first)
	}
	_, revision := store.SyncTasks()
	if revision != 1 {
		t.Fatalf("revision %d", revision)
	}
	// 相同端点复用节点：节点数量保持 2。
	second, _, err := store.CreateSyncTask(CreateSyncTask{
		Revision:  revision,
		Name:      "mirror",
		Operation: OpBisync,
		Source:    TaskEndpoint{Kind: "local", Path: local},
		Target:    TaskEndpoint{Kind: "remote", Remote: "archive", Path: "docs"},
	}, nil, false)
	if err != nil {
		t.Fatal(err)
	}
	if second.ID == first.ID {
		t.Fatal("expected new task id")
	}
	doc := store.Get()
	if len(doc.Nodes) != 2 {
		t.Fatalf("expected nodes reused, got %d", len(doc.Nodes))
	}
}

func TestCreateSyncTaskValidation(t *testing.T) {
	store := newTaskStore(t)
	local := tempLocalDir(t)
	cases := []CreateSyncTask{
		{Name: "", Operation: OpCopy, Source: TaskEndpoint{Kind: "local", Path: local}, Target: TaskEndpoint{Kind: "remote", Remote: "a"}},
		{Name: "x", Operation: "bogus", Source: TaskEndpoint{Kind: "local", Path: local}, Target: TaskEndpoint{Kind: "remote", Remote: "a"}},
		{Name: "x", Operation: OpCopy, Source: TaskEndpoint{Kind: "local", Path: local}, Target: TaskEndpoint{Kind: "remote", Remote: "a"}, BWLimit: "bogus"},
		{Name: "x", Operation: OpCopy, Source: TaskEndpoint{Kind: "local", Path: local}, Target: TaskEndpoint{Kind: "remote", Remote: "a"}, MaxTransfer: "10M:00:00"},
		{Name: "x", Operation: OpCopy, Source: TaskEndpoint{Kind: "local", Path: "relative/path"}, Target: TaskEndpoint{Kind: "remote", Remote: "a"}},
		{Name: "x", Operation: OpCopy, Source: TaskEndpoint{Kind: "remote", Remote: "missing", Path: ""}, Target: TaskEndpoint{Kind: "remote", Remote: "a"}},
	}
	for i, req := range cases {
		if _, _, err := store.CreateSyncTask(req, []string{"a"}, true); err == nil {
			t.Fatalf("case %d should fail", i)
		}
	}
	// 相同名称冲突
	_, revision := store.SyncTasks()
	_, _, err := store.CreateSyncTask(CreateSyncTask{
		Revision:  revision,
		Name:      "backup",
		Operation: OpCopy,
		Source:    TaskEndpoint{Kind: "local", Path: local},
		Target:    TaskEndpoint{Kind: "remote", Remote: "archive", Path: "docs"},
	}, nil, false)
	if err != nil {
		t.Fatal(err)
	}
	if _, _, err := store.CreateSyncTask(CreateSyncTask{
		Revision:  revision + 1,
		Name:      "backup",
		Operation: OpCopy,
		Source:    TaskEndpoint{Kind: "local", Path: local},
		Target:    TaskEndpoint{Kind: "remote", Remote: "archive", Path: "other"},
	}, nil, false); err == nil {
		t.Fatal("expected duplicate name conflict")
	}
}

func TestCreateOnceScheduleComputesNextRun(t *testing.T) {
	store := newTaskStore(t)
	source := tempLocalDir(t)
	target := tempLocalDir(t)
	at := time.Now().UTC().Add(2 * time.Minute).Truncate(time.Second)
	enabled := true
	task, _, err := store.CreateSyncTask(CreateSyncTask{
		Revision:  0,
		Name:      "once",
		Operation: OpCopy,
		Source:    TaskEndpoint{Kind: "local", Path: source},
		Target:    TaskEndpoint{Kind: "local", Path: target},
		Schedule:  &Schedule{Mode: ModeOnce, At: &at, Timezone: "UTC", Enabled: true},
		Enabled:   &enabled,
	}, nil, false)
	if err != nil {
		t.Fatal(err)
	}
	if task.NextRun == nil || !task.NextRun.Equal(at) {
		t.Fatalf("next_run = %v, want %v", task.NextRun, at)
	}
}

func TestCreateOnceScheduleRejectsPast(t *testing.T) {
	store := newTaskStore(t)
	source := tempLocalDir(t)
	target := tempLocalDir(t)
	at := time.Now().UTC().Add(-time.Minute)
	if _, _, err := store.CreateSyncTask(CreateSyncTask{
		Revision:  0,
		Name:      "past-once",
		Operation: OpCopy,
		Source:    TaskEndpoint{Kind: "local", Path: source},
		Target:    TaskEndpoint{Kind: "local", Path: target},
		Schedule:  &Schedule{Mode: ModeOnce, At: &at, Timezone: "UTC", Enabled: true},
	}, nil, false); err == nil {
		t.Fatal("expected a past one-shot schedule to be rejected")
	}
}

func TestPatchScheduleRecomputesNextRun(t *testing.T) {
	store := newTaskStore(t)
	source := tempLocalDir(t)
	target := tempLocalDir(t)
	preset := PresetDaily
	task, _, err := store.CreateSyncTask(CreateSyncTask{
		Revision:  0,
		Name:      "timed",
		Operation: OpCopy,
		Source:    TaskEndpoint{Kind: "local", Path: source},
		Target:    TaskEndpoint{Kind: "local", Path: target},
		Schedule: &Schedule{
			Mode: ModePreset, Preset: &preset, Minute: intPtr(0), Hour: intPtr(3),
			Timezone: "UTC", Enabled: true,
		},
	}, nil, false)
	if err != nil {
		t.Fatal(err)
	}
	if task.NextRun == nil {
		t.Fatal("create should compute next_run")
	}

	weekly := PresetWeekly
	schedule := Schedule{
		Mode: ModePreset, Preset: &weekly, Minute: intPtr(0), Hour: intPtr(4),
		Weekday: intPtr(5), Timezone: "UTC", Enabled: true,
	}
	updated, _, err := store.PatchSyncTask(task.ID, PatchSyncTask{
		Revision: store.Get().Revision,
		Schedule: &schedule,
	}, nil, false)
	if err != nil {
		t.Fatal(err)
	}
	// The exact instant depends on the test's wall clock; what matters is
	// that the old daily 03:00 next_run was replaced with a new one.
	if updated.NextRun == nil || updated.NextRun.Equal(*task.NextRun) {
		t.Fatalf("next_run was not recomputed: %v (old %v)", updated.NextRun, task.NextRun)
	}

	disabled := false
	updated, _, err = store.PatchSyncTask(task.ID, PatchSyncTask{
		Revision: store.Get().Revision,
		Enabled:  &disabled,
	}, nil, false)
	if err != nil {
		t.Fatal(err)
	}
	if updated.NextRun != nil {
		t.Fatalf("disabled task kept next_run: %v", updated.NextRun)
	}
	enabled := true
	updated, _, err = store.PatchSyncTask(task.ID, PatchSyncTask{
		Revision: store.Get().Revision,
		Enabled:  &enabled,
	}, nil, false)
	if err != nil {
		t.Fatal(err)
	}
	if updated.NextRun == nil {
		t.Fatal("re-enabled task did not recompute next_run")
	}
}

func TestDeleteTaskKeepsManualNode(t *testing.T) {
	store := newTaskStore(t)
	manualPath := tempLocalDir(t)
	doc, err := store.CreateNode(CreateNode{
		Kind: NodeLocal, Label: "My Manual Node", LocalPath: &manualPath,
	}, nil, false)
	if err != nil {
		t.Fatal(err)
	}
	manualID := doc.Nodes[0].ID
	target := tempLocalDir(t)
	task, _, err := store.CreateSyncTask(CreateSyncTask{
		Revision:  doc.Revision,
		Name:      "reuse-manual",
		Operation: OpCopy,
		Source:    TaskEndpoint{Kind: "local", Path: manualPath},
		Target:    TaskEndpoint{Kind: "local", Path: target},
	}, nil, false)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := store.DeleteSyncTask(task.ID, store.Get().Revision); err != nil {
		t.Fatal(err)
	}
	doc = store.Get()
	found := false
	for _, node := range doc.Nodes {
		if node.ID == manualID {
			found = true
		}
	}
	if !found {
		t.Fatalf("manually created node was removed: %+v", doc.Nodes)
	}
	if len(doc.Nodes) != 1 {
		t.Fatalf("auto-created target node was kept: %+v", doc.Nodes)
	}
}

func TestPatchAndDeleteSyncTask(t *testing.T) {
	store := newTaskStore(t)
	local := tempLocalDir(t)
	other := tempLocalDir(t)
	task, _, err := store.CreateSyncTask(CreateSyncTask{
		Revision:  0,
		Name:      "backup",
		Operation: OpCopy,
		Source:    TaskEndpoint{Kind: "local", Path: local},
		Target:    TaskEndpoint{Kind: "remote", Remote: "archive", Path: "docs"},
	}, nil, false)
	if err != nil {
		t.Fatal(err)
	}
	_, revision := store.SyncTasks()
	updated, _, err := store.PatchSyncTask(task.ID, PatchSyncTask{
		Revision:    revision,
		Operation:   ptrOperation(OpSync),
		BWLimit:     ptrString("5M"),
		MaxTransfer: ptrString("1GiB"),
	}, nil, false)
	if err != nil {
		t.Fatal(err)
	}
	if updated.Operation != OpSync || updated.BWLimit != "5M" || updated.MaxTransfer != "1GiB" {
		t.Fatalf("unexpected patch result %+v", updated)
	}
	if !updated.Destructive {
		t.Fatal("sync operation should be destructive")
	}

	// 更换端点后旧节点被清理。
	_, revision = store.SyncTasks()
	patched, _, err := store.PatchSyncTask(task.ID, PatchSyncTask{
		Revision: revision,
		Source:   ptrEndpoint(TaskEndpoint{Kind: "local", Path: other}),
	}, nil, false)
	if err != nil {
		t.Fatal(err)
	}
	if patched.Source.Path != other {
		t.Fatalf("unexpected source %+v", patched.Source)
	}
	doc := store.Get()
	if len(doc.Nodes) != 2 {
		t.Fatalf("expected orphan node removed, got %d", len(doc.Nodes))
	}

	// 删除任务同样清理节点。
	_, revision = store.SyncTasks()
	if _, err := store.DeleteSyncTask(task.ID, revision); err != nil {
		t.Fatal(err)
	}
	doc = store.Get()
	if len(doc.Edges) != 0 || len(doc.Nodes) != 0 {
		t.Fatalf("expected empty document, got %d edges %d nodes", len(doc.Edges), len(doc.Nodes))
	}
	if _, err := store.DeleteSyncTask(task.ID, store.Get().Revision); err == nil {
		t.Fatal("expected deleting missing task to fail")
	}
}
