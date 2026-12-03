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
	if patch.RcloneSource != nil {
		s.doc.RcloneSource = *patch.RcloneSource
	}
	if patch.RcloneBin.Set {
		s.doc.RcloneBin = patch.RcloneBin.Value
	}
	if patch.RcloneConfig.Set {
		s.doc.RcloneConfig = patch.RcloneConfig.Value
	}
	if patch.RcloneRCURL.Set {
		s.doc.RcloneRCURL = patch.RcloneRCURL.Value
	}
	if patch.AutoStart != nil {
		s.doc.AutoStart = *patch.AutoStart
	}
	if patch.WorkspacePath.Set {
		s.doc.WorkspacePath = patch.WorkspacePath.Value
	}
	if patch.Notifications != nil {
		if err := ValidateNotifyConfig(*patch.Notifications); err != nil {
			return Document{}, err
		}
		s.doc.Notifications = *patch.Notifications
	}
	s.doc.UpdatedAt = time.Now().UTC()
	if err := persist.AtomicWriteJSON(s.path, s.doc); err != nil {
		return Document{}, err
	}
	return s.doc, nil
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
