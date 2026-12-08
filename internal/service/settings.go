package service

import (
	"context"
	"net/url"
	"strings"

	"github.com/gsxhnd/ourboros/internal/core"
	"github.com/gsxhnd/ourboros/internal/notify"
	"github.com/gsxhnd/ourboros/internal/rclone"
	"github.com/gsxhnd/ourboros/internal/settings"
)

type Settings struct{ serviceBase }

func (s *Settings) Get() settings.Document {
	return publicSettings(s.state.Settings.Get())
}

func (s *Settings) Patch(patch settings.Patch) (settings.Document, error) {
	if err := s.state.CheckSettingsPatch(patch); err != nil {
		return settings.Document{}, err
	}
	// The browser never sees userinfo in rclone_rc_url. Preserve the stored
	// credentials when a form save posts back the same redacted endpoint.
	patch = preserveRCURLCredentials(patch, s.state.Settings.Get().RcloneRCURL)
	doc, err := s.state.Settings.Patch(patch)
	if err != nil {
		return settings.Document{}, err
	}
	s.state.ApplySettings(doc)
	return publicSettings(doc), nil
}

// publicSettings removes userinfo from the RC URL before it leaves the server.
// The supervisor still gets the raw document, and rclone status already strips
// userinfo independently.
func publicSettings(doc settings.Document) settings.Document {
	if doc.RcloneRCURL == nil || *doc.RcloneRCURL == "" {
		return doc
	}
	if endpoint := rclone.PublicEndpoint(*doc.RcloneRCURL); endpoint != "" {
		doc.RcloneRCURL = &endpoint
	} else {
		doc.RcloneRCURL = nil
	}
	return doc
}

// preserveRCURLCredentials keeps the stored basic-auth userinfo when the
// incoming URL is the same public endpoint without credentials. A changed
// host or an explicitly supplied userinfo is treated as a new value.
func preserveRCURLCredentials(patch settings.Patch, current *string) settings.Patch {
	if !patch.RcloneRCURL.Set || patch.RcloneRCURL.Value == nil || current == nil || *current == "" {
		return patch
	}
	incoming := strings.TrimSpace(*patch.RcloneRCURL.Value)
	if incoming == "" {
		return patch
	}
	incomingURL, err := url.Parse(incoming)
	if err != nil || incomingURL.User != nil {
		return patch
	}
	currentURL, err := url.Parse(strings.TrimSpace(*current))
	if err != nil || currentURL.User == nil {
		return patch
	}
	if rclone.PublicEndpoint(incoming) != rclone.PublicEndpoint(*current) {
		return patch
	}
	merged := *incomingURL
	merged.User = currentURL.User
	value := merged.String()
	patch.RcloneRCURL.Value = &value
	return patch
}

// TestNotification 用当前通知配置发送一条测试事件，让用户在保存后能立即
// 验证 URL 是否可达。配置未就绪时直接报错，而不是静默成功。
func (s *Settings) TestNotification(ctx context.Context) error {
	cfg := s.state.Settings.Get().Notifications
	if !cfg.Ready() {
		return core.InvalidRequest("notifications are not configured")
	}
	notifier := s.state.Notifier
	if notifier == nil {
		notifier = notify.NewSender()
	}
	return notifier.Send(ctx, cfg, notify.Event{
		Event:  "test",
		Status: "test",
		TaskID: "-",
	})
}
