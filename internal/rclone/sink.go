package rclone

import (
	"bytes"
	"strings"
	"sync"
)

// lineSink 收集子进程输出的行。用 io.Writer 直接挂在 exec.Cmd 上，而不是
// StdoutPipe/StderrPipe：os/exec 的 Wait 会在进程退出后关闭管道读端，与
// 还在读取的 goroutine 竞争时会丢掉最后几行——那往往正是 mount 启动失败
// 的原因（fuse 权限、路径错误）。
type lineSink struct {
	mu      sync.Mutex
	partial []byte
	lines   []string
	onLine  func(string)
}

// maxSinkLines 限制内存保留的行数，持续刷屏的子进程不会撑爆内存。
const maxSinkLines = 200

// maxPartialBytes 单行（或没有换行的输出块）的缓冲上限。
const maxPartialBytes = 64 * 1024

func newLineSink(onLine func(string)) *lineSink {
	return &lineSink{onLine: onLine}
}

func (s *lineSink) Write(p []byte) (int, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.partial = append(s.partial, p...)
	for {
		idx := bytes.IndexByte(s.partial, '\n')
		if idx < 0 {
			break
		}
		line := strings.TrimSuffix(string(s.partial[:idx]), "\r")
		s.partial = s.partial[idx+1:]
		s.emitLocked(line)
	}
	if len(s.partial) > maxPartialBytes {
		s.emitLocked(string(s.partial))
		s.partial = s.partial[:0]
	}
	return len(p), nil
}

func (s *lineSink) emitLocked(line string) {
	if line == "" {
		return
	}
	s.lines = append(s.lines, line)
	if len(s.lines) > maxSinkLines {
		s.lines = s.lines[len(s.lines)-maxSinkLines:]
	}
	if s.onLine != nil {
		s.onLine(line)
	}
}

// Drain 返回当前缓冲的全部行（含没有换行的尾部）并清空。
func (s *lineSink) Drain() string {
	if s == nil {
		return ""
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if len(s.partial) > 0 {
		s.emitLocked(string(s.partial))
		s.partial = s.partial[:0]
	}
	if len(s.lines) == 0 {
		return ""
	}
	out := strings.Join(s.lines, "\n")
	s.lines = s.lines[:0]
	return out
}
