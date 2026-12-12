package serve

import (
	"context"
	"log/slog"

	"github.com/gsxhnd/ourboros/internal/app"
	"github.com/gsxhnd/ourboros/internal/cli"
	"github.com/gsxhnd/ourboros/internal/core"
	"github.com/gsxhnd/ourboros/internal/scheduler"
	"github.com/gsxhnd/ourboros/internal/service"
	"github.com/gsxhnd/ourboros/internal/webui"
)

func Run(ctx context.Context, args cli.ServerArgs) (*Running, error) {
	if err := cli.AssertBindHost(args.Host, args.AuthToken); err != nil {
		return nil, err
	}
	webDir, err := resolveWeb(args)
	if err != nil {
		return nil, err
	}
	state, err := app.New(ctx, appConfig(args))
	if err != nil {
		return nil, err
	}
	if args.AuthToken != "" {
		slog.Info("http auth enabled: /api requires a bearer token")
	}
	if args.NoAutoRclone || !state.Settings.Get().AutoStart {
		slog.Info("rclone auto-start disabled")
	} else if _, err := state.Rclone.EnsureRunning(ctx); err != nil {
		slog.Warn("rclone is not ready", "err", err)
	}
	if webDir != "" {
		slog.Info("serving web UI", "dir", webDir)
	} else {
		slog.Info("API-only mode. Pass --webui / --web-dir or set OURBOROS_WEB_DIR to serve the UI.")
	}
	running, err := start(ctx, state, service.New(state), args.Host, args.Port, webDir)
	if err != nil {
		// start 失败（端口被占等）后进程会直接退出，而 rclone rcd 已经被
		// EnsureRunning 拉起且不随进程死亡：这里必须显式回收，否则每次
		// 启动失败都留下一个孤儿 rcd。
		state.Close()
		return nil, err
	}
	core.Go("scheduler", func() { scheduler.Run(ctx, state.Workspace, state.Jobs) })
	return running, nil
}

func resolveWeb(args cli.ServerArgs) (string, error) {
	if args.WebDirExplicit {
		return webui.Require(args.WebDir)
	}
	return webui.Discover(), nil
}

func appConfig(args cli.ServerArgs) app.Config {
	return app.Config{
		DataDir:      args.DataDir,
		BindHost:     args.Host,
		BindPort:     args.Port,
		AuthToken:    args.AuthToken,
		HistoryPath:  args.HistoryDB,
		RcloneBin:    args.RcloneBin,
		RcloneURL:    args.RcloneURL,
		RcloneConfig: args.RcloneConfig,
		RcloneUser:   args.RcloneUser,
		RclonePass:   args.RclonePass,
	}
}
