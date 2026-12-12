package settings

import (
	"bytes"
	"encoding/json"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/gsxhnd/ourboros/internal/core"
	"github.com/gsxhnd/ourboros/internal/notify"
	"github.com/gsxhnd/ourboros/internal/persist"
)

const SchemaVersion = 1

// SourceKind records where the user chose the rclone binary from.
type SourceKind string

const (
	SourceCustom  SourceKind = "custom"
	SourceManaged SourceKind = "managed"
	SourceSystem  SourceKind = "system"
)

type Document struct {
	SchemaVersion uint32        `json:"schema_version"`
	RcloneSource  SourceKind    `json:"rclone_source"`
	RcloneBin     *string       `json:"rclone_bin"`
	RcloneConfig  *string       `json:"rclone_config"`
	RcloneRCURL   *string       `json:"rclone_rc_url"`
	AutoStart     bool          `json:"auto_start"`
	WorkspacePath *string       `json:"workspace_path"`
	Notifications notify.Config `json:"notifications"`
	UpdatedAt     time.Time     `json:"updated_at"`
}

// ResolveWorkspacePath returns where the workspace file lives: the configured
// path (relative ones are taken from dataDir), or workspace.json in dataDir.
func (d Document) ResolveWorkspacePath(dataDir string) string {
	if d.WorkspacePath == nil || *d.WorkspacePath == "" {
		return filepath.Join(dataDir, "workspace.json")
	}
	if filepath.IsAbs(*d.WorkspacePath) {
		return *d.WorkspacePath
	}
	return filepath.Join(dataDir, *d.WorkspacePath)
}

func DefaultDocument() Document {
	return Document{
		SchemaVersion: SchemaVersion,
		RcloneSource:  SourceSystem,
		UpdatedAt:     time.Now().UTC(),
	}
}

type Nullable[T any] struct {
	Set   bool
	Value *T
}

func (n *Nullable[T]) UnmarshalJSON(data []byte) error {
	n.Set = true
	if bytes.Equal(bytes.TrimSpace(data), []byte("null")) {
		n.Value = nil
		return nil
	}
	var value T
	if err := json.Unmarshal(data, &value); err != nil {
		return err
	}
	n.Value = &value
	return nil
}

type Patch struct {
	RcloneSource  *SourceKind      `json:"rclone_source"`
	RcloneBin     Nullable[string] `json:"rclone_bin"`
	RcloneConfig  Nullable[string] `json:"rclone_config"`
	RcloneRCURL   Nullable[string] `json:"rclone_rc_url"`
	AutoStart     *bool            `json:"auto_start"`
	WorkspacePath Nullable[string] `json:"workspace_path"`
	Notifications *notify.Config   `json:"notifications"`
}

type Store struct {
	mu   sync.Mutex
	path string
	doc  Document
}

func LoadOrCreate(path string) (*Store, error) {
	// 同一数据目录的第二个实例在这里就失败（见 persist.AcquireLock）。
	if _, err := persist.AcquireLock(path + ".lock"); err != nil {
		return nil, core.Conflict("settings are locked by another Ourboros instance: " + path)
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
		doc = DefaultDocument()
		if err := persist.AtomicWriteJSON(path, doc); err != nil {
			return nil, err
		}
	} else {
		return nil, core.IO(err)
	}
	return &Store{path: path, doc: doc}, nil
}

func (s *Store) Get() Document {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.doc
}

func (s *Store) Patch(patch Patch) (Document, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	// 先在副本上改、落盘成功后才替换内存文档：先改内存后落盘会在写失败
	// 时让内存与磁盘分叉，重启后设置凭空回滚。
	next := s.doc
	if patch.RcloneSource != nil {
		next.RcloneSource = *patch.RcloneSource
	}
	if patch.RcloneBin.Set {
		next.RcloneBin = patch.RcloneBin.Value
	}
	if patch.RcloneConfig.Set {
		next.RcloneConfig = patch.RcloneConfig.Value
	}
	if patch.RcloneRCURL.Set {
		next.RcloneRCURL = patch.RcloneRCURL.Value
	}
	if patch.AutoStart != nil {
		next.AutoStart = *patch.AutoStart
	}
	if patch.WorkspacePath.Set {
		if err := s.checkWorkspacePath(patch.WorkspacePath.Value); err != nil {
			return Document{}, err
		}
		next.WorkspacePath = patch.WorkspacePath.Value
	}
	if patch.Notifications != nil {
		if err := ValidateNotifyConfig(*patch.Notifications); err != nil {
			return Document{}, err
		}
		next.Notifications = *patch.Notifications
	}
	next.UpdatedAt = time.Now().UTC()
	if err := persist.AtomicWriteJSON(s.path, next); err != nil {
		return Document{}, err
	}
	s.doc = next
	return s.doc, nil
}

// checkWorkspacePath 在持久化之前拦住会让服务下次起不来的路径：
// 空值（恢复默认）直接放行；其余要求不含越界段、父目录可创建且目标可写。
// 工作区路径只在启动时读取（见 app.New），这里校验的是“重启后能加载”。
func (s *Store) checkWorkspacePath(value *string) error {
	if value == nil || *value == "" {
		return nil
	}
	raw := *value
	if strings.ContainsRune(raw, 0) {
		return core.InvalidRequest("workspace path contains a NUL byte")
	}
	clean := filepath.Clean(raw)
	if !filepath.IsAbs(clean) && (clean == ".." || strings.HasPrefix(clean, ".."+string(filepath.Separator))) {
		return core.InvalidRequest("workspace path may not escape the data directory: " + raw)
	}
	resolved := clean
	if !filepath.IsAbs(resolved) {
		resolved = filepath.Join(filepath.Dir(s.path), resolved)
	}
	if info, err := os.Stat(resolved); err == nil && info.IsDir() {
		return core.InvalidRequest("workspace path points at a directory: " + resolved)
	}
	dir := filepath.Dir(resolved)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return core.InvalidRequest("workspace path is not creatable: " + resolved)
	}
	probe, err := os.CreateTemp(dir, ".ourboros-probe-*")
	if err != nil {
		return core.InvalidRequest("workspace path is not writable: " + resolved)
	}
	name := probe.Name()
	_ = probe.Close()
	_ = os.Remove(name)
	return nil
}

func load(path string) (Document, error) {
	doc, err := persist.LoadVersioned[Document](path, "settings", migrate)
	if err != nil {
		return Document{}, err
	}
	if doc.RcloneSource == "" {
		doc.RcloneSource = SourceSystem
	}
	return doc, nil
}

// migrate upgrades a raw settings object to the current schema in place.
func migrate(value map[string]any, version uint32) error {
	switch version {
	case 0:
		value["schema_version"] = SchemaVersion
		if _, ok := value["rclone_source"]; !ok {
			value["rclone_source"] = SourceSystem
		}
		if _, ok := value["auto_start"]; !ok {
			value["auto_start"] = false
		}
		if _, ok := value["rclone_rc_url"]; !ok {
			value["rclone_rc_url"] = nil
		}
		if _, ok := value["updated_at"]; !ok {
			value["updated_at"] = time.Now().UTC()
		}
	case SchemaVersion:
	default:
		return core.UnsupportedSchema("settings", version)
	}
	return nil
}

// ValidateNotifyConfig 校验通知配置：URL 必须是 http(s)，开关打开时不能为空。
func ValidateNotifyConfig(config notify.Config) error {
	if !config.Enabled {
		return nil
	}
	parsed, err := url.Parse(strings.TrimSpace(config.URL))
	if err != nil || parsed.Scheme != "http" && parsed.Scheme != "https" || parsed.Host == "" {
		return core.InvalidRequest("notification url must be a valid http(s) url")
	}
	return nil
}
