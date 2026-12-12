package rclone

import (
	"context"
	"crypto/rand"
	"errors"
	"log/slog"
	"net"
	"os"
	"os/exec"
	"strings"
	"time"

	"github.com/gsxhnd/ourboros/internal/core"
)

type spawnedDaemon struct {
	child *childProc
	rcURL string
	auth  Auth
}

func generateAuth() (Auth, error) {
	user, err := randomToken(16)
	if err != nil {
		return Auth{}, err
	}
	pass, err := randomToken(32)
	if err != nil {
		return Auth{}, err
	}
	return Auth{User: user, Pass: pass}, nil
}

func spawnDaemon(ctx context.Context, settings Settings, client *Client) (*spawnedDaemon, error) {
	// 端口是先监听再关闭、交给 rclone 重新绑定的（见 pickLocalPort），中间
	// 的窗口里端口可能被本机其他进程抢走导致启动失败。这类失败是快速且
	// 确定的，换一个端口重试即可；二进制缺失、ctx 取消等不重试。
	var lastErr error
	for attempt := 0; attempt < 3; attempt++ {
		spawned, err := spawnDaemonOnce(ctx, settings, client)
		if err == nil {
			return spawned, nil
		}
		lastErr = err
		if ctx.Err() != nil || !retryableSpawn(err) {
			return nil, err
		}
		slog.Warn("rclone rcd startup failed, retrying with a new port", "attempt", attempt+1, "err", err)
	}
	return nil, lastErr
}

// retryableSpawn 只对“rclone 起了但立刻退出”的快速失败重试；就绪超时
// （可能等了数秒）与二进制缺失重试没有意义。
func retryableSpawn(err error) bool {
	return err != nil && strings.Contains(err.Error(), "exited before it became ready")
}

func spawnDaemonOnce(ctx context.Context, settings Settings, client *Client) (*spawnedDaemon, error) {
	port, err := pickLocalPort()
	if err != nil {
		return nil, err
	}
	rcAddr := "127.0.0.1:" + port
	rcURL := "http://" + rcAddr
	auth, err := generateAuth()
	if err != nil {
		return nil, core.IO(err)
	}
	// --rc-serve allows GET requests to stream remote objects through the RC
	// HTTP interface; ourboros uses it for /api/files/download. The RC always
	// has auth set (RCLONE_RC_USER/RCLONE_RC_PASS below) and stays on
	// 127.0.0.1, so the file server is never exposed unauthenticated.
	cmd := exec.Command(settings.Bin, "rcd", "--rc-addr", rcAddr, "--rc-job-expire-duration", "24h", "--rc-serve")
	cmd.Env = append(os.Environ(), "RCLONE_RC_USER="+auth.User, "RCLONE_RC_PASS="+auth.Pass)
	if settings.Config != "" {
		cmd.Args = append(cmd.Args, "--config", settings.Config)
	}
	if settings.LogFile != "" {
		// 结构化日志供预演清单读取；NOTICE 级别包含 rclone 的
		// “Skipped ... as --dry-run is set” 变更记录，同时避免写入过多
		// INFO/DEBUG 噪声。文件不轮转，偏移量在每次预演前记录。
		cmd.Args = append(cmd.Args,
			"--log-file", settings.LogFile,
			"--log-file-max-size", "50M",
			"--log-file-max-backups", "2",
			"--use-json-log",
			"--log-level", "NOTICE",
		)
	}
	slog.Info("starting rclone rcd", "bin", settings.Bin, "rc_addr", rcAddr)
	// writer 而非管道：Wait 关闭管道会与读取 goroutine 竞争丢掉尾部输出；
	// 这里同时保留一份给启动失败时的错误详情。
	stderr := newLineSink(func(line string) { slog.Debug(line, "target", "rclone.stderr") })
	cmd.Stderr = stderr
	cmd.Stdout = newLineSink(func(line string) { slog.Debug(line, "target", "rclone.stdout") })
	child, err := startCommand(cmd)
	if err != nil {
		if isNotFound(err) {
			return nil, core.BinaryNotFound(settings.Bin)
		}
		return nil, core.IO(err)
	}
	if err := waitUntilReady(ctx, client, rcURL, &auth, child.exited); err != nil {
		child.kill()
		// 启动失败的真实原因（端口被占、坏 flag、权限）在 rclone 的 stderr
		// 里；只返回通用错误会让用户无从下手。
		if detail := strings.TrimSpace(stderr.Drain()); detail != "" {
			slog.Error("rclone rcd failed to start", "detail", detail)
			// 保留原来的错误类型（就绪超时仍是503类），只把原因补进消息。
			var coreErr *core.Error
			if errors.As(err, &coreErr) {
				err = &core.Error{
					Kind:    coreErr.Kind,
					Message: coreErr.Message + ": " + detail,
					Err:     coreErr.Err,
					Details: coreErr.Details,
				}
			}
		}
		return nil, err
	}
	return &spawnedDaemon{child: child, rcURL: rcURL, auth: auth}, nil
}

func pickLocalPort() (string, error) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return "", core.IO(err)
	}
	defer ln.Close()
	_, port, err := net.SplitHostPort(ln.Addr().String())
	if err != nil {
		return "", core.IO(err)
	}
	return port, nil
}

// waitUntilReady polls the RC endpoint until it answers. When exited is
// non-nil it is checked on every attempt so a daemon that dies on startup
// (bad flags, port clash) fails fast instead of waiting out the full timeout.
func waitUntilReady(ctx context.Context, client *Client, rcURL string, auth *Auth, exited func() bool) error {
	for i := 0; i < 50; i++ {
		// 单次探测自带短超时：端点“接受 TCP 但从不响应”（端口被黑洞
		// 服务抢占、附着模式填了挂死的 RC URL）时也能按轮推进，而不是
		// 让每次 Version 吃满调用方的长超时，把就绪轮询放大到分钟级。
		attempt, cancel := context.WithTimeout(ctx, 2*time.Second)
		_, err := client.Version(attempt, rcURL, auth)
		cancel()
		if err == nil {
			return nil
		}
		if exited != nil && exited() {
			return core.Transport("rclone rcd exited before it became ready")
		}
		select {
		case <-ctx.Done():
			return core.ReadyTimeout()
		case <-time.After(100 * time.Millisecond):
		}
	}
	return core.ReadyTimeout()
}

// randomToken returns n characters drawn from an alphanumeric alphabet using
// crypto/rand. It never falls back to a predictable value: a failed entropy
// read is returned as an error so the RC credentials are never weak.
func randomToken(n int) (string, error) {
	const alphabet = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"
	buf := make([]byte, n)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	for i := range buf {
		buf[i] = alphabet[int(buf[i])%len(alphabet)]
	}
	return string(buf), nil
}

func isNotFound(err error) bool {
	if err == nil {
		return false
	}
	if os.IsNotExist(err) {
		return true
	}
	return strings.Contains(strings.ToLower(err.Error()), "not found") ||
		strings.Contains(err.Error(), "executable file not found")
}
