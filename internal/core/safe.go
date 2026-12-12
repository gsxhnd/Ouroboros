package core

import "log/slog"

// Recover 记录并吞掉 goroutine 里的 panic。后台 goroutine（调度器、任务
// 轮询、挂载监视、下载）解析的是外部输入，任何未预期的 panic 不应把整个
// 服务带下线——恢复只结束这一个工作单元。
func Recover(name string) {
	if r := recover(); r != nil {
		slog.Error("background goroutine panicked", "name", name, "panic", r)
	}
}

// Go 在新 goroutine 里运行 fn，并带 panic 恢复。
func Go(name string, fn func()) {
	go func() {
		defer Recover(name)
		fn()
	}()
}
