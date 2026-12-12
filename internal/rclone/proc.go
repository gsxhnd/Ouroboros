package rclone

import (
	"os"
	"os/exec"
	"time"

	"github.com/gsxhnd/ourboros/internal/core"
)

type childProc struct {
	cmd  *exec.Cmd
	done chan struct{}
}

func startCommand(cmd *exec.Cmd) (*childProc, error) {
	if err := cmd.Start(); err != nil {
		return nil, err
	}
	proc := &childProc{cmd: cmd, done: make(chan struct{})}
	go func() {
		defer close(proc.done)
		defer core.Recover("rclone.wait")
		_ = cmd.Wait()
	}()
	return proc, nil
}

func (p *childProc) exited() bool {
	if p == nil {
		return true
	}
	select {
	case <-p.done:
		return true
	default:
		return false
	}
}

func (p *childProc) kill() {
	if p == nil || p.cmd.Process == nil {
		return
	}
	_ = p.cmd.Process.Kill()
	select {
	case <-p.done:
	case <-time.After(3 * time.Second):
	}
}

// stop asks the process to exit with SIGINT so rclone can clean up (rclone
// mount unmounts its volume on interrupt), and force-kills it if it is still
// alive after timeout. On platforms without signal support (Windows) the
// interrupt fails immediately and the process is killed right away.
func (p *childProc) stop(timeout time.Duration) {
	if p == nil || p.cmd.Process == nil {
		return
	}
	if err := p.cmd.Process.Signal(os.Interrupt); err != nil {
		p.kill()
		return
	}
	select {
	case <-p.done:
		return
	case <-time.After(timeout):
	}
	p.kill()
}

func (p *childProc) exitCode() *int {
	if p == nil {
		return nil
	}
	// ProcessState 由 Wait 写入：done 没关闭时读它与 Wait 竞争（Stop 超时
	// 路径会走到这里），此时返回 nil 表示“还没有退出码”。
	select {
	case <-p.done:
	default:
		return nil
	}
	if p.cmd.ProcessState == nil {
		return nil
	}
	code := p.cmd.ProcessState.ExitCode()
	return &code
}
