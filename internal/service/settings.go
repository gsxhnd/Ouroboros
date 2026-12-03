package service

import (
	"context"

	"github.com/gsxhnd/ourboros/internal/core"
	"github.com/gsxhnd/ourboros/internal/notify"
	"github.com/gsxhnd/ourboros/internal/settings"
)

type Settings struct{ serviceBase }

func (s *Settings) Get() settings.Document {
	return s.state.Settings.Get()
}

func (s *Settings) Patch(patch settings.Patch) (settings.Document, error) {
	if err := s.state.CheckSettingsPatch(patch); err != nil {
		return settings.Document{}, err
	}
	doc, err := s.state.Settings.Patch(patch)
	if err != nil {
		return settings.Document{}, err
	}
	s.state.ApplySettings(doc)
	return doc, nil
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
