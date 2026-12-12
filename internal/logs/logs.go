// Package logs 把进程日志落到本地文件，同时保留 stderr 输出。
// 目录打不开（例如工作目录不可写）时返回错误，调用方降级为仅 stderr：
// 日志是增强功能，不允许影响服务启动。
package logs

import (
	"os"
	"path/filepath"
	"sync"
)

// maxLogBytes 单个日志文件上限；超过后改名为 .old，只保留一代旧日志。
// 启动时检查一次，运行期间由 Write 按阈值滚动——否则长驻进程加上一条
// 每秒告警的路径（调度器 tick 失败）可以把磁盘写满。
const maxLogBytes = 20 << 20

// FileName 日志目录里的文件名。
const FileName = "ourboros.log"

// File 同时写 stderr 与日志文件，供 slog 作为 handler 的输出。
type File struct {
	mu sync.Mutex
	// stderr-only 模式下 file 为 nil，只写 stderr。
	file *os.File
	path string
	size int64
}

// Write 实现 io.Writer；日志文件超过上限时先滚动再继续写。
func (f *File) Write(p []byte) (int, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.file == nil {
		return os.Stderr.Write(p)
	}
	f.size += int64(len(p))
	if f.size > maxLogBytes {
		f.rotateLocked()
	}
	_, fileErr := f.file.Write(p)
	_, _ = os.Stderr.Write(p)
	if fileErr != nil {
		return 0, fileErr
	}
	return len(p), nil
}

// rotateLocked 把当前日志改名为 .old 并重新打开新文件。轮转失败时尽量
// 继续写（先重新打开原文件），日志暂时超过阈值好过丢日志或写不进去。
func (f *File) rotateLocked() {
	_ = f.file.Close()
	if err := os.Rename(f.path, f.path+".old"); err != nil {
		// 改名失败（例如 .old 被占用）：直接追加回原文件继续。
		file, openErr := os.OpenFile(f.path, os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o600)
		if openErr == nil {
			f.file = file
		} else {
			f.file = nil
		}
		return
	}
	file, err := os.OpenFile(f.path, os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o600)
	if err != nil {
		// 新文件打不开就退回 stderr-only，不能让日志把进程写挂。
		f.file = nil
		return
	}
	f.file = file
	f.size = 0
}

// Close 关闭日志文件；无文件（stderr-only）时是安全空操作。
func (f *File) Close() error {
	if f == nil {
		return nil
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.file == nil {
		return nil
	}
	err := f.file.Close()
	f.file = nil
	return err
}

// Setup 创建日志目录并打开日志文件。dir 为空时只返回 stderr 输出。
func Setup(dir string) (*File, error) {
	if dir == "" {
		return &File{}, nil
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return nil, err
	}
	path := filepath.Join(dir, FileName)
	size := int64(0)
	if info, err := os.Stat(path); err == nil {
		size = info.Size()
		if size > maxLogBytes {
			_ = os.Rename(path, path+".old")
			size = 0
		}
	}
	file, err := os.OpenFile(path, os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o600)
	if err != nil {
		return nil, err
	}
	return &File{file: file, path: path, size: size}, nil
}
