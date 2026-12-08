package rclone

import (
	"context"
	"io"
	"log/slog"
	"sync"
	"time"

	"github.com/gsxhnd/ourboros/internal/core"
)

// gracefulStopTimeout bounds how long a managed rclone rcd gets to exit after
// core/quit or SIGINT before it is force-killed.
const gracefulStopTimeout = 3 * time.Second

type session struct {
	mode   Mode
	rcURL  string
	auth   *Auth
	info   VersionInfo
	binary string
	config string
	// settingsRCURL is the raw configured URL at start time. Comparing it with
	// current settings lets Status report that a restart is needed.
	settingsRCURL string
	child         *childProc
}

type Supervisor struct {
	client *Client
	mu     sync.Mutex
	inner  struct {
		settings Settings
		session  *session
	}
}

func NewSupervisor(settings Settings) *Supervisor {
	if settings.Bin == "" {
		settings.Bin = "rclone"
	}
	s := &Supervisor{client: NewClient()}
	s.inner.settings = settings
	return s
}

func (s *Supervisor) Client() *Client { return s.client }

func (s *Supervisor) Settings() Settings {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.inner.settings
}

// SpawnedLogFile 返回托管 rclone 的结构化日志路径；连接外部 RC 时返回空。
// 预演依赖这个文件获取 rclone 最近 100 条之外的全部变更。
func (s *Supervisor) SpawnedLogFile() string {
	s.reap()
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.inner.session == nil || s.inner.session.mode != ModeSpawned {
		return ""
	}
	return s.inner.settings.LogFile
}

func (s *Supervisor) UpdateSettings(mutate func(*Settings)) {
	s.mu.Lock()
	defer s.mu.Unlock()
	mutate(&s.inner.settings)
}

func (s *Supervisor) EnsureRunning(ctx context.Context) (Status, error) {
	s.reap()
	if s.Status().Running {
		return s.Ping(ctx)
	}
	return s.Start(ctx)
}

func (s *Supervisor) Start(ctx context.Context) (Status, error) {
	s.reap()
	s.mu.Lock()
	if s.inner.session != nil {
		s.mu.Unlock()
		return Status{}, core.AlreadyRunning()
	}
	settings := s.inner.settings
	s.mu.Unlock()

	var (
		mode   Mode
		rcURL  string
		auth   *Auth
		child  *childProc
		binary = settings.Bin
	)
	if settings.RCURL != "" {
		url, urlAuth, err := ParseAttachURL(settings.RCURL)
		if err != nil {
			return Status{}, err
		}
		auth = urlAuth
		if auth == nil && settings.RCUser != "" && settings.RCPass != "" {
			auth = &Auth{User: settings.RCUser, Pass: settings.RCPass}
		}
		if err := waitUntilReady(ctx, s.client, url, auth, nil); err != nil {
			return Status{}, err
		}
		mode = ModeAttached
		rcURL = url
	} else {
		spawned, err := spawnDaemon(ctx, settings, s.client)
		if err != nil {
			return Status{}, err
		}
		mode = ModeSpawned
		rcURL = spawned.rcURL
		auth = &spawned.auth
		child = spawned.child
	}

	info, err := s.client.Version(ctx, rcURL, auth)
	if err != nil {
		if child != nil {
			child.kill()
		}
		return Status{}, err
	}

	s.mu.Lock()
	if s.inner.session != nil {
		s.mu.Unlock()
		if child != nil {
			child.kill()
		}
		return Status{}, core.AlreadyRunning()
	}
	s.inner.session = &session{
		mode:          mode,
		rcURL:         rcURL,
		auth:          auth,
		info:          info,
		binary:        binary,
		config:        settings.Config,
		settingsRCURL: settings.RCURL,
		child:         child,
	}
	s.mu.Unlock()
	slog.Info("rclone rc is ready", "version", info.Version, "mode", mode)
	return s.Status(), nil
}

func (s *Supervisor) Stop(ctx context.Context) (Status, error) {
	s.mu.Lock()
	session := s.inner.session
	s.inner.session = nil
	s.mu.Unlock()
	if session == nil {
		return Status{}, core.NotRunning()
	}
	if session.mode == ModeSpawned {
		if session.auth != nil {
			_, _ = s.client.Call(ctx, session.rcURL, session.auth, "core/quit", map[string]any{})
		}
		session.child.stop(gracefulStopTimeout)
	}
	return s.Status(), nil
}

func (s *Supervisor) Ping(ctx context.Context) (Status, error) {
	s.reap()
	rcURL, auth, err := s.endpoint()
	if err != nil {
		return Status{}, err
	}
	info, err := s.client.Version(ctx, rcURL, auth)
	if err != nil {
		return Status{}, err
	}
	s.mu.Lock()
	if s.inner.session != nil {
		s.inner.session.info = info
	}
	s.mu.Unlock()
	return s.Status(), nil
}

func (s *Supervisor) CallAllowed(ctx context.Context, command string, body any) (Response, error) {
	if err := ValidateProxyCommand(command); err != nil {
		return Response{}, err
	}
	return s.CallInternal(ctx, command, body)
}

func (s *Supervisor) CallInternal(ctx context.Context, command string, body any) (Response, error) {
	s.reap()
	rcURL, auth, err := s.endpoint()
	if err != nil {
		return Response{}, err
	}
	return s.client.Call(ctx, rcURL, auth, command, body)
}

// CallUpload 把 multipart 文件流转发给 RC 的上传端点（operations/uploadfile）。
// fs/remote 等 RC 参数通过 URL query 传递：rclone 把请求体的每个 multipart
// part 都当作待上传文件，form 字段不会进入它的参数解析。
func (s *Supervisor) CallUpload(ctx context.Context, command string, params map[string]string, fileName string, content io.Reader) (Response, error) {
	s.reap()
	rcURL, auth, err := s.endpoint()
	if err != nil {
		return Response{}, err
	}
	return s.client.CallUpload(ctx, rcURL, auth, command, params, fileName, content)
}

func (s *Supervisor) Status() Status {
	s.reap()
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.statusLocked()
}

func (s *Supervisor) SelectedBin() string {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.inner.session != nil {
		return s.inner.session.binary
	}
	return s.inner.settings.Bin
}

func (s *Supervisor) statusLocked() Status {
	status := Status{Running: false, Binary: s.inner.settings.Bin}
	if endpoint := PublicEndpoint(s.inner.settings.RCURL); endpoint != "" {
		status.Endpoint = &endpoint
	}
	if s.inner.settings.Config != "" {
		config := s.inner.settings.Config
		status.Config = &config
	}
	if s.inner.session == nil {
		return status
	}
	status.Running = true
	status.Binary = s.inner.session.binary
	status.Config = nil
	if s.inner.session.config != "" {
		config := s.inner.session.config
		status.Config = &config
	}
	mode := s.inner.session.mode
	status.Mode = &mode
	applyVersion(&status, s.inner.session.info)
	if endpoint := PublicEndpoint(s.inner.session.rcURL); endpoint != "" {
		status.Endpoint = &endpoint
	}
	status.RestartRequired = restartRequired(s.inner.session, s.inner.settings)
	return status
}

// restartRequired reports settings that no longer match the live session.
// Saving a new binary or RC URL only updates settings; the running process
// keeps using its original values until Stop/Start.
func restartRequired(session *session, settings Settings) bool {
	if session == nil {
		return false
	}
	if session.binary != settings.Bin {
		return true
	}
	if session.settingsRCURL != settings.RCURL {
		return true
	}
	return session.config != settings.Config
}

func applyVersion(status *Status, info VersionInfo) {
	status.Version = strPtr(info.Version)
	status.OS = strPtr(info.OS)
	status.Arch = strPtr(info.Arch)
	status.OSVersion = strPtr(info.OSVersion)
	status.GoVersion = strPtr(info.GoVersion)
	status.Linking = strPtr(info.Linking)
	if info.IsBeta {
		beta := true
		status.Beta = &beta
	}
}

func strPtr(value string) *string {
	if value == "" {
		return nil
	}
	return &value
}

func (s *Supervisor) endpoint() (string, *Auth, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.inner.session == nil {
		return "", nil, core.NotRunning()
	}
	return s.inner.session.rcURL, s.inner.session.auth, nil
}

func (s *Supervisor) reap() {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.inner.session == nil || s.inner.session.child == nil {
		return
	}
	if s.inner.session.child.exited() {
		slog.Warn("rclone process exited unexpectedly")
		s.inner.session = nil
	}
}

type Mode string

const (
	ModeSpawned  Mode = "spawned"
	ModeAttached Mode = "attached"
)

type Status struct {
	Running   bool    `json:"running"`
	Mode      *Mode   `json:"mode"`
	Version   *string `json:"version"`
	Binary    string  `json:"binary"`
	Endpoint  *string `json:"endpoint,omitempty"`
	Config    *string `json:"config,omitempty"`
	OS        *string `json:"os,omitempty"`
	Arch      *string `json:"arch,omitempty"`
	OSVersion *string `json:"os_version,omitempty"`
	GoVersion *string `json:"go_version,omitempty"`
	Linking   *string `json:"linking,omitempty"`
	Beta      *bool   `json:"beta,omitempty"`
	// RestartRequired means settings changed but the live session still runs
	// with the previous binary/RC endpoint/config.
	RestartRequired bool `json:"restart_required,omitempty"`
}

type Settings struct {
	Bin    string
	RCURL  string
	RCUser string
	RCPass string
	Config string
	// LogFile 是托管 rclone rcd 的 JSON 日志文件路径。预演变更清单依赖它
	// 读取完整的 skipped 记录（rclone 的 core/transferred 只保留最近 100 条）；
	// 连接到外部 RC 时为空，清单退回 core/transferred 并标记可能不完整。
	LogFile string
}

func DefaultSettings() Settings {
	return Settings{Bin: "rclone"}
}
