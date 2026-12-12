package persist

import (
	"encoding/json"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"time"

	"github.com/gsxhnd/ourboros/internal/core"
)

func AtomicWrite(path string, data []byte) error {
	parent := filepath.Dir(path)
	if parent == "" || parent == "." {
		return core.InvalidPath("path has no parent: " + path)
	}
	if err := os.MkdirAll(parent, 0o755); err != nil {
		return core.IO(err)
	}
	tmp, err := os.CreateTemp(parent, "."+filepath.Base(path)+".*.tmp")
	if err != nil {
		return core.IO(err)
	}
	tmpName := tmp.Name()
	cleanup := true
	defer func() {
		if cleanup {
			_ = os.Remove(tmpName)
		}
	}()
	if _, err := tmp.Write(data); err != nil {
		_ = tmp.Close()
		return core.IO(err)
	}
	if err := tmp.Sync(); err != nil {
		_ = tmp.Close()
		return core.IO(err)
	}
	if err := tmp.Close(); err != nil {
		return core.IO(err)
	}
	if runtime.GOOS == "windows" {
		if _, err := os.Stat(path); err == nil {
			if err := os.Remove(path); err != nil {
				return core.IO(err)
			}
		}
	}
	if err := os.Rename(tmpName, path); err != nil {
		return core.IO(err)
	}
	cleanup = false
	syncDir(parent)
	return nil
}

// syncDir fsync 父目录：rename 只保证目录项就位，掉电时没有这次 fsync
// 可能让新文件回退到旧内容（不会损坏，但会丢一次写入）。Windows 没有
// 可用的目录 fsync，跳过。
func syncDir(dir string) {
	if runtime.GOOS == "windows" {
		return
	}
	d, err := os.Open(dir)
	if err != nil {
		return
	}
	defer d.Close()
	_ = d.Sync()
}

// staleTmpMaxAge 只清理足够旧的临时文件，避免误删另一个并发进程正在
// 写入的 .tmp。
const staleTmpMaxAge = time.Hour

// CleanupStaleTmp 删除崩溃（SIGKILL/掉电）遗留的 AtomicWrite 临时文件
// （.<base>.*.tmp）。正常路径会在返回前删掉自己的临时文件，只有进程在
// rename 之前死亡才会留下。
func CleanupStaleTmp(dir string) {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return
	}
	deadline := time.Now().Add(-staleTmpMaxAge)
	for _, entry := range entries {
		name := entry.Name()
		if !entry.Type().IsRegular() || !strings.HasPrefix(name, ".") || !strings.HasSuffix(name, ".tmp") {
			continue
		}
		info, err := entry.Info()
		if err != nil || info.ModTime().After(deadline) {
			continue
		}
		_ = os.Remove(filepath.Join(dir, name))
	}
}

func AtomicWriteJSON(path string, value any) error {
	data, err := json.MarshalIndent(value, "", "  ")
	if err != nil {
		return core.CorruptStore("failed to serialize " + path + ": " + err.Error())
	}
	data = append(data, '\n')
	return AtomicWrite(path, data)
}

func ReadJSONBytes(path string) ([]byte, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, core.IO(err)
	}
	return data, nil
}
