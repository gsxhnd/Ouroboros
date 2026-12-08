package httpapi

import (
	"net/http"
	"strings"
	"testing"
)

func TestSettingsRedactsRCURLCredentials(t *testing.T) {
	state, _ := testState(t)
	handler := newTestHandler(state)
	status, body := send(handler, http.MethodPatch, "/api/settings",
		`{"rclone_rc_url":"http://rcuser:rcsecret@127.0.0.1:5999"}`)
	if status != http.StatusOK {
		t.Fatal(status, body)
	}
	if body["rclone_rc_url"] != "http://127.0.0.1:5999" {
		t.Fatalf("response leaked credentials: %v", body["rclone_rc_url"])
	}
	status, body = send(handler, http.MethodGet, "/api/settings", "")
	if status != http.StatusOK || body["rclone_rc_url"] != "http://127.0.0.1:5999" {
		t.Fatal(status, body)
	}

	// A form save posts the redacted endpoint back; stored credentials survive.
	status, body = send(handler, http.MethodPatch, "/api/settings",
		`{"rclone_rc_url":"http://127.0.0.1:5999"}`)
	if status != http.StatusOK || body["rclone_rc_url"] != "http://127.0.0.1:5999" {
		t.Fatal(status, body)
	}
	raw := state.Settings.Get().RcloneRCURL
	if raw == nil || !strings.Contains(*raw, "rcuser:rcsecret@") {
		t.Fatalf("stored credentials were dropped: %v", raw)
	}

	status, body = send(handler, http.MethodPatch, "/api/settings", `{"rclone_rc_url":null}`)
	if status != http.StatusOK || body["rclone_rc_url"] != nil {
		t.Fatal(status, body)
	}
	if state.Settings.Get().RcloneRCURL != nil {
		t.Fatalf("clearing should remove the URL: %v", state.Settings.Get().RcloneRCURL)
	}
}

func TestSettingsSchema(t *testing.T) {
	state, _ := testState(t)
	handler := newTestHandler(state)
	status, body := send(handler, http.MethodGet, "/api/settings", "")
	if status != http.StatusOK || body["schema_version"].(float64) != 1 || body["auto_start"] != false {
		t.Fatal(status, body)
	}
	if body["rclone_rc_url"] != nil {
		t.Fatal(body["rclone_rc_url"])
	}
	status, body = send(handler, http.MethodPatch, "/api/settings", `{"rclone_rc_url":"http://127.0.0.1:5572"}`)
	if status != http.StatusOK || body["rclone_rc_url"] != "http://127.0.0.1:5572" {
		t.Fatal(status, body)
	}
	status, body = send(handler, http.MethodGet, "/api/settings", "")
	if status != http.StatusOK || body["rclone_rc_url"] != "http://127.0.0.1:5572" {
		t.Fatal(status, body)
	}
}
