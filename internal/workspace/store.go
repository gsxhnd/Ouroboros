package workspace

import (
	"os"
	"path/filepath"
	"strconv"
	"sync"
	"time"

	"github.com/gsxhnd/ourboros/internal/core"
	"github.com/gsxhnd/ourboros/internal/persist"
)

type Store struct {
	path string
	mu   sync.Mutex
	doc  Document
	home string
}

func LoadOrCreate(path, home string) (*Store, error) {
	// 同一数据目录的第二个实例在这里就失败：两个进程会用各自的整份文档
	// 互相覆盖（见 persist.AcquireLock）。
	if _, err := persist.AcquireLock(path + ".lock"); err != nil {
		return nil, core.Conflict("workspace is locked by another Ourboros instance: " + path)
	}
	// 启动时顺手清掉上次崩溃遗留的写入临时文件。
	persist.CleanupStaleTmp(filepath.Dir(path))
	var doc Document
	if _, err := os.Stat(path); err == nil {
		loaded, err := load(path)
		if err != nil {
			return nil, err
		}
		doc = loaded
	} else if os.IsNotExist(err) {
		doc = EmptyDocument()
		if err := persist.AtomicWriteJSON(path, doc); err != nil {
			return nil, err
		}
	} else {
		return nil, core.IO(err)
	}
	if doc.Nodes == nil {
		doc.Nodes = []Node{}
	}
	if doc.Edges == nil {
		doc.Edges = []Edge{}
	}
	return &Store{path: path, doc: doc, home: home}, nil
}

func (s *Store) Home() string { return s.home }

func (s *Store) Get() Document {
	s.mu.Lock()
	defer s.mu.Unlock()
	return cloneDoc(s.doc)
}

// 以下内部写遵循与 mutate 相同的顺序：先在副本上改、落盘成功后才替换
// 内存文档。先改内存后落盘会在写失败（磁盘满、NFS 抖动）时让内存与磁盘
// 分叉——API 读到“已保存”的假象，重启即消失。
func (s *Store) RecordJobResult(runID string, result LastResult, nextRun *time.Time) (Document, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	next := cloneDoc(s.doc)
	if edge := next.Edge(runID); edge != nil && edge.Sync != nil {
		edge.Sync.LastResult = &result
		if nextRun != nil {
			edge.Sync.NextRun = nextRun
		}
	} else {
		return cloneDoc(s.doc), nil
	}
	next.Revision++
	next.UpdatedAt = time.Now().UTC()
	if err := persist.AtomicWriteJSON(s.path, next); err != nil {
		return Document{}, err
	}
	s.doc = next
	return cloneDoc(s.doc), nil
}

func (s *Store) SetNextRun(runID string, nextRun *time.Time) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	next := cloneDoc(s.doc)
	if edge := next.Edge(runID); edge != nil && edge.Sync != nil {
		edge.Sync.NextRun = nextRun
	} else {
		return nil
	}
	next.UpdatedAt = time.Now().UTC()
	if err := persist.AtomicWriteJSON(s.path, next); err != nil {
		return err
	}
	s.doc = next
	return nil
}

// DisableSchedule 停用一个同步计划的调度并清掉 next_run：单次计划触发后
// 由调度器调用，避免下个 tick 再次命中同一时刻。
func (s *Store) DisableSchedule(runID string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	next := cloneDoc(s.doc)
	if edge := next.Edge(runID); edge != nil && edge.Sync != nil {
		edge.Sync.Schedule.Enabled = false
		edge.Sync.NextRun = nil
	} else {
		return nil
	}
	next.UpdatedAt = time.Now().UTC()
	if err := persist.AtomicWriteJSON(s.path, next); err != nil {
		return err
	}
	s.doc = next
	return nil
}

func (s *Store) mutate(expected uint64, remotes []string, remotesKnown bool, mutate func(*Document) error) (Document, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.doc.Revision != expected {
		return Document{}, core.ConflictDetail(
			"workspace revision is stale: expected "+strconv.FormatUint(expected, 10)+", found "+strconv.FormatUint(s.doc.Revision, 10),
			map[string]any{
				"kind":     "workspace_revision",
				"expected": expected,
				"found":    s.doc.Revision,
			},
		)
	}
	next := cloneDoc(s.doc)
	if err := mutate(&next); err != nil {
		return Document{}, err
	}
	if err := Validate(&next, remotes, remotesKnown, s.home); err != nil {
		return Document{}, err
	}
	next.Revision++
	next.UpdatedAt = time.Now().UTC()
	if next.Nodes == nil {
		next.Nodes = []Node{}
	}
	if next.Edges == nil {
		next.Edges = []Edge{}
	}
	if err := persist.AtomicWriteJSON(s.path, next); err != nil {
		return Document{}, err
	}
	s.doc = next
	return cloneDoc(s.doc), nil
}
