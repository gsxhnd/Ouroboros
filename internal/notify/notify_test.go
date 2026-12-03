package notify

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestSendPostsJSONPayload(t *testing.T) {
	received := make(chan Event, 1)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			t.Errorf("method = %s", r.Method)
		}
		if ct := r.Header.Get("Content-Type"); ct != "application/json" {
			t.Errorf("content-type = %s", ct)
		}
		var event Event
		if err := json.NewDecoder(r.Body).Decode(&event); err != nil {
			t.Errorf("decode: %v", err)
		}
		received <- event
		w.WriteHeader(http.StatusOK)
	}))
	defer server.Close()

	sender := NewSender()
	cfg := Config{Enabled: true, URL: server.URL}
	event := Event{
		Event:     "job.finished",
		Status:    "failed",
		TaskID:    "task-1",
		TaskName:  "backup",
		Operation: "sync",
		Error:     "boom",
	}
	if err := sender.Send(context.Background(), cfg, event); err != nil {
		t.Fatal(err)
	}
	got := <-received
	if got.Event != "job.finished" || got.Status != "failed" || got.TaskName != "backup" || got.Error != "boom" {
		t.Fatalf("event = %+v", got)
	}
}

func TestSendSurfacesNon2xx(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusInternalServerError)
	}))
	defer server.Close()
	sender := NewSender()
	err := sender.Send(context.Background(), Config{Enabled: true, URL: server.URL}, Event{Event: "test"})
	if err == nil {
		t.Fatal("expected an error for 500 response")
	}
}

func TestSendSkipsUnreadyConfig(t *testing.T) {
	sender := NewSender()
	// 未就绪的配置直接静默返回，不发送任何东西。
	if err := sender.Send(context.Background(), Config{}, Event{Event: "test"}); err != nil {
		t.Fatal(err)
	}
	if err := sender.Send(context.Background(), Config{Enabled: true}, Event{Event: "test"}); err != nil {
		t.Fatal(err)
	}
}

func TestReady(t *testing.T) {
	if (Config{Enabled: true, URL: ""}).Ready() {
		t.Fatal("url is required")
	}
	if (Config{Enabled: false, URL: "http://example.com"}).Ready() {
		t.Fatal("disabled config is not ready")
	}
	if !(Config{Enabled: true, URL: "http://example.com"}).Ready() {
		t.Fatal("ready config reported not ready")
	}
}
