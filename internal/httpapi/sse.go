package httpapi

import (
	"encoding/json"
	"fmt"
	"net/http"
	"time"

	"github.com/gsxhnd/ourboros/internal/events"
)

func streamEvents(w http.ResponseWriter, r *http.Request, bus *events.Bus, want func(events.Event) bool) {
	flusher, ok := w.(http.Flusher)
	if !ok {
		http.Error(w, "streaming is not supported", http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Connection", "keep-alive")
	rc := http.NewResponseController(w)
	eventsCh, cancel := bus.Subscribe()
	defer cancel()
	keepalive := time.NewTicker(15 * time.Second)
	defer keepalive.Stop()
	// 每次写之前设置写超时：客户端“活着但不读”时 TCP 缓冲区写满会让写入
	// 永久阻塞，连 r.Context().Done() 的取消都观察不到（没有 WriteTimeout
	// 的话没有任何机制能解开它）。写失败即客户端已死，退出循环释放订阅。
	write := func(data []byte) error {
		_ = rc.SetWriteDeadline(time.Now().Add(15 * time.Second))
		if _, err := w.Write(data); err != nil {
			return err
		}
		flusher.Flush()
		return nil
	}
	for {
		select {
		case <-r.Context().Done():
			return
		case <-keepalive.C:
			// 注释行保活（老客户端兼容）+ ping 事件：浏览器不会把注释暴露给
			// 页面，前端的连接看门狗只能靠 ping 识别“还活着但静默”的连接。
			if err := write([]byte(": keepalive\n\nevent: ping\ndata: {}\n\n")); err != nil {
				return
			}
		case ev, ok := <-eventsCh:
			if !ok {
				return
			}
			if !want(ev) {
				continue
			}
			payload, err := json.Marshal(map[string]any{"type": ev.Name, "data": ev.Payload})
			if err != nil {
				continue
			}
			if err := write(fmt.Appendf(nil, "event: %s\ndata: %s\n\n", ev.Name, payload)); err != nil {
				return
			}
		}
	}
}
