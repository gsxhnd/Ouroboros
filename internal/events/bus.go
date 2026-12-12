package events

import (
	"log/slog"
	"sync"
)

// Names of the events published on the Bus. The web UI subscribes to the
// matching SSE streams, so renaming one is an API change.
const (
	NameJob      = "job"
	NameMount    = "mount"
	NameDownload = "download"
)

type Event struct {
	Name    string
	Payload any
}

type Bus struct {
	mu   sync.Mutex
	next uint64
	subs map[uint64]chan Event
}

func New() *Bus {
	return &Bus{subs: map[uint64]chan Event{}}
}

func (b *Bus) Publish(name string, payload any) {
	ev := Event{Name: name, Payload: payload}
	b.mu.Lock()
	defer b.mu.Unlock()
	for _, ch := range b.subs {
		select {
		case ch <- ev:
		default:
			// 订阅者跟不上（慢 SSE 客户端）：丢弃这一条保持发布不阻塞。
			// 缓冲已放大到 1024，且 SSE 侧有写超时会断开僵死客户端，
			// 这里只留一条调试线索。
			slog.Debug("event dropped for slow subscriber", "event", name)
		}
	}
}

func (b *Bus) Subscribe() (<-chan Event, func()) {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.next++
	id := b.next
	ch := make(chan Event, 1024)
	b.subs[id] = ch
	return ch, func() {
		b.mu.Lock()
		defer b.mu.Unlock()
		if existing, ok := b.subs[id]; ok {
			delete(b.subs, id)
			close(existing)
		}
	}
}
