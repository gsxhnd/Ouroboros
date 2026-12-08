package rclone

import "testing"

func TestStatusReportsRestartRequired(t *testing.T) {
	s := NewSupervisor(DefaultSettings())
	s.inner.session = &session{
		mode:          ModeSpawned,
		binary:        "rclone",
		config:        "",
		settingsRCURL: "",
	}

	if s.Status().RestartRequired {
		t.Fatal("unchanged settings must not require a restart")
	}

	s.UpdateSettings(func(settings *Settings) { settings.Bin = "/opt/new-rclone" })
	if !s.Status().RestartRequired {
		t.Fatal("changing the binary must require a restart")
	}

	s.UpdateSettings(func(settings *Settings) {
		settings.Bin = "rclone"
		settings.RCURL = "http://127.0.0.1:5572"
	})
	if !s.Status().RestartRequired {
		t.Fatal("changing the RC URL must require a restart")
	}

	s.UpdateSettings(func(settings *Settings) { settings.RCURL = "" })
	if s.Status().RestartRequired {
		t.Fatal("restored settings must not require a restart")
	}
}
