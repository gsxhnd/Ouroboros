package serve

import (
	"context"
	"log/slog"
	"net"
	"net/http"
	"strconv"
	"time"

	"github.com/gsxhnd/ourboros/internal/app"
	"github.com/gsxhnd/ourboros/internal/httpapi"
	"github.com/gsxhnd/ourboros/internal/service"
)

type Running struct {
	URL  string
	Done <-chan struct{}
}

func start(ctx context.Context, state *app.State, svcs *service.Services, host string, port int, webDir string) (*Running, error) {
	if host == "" {
		host = "127.0.0.1"
	}
	listener, err := net.Listen("tcp", net.JoinHostPort(host, strconv.Itoa(port)))
	if err != nil {
		return nil, err
	}
	// SSE streams never finish on their own. Tying every request context to ctx
	// lets shutdown end them immediately instead of waiting out the timeout.
	server := &http.Server{
		Handler:     httpapi.Handler(svcs, webDir),
		BaseContext: func(net.Listener) context.Context { return ctx },
		// 只限 header/idle：Read/WriteTimeout 会掐断 SSE 长连接与大文件
		// 下载/上传，ReadHeaderTimeout 足以挡住慢速请求头占用连接
		// （该阶段发生在鉴权之前）。
		ReadHeaderTimeout: 10 * time.Second,
		IdleTimeout:       60 * time.Second,
	}
	go func() {
		if err := server.Serve(listener); err != nil && err != http.ErrServerClosed {
			slog.Error("http server stopped", "err", err)
		}
	}()

	done := make(chan struct{})
	go func() {
		defer close(done)
		<-ctx.Done()
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		if err := server.Shutdown(shutdownCtx); err != nil {
			// 有请求没在预算内结束（大文件下载、卡住的连接）：强制关掉
			// 连接，否则 state.Close 之后它们还会对着已关闭的存储继续跑。
			_ = server.Close()
		}
		state.Close()
	}()
	return &Running{URL: "http://" + listener.Addr().String(), Done: done}, nil
}
