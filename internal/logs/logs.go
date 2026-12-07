// Package logs 把进程日志落到本地文件，同时保留 stderr 输出。
// 目录打不开（例如工作目录不可写）时返回错误，调用方降级为仅 stderr：
// 日志是增强功能，不允许影响服务启动。
package logs

import (
	"io"
	"os"
	"path/filepath"
)

// maxLogBytes 单个日志文件上限；超过后在下次启动时改名为 .old，
// 只保留一代旧日志，避免无限增长。
const maxLogBytes = 20 << 20

// FileName 日志目录里的文件名。
const FileName = "ourboros.log"

// File 同时写 stderr 与日志文件，供 slog 作为 handler 的输出。
type File struct {
	multi io.Writer
	file  *os.File
}

// Write 实现 io.Writer。
func (f *File) Write(p []byte) (int, error) {
	return f.multi.Write(p)
}

// Close 关闭日志文件；无文件（stderr-only）时是安全空操作。
func (f *File) Close() error {
	if f == nil || f.file == nil {
		return nil
	}
	return f.file.Close()
}

// Setup 创建日志目录并打开日志文件。dir 为空时只返回 stderr 输出。
func Setup(dir string) (*File, error) {
	if dir == "" {
		return &File{multi: os.Stderr}, nil
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return nil, err
	}
	path := filepath.Join(dir, FileName)
	if info, err := os.Stat(path); err == nil && info.Size() > maxLogBytes {
		_ = os.Rename(path, path+".old")
	}
	file, err := os.OpenFile(path, os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o600)
	if err != nil {
		return nil, err
	}
	return &File{multi: io.MultiWriter(os.Stderr, file), file: file}, nil
}
