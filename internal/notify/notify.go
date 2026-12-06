// Package notify sends job-outcome notifications to a user-configured
// webhook. It is deliberately tiny: one POST with a JSON payload, no
// retries, and no knowledge of who configured it.
package notify

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"strconv"
	"time"

	"github.com/gsxhnd/ourboros/internal/version"
)

// Config 是设置文档里的通知配置。零值表示关闭。
type Config struct {
	Enabled   bool   `json:"enabled"`
	URL       string `json:"url,omitempty"`
	OnSuccess bool   `json:"on_success,omitempty"`
}

// Ready reports whether the config would actually deliver anything.
func (c Config) Ready() bool { return c.Enabled && c.URL != "" }

// Event 是一次任务收尾的负载。时间统一 RFC3339 字符串，便于直接阅读。
type Event struct {
	// Event 固定为 "job.finished"，或测试发送时的 "test"。
	Event       string `json:"event"`
	Status      string `json:"status,omitempty"`
	TaskID      string `json:"task_id,omitempty"`
	TaskName    string `json:"task_name,omitempty"`
	Operation   string `json:"operation,omitempty"`
	Source      string `json:"source,omitempty"`
	Target      string `json:"target,omitempty"`
	Trigger     string `json:"trigger,omitempty"`
	DryRun      bool   `json:"dry_run,omitempty"`
	Error       string `json:"error,omitempty"`
	StartedAt   string `json:"started_at,omitempty"`
	FinishedAt  string `json:"finished_at,omitempty"`
	Transferred uint64 `json:"transferred_bytes,omitempty"`
	Transfers   uint64 `json:"transfers,omitempty"`
	Checks      uint64 `json:"checks,omitempty"`
	Errors      uint64 `json:"errors,omitempty"`
}

// Sender 通过 HTTP POST 投递通知。零值可用（Send 返回错误但不崩溃）。
type Sender struct {
	client *http.Client
}

// NewSender 构建一个带超时的发送器。通知失败只记日志，绝不影响任务收尾。
func NewSender() *Sender {
	return &Sender{client: &http.Client{Timeout: 15 * time.Second}}
}

// Send 把事件 POST 到配置的 URL。调用方负责决定这个事件是否值得发送；
// Send 本身不读设置、不重试。
func (s *Sender) Send(ctx context.Context, cfg Config, event Event) error {
	if s == nil || s.client == nil || !cfg.Ready() {
		return nil
	}
	payload, err := json.Marshal(event)
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, cfg.URL, bytes.NewReader(payload))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("User-Agent", "ourboros/"+version.Display())
	response, err := s.client.Do(req)
	if err != nil {
		return err
	}
	defer response.Body.Close()
	// 读完响应体以便连接复用；通知响应通常很小，超限时放弃。
	_, _ = io.Copy(io.Discard, io.LimitReader(response.Body, 64<<10))
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		return &WebhookStatusError{Status: response.StatusCode}
	}
	return nil
}

// SendAsync 在后台 goroutine 里投递通知并记录失败日志。日志不打印 URL：
// 常见通知服务把令牌放在 URL 路径或查询参数里。
func (s *Sender) SendAsync(cfg Config, event Event) {
	if !cfg.Ready() {
		return
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		if err := s.Send(ctx, cfg, event); err != nil {
			slog.Warn("notification delivery failed", "event", event.Event, "status", event.Status, "err", err)
		}
	}()
}

// WebhookStatusError 表示通知端点返回了非 2xx 状态码。
type WebhookStatusError struct {
	Status int
}

func (e *WebhookStatusError) Error() string {
	return "webhook returned status " + strconv.Itoa(e.Status)
}
