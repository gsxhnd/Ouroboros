package httpapi

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	"github.com/gsxhnd/ourboros/internal/app"
)

func authState(t *testing.T, token string) *app.State {
	t.Helper()
	state, _ := testState(t)
	state.AuthToken = token
	return state
}

func TestAuthDisabledOnLoopback(t *testing.T) {
	handler := newTestHandler(authState(t, ""))
	status, _ := send(handler, http.MethodGet, "/api/system/info", "")
	if status != http.StatusOK {
		t.Fatal(status)
	}
}

func TestAuthDisabledStillRejectsForeignOrigin(t *testing.T) {
	handler := newTestHandler(authState(t, ""))
	req := httptest.NewRequest(http.MethodPost, "/api/rclone/scan", nil)
	req.Host = "127.0.0.1:8080"
	req.Header.Set("Origin", "https://evil.example")
	res := httptest.NewRecorder()
	handler.ServeHTTP(res, req)
	if res.Code != http.StatusForbidden {
		t.Fatalf("cross-origin POST on an unauthenticated instance = %d, want 403", res.Code)
	}
}

// 无 token 模式下非回环 Host 会被拒绝：DNS rebinding 的页面用攻击者域名
// （Host 与 Origin 都是 evil.com，“同源”判断会放过它），只有 Host 校验能
// 挡住它读取 /api/files/download 之类的数据接口。
func TestAuthDisabledRejectsNonLoopbackHost(t *testing.T) {
	handler := newTestHandler(authState(t, ""))
	for _, host := range []string{"evil.example:8080", "192.168.1.10:8080"} {
		req := httptest.NewRequest(http.MethodGet, "/api/system/info", nil)
		req.Host = host
		res := httptest.NewRecorder()
		handler.ServeHTTP(res, req)
		if res.Code != http.StatusForbidden {
			t.Fatalf("Host %q on a tokenless instance = %d, want 403", host, res.Code)
		}
	}
	for _, host := range []string{"127.0.0.1:8080", "localhost:8080", "[::1]:8080"} {
		req := httptest.NewRequest(http.MethodGet, "/api/system/info", nil)
		req.Host = host
		res := httptest.NewRecorder()
		handler.ServeHTTP(res, req)
		if res.Code != http.StatusOK {
			t.Fatalf("Host %q on a tokenless instance = %d, want 200", host, res.Code)
		}
	}
}

func TestAuthRejectsMissingToken(t *testing.T) {
	handler := newTestHandler(authState(t, "secret"))
	status, body := send(handler, http.MethodGet, "/api/system/info", "")
	if status != http.StatusUnauthorized {
		t.Fatal(status, body)
	}
	if body["error"].(map[string]any)["code"] != "unauthorized" {
		t.Fatal(body)
	}
}

func TestAuthAcceptsBearerHeader(t *testing.T) {
	handler := newTestHandler(authState(t, "secret"))
	req := httptest.NewRequest(http.MethodGet, "/api/system/info", nil)
	req.Host = "127.0.0.1:8080"
	req.Header.Set("Authorization", "Bearer secret")
	res := httptest.NewRecorder()
	handler.ServeHTTP(res, req)
	if res.Code != http.StatusOK {
		t.Fatal(res.Code, res.Body.String())
	}
}

func TestAuthRejectsWrongToken(t *testing.T) {
	handler := newTestHandler(authState(t, "secret"))
	req := httptest.NewRequest(http.MethodGet, "/api/system/info", nil)
	req.Host = "127.0.0.1:8080"
	req.Header.Set("Authorization", "Bearer nope")
	res := httptest.NewRecorder()
	handler.ServeHTTP(res, req)
	if res.Code != http.StatusUnauthorized {
		t.Fatal(res.Code)
	}
}

func TestAuthAcceptsQueryTokenForEventSource(t *testing.T) {
	handler := newTestHandler(authState(t, "secret"))
	// EventSource 无法设置请求头，SSE 通过 access_token 查询参数携带 token；
	// 任意一个普通的 GET API 都能验证这条路径。
	req := httptest.NewRequest(http.MethodGet, "/api/system/info?access_token=secret", nil)
	req.Host = "127.0.0.1:8080"
	res := httptest.NewRecorder()
	handler.ServeHTTP(res, req)
	if res.Code != http.StatusOK {
		t.Fatal(res.Code, res.Body.String())
	}
}

func TestHealthStaysOpenWithAuth(t *testing.T) {
	handler := newTestHandler(authState(t, "secret"))
	status, _ := send(handler, http.MethodGet, "/health", "")
	if status != http.StatusOK {
		t.Fatal(status)
	}
}

func TestAuthRejectsForeignOrigin(t *testing.T) {
	handler := newTestHandler(authState(t, "secret"))
	req := httptest.NewRequest(http.MethodGet, "/api/system/info?access_token=secret", nil)
	req.Host = "127.0.0.1:8080"
	req.Header.Set("Origin", "https://evil.example")
	res := httptest.NewRecorder()
	handler.ServeHTTP(res, req)
	if res.Code != http.StatusForbidden {
		t.Fatal(res.Code, res.Body.String())
	}
}

func TestAuthAllowsSameHostOrigin(t *testing.T) {
	handler := newTestHandler(authState(t, "secret"))
	req := httptest.NewRequest(http.MethodGet, "/api/system/info", nil)
	req.Host = "127.0.0.1:8080"
	req.Header.Set("Origin", "http://127.0.0.1:8080")
	req.Header.Set("Authorization", "Bearer secret")
	res := httptest.NewRecorder()
	handler.ServeHTTP(res, req)
	if res.Code != http.StatusOK {
		t.Fatal(res.Code, res.Body.String())
	}
}

func TestAuthAllowsConfiguredOrigin(t *testing.T) {
	state := authState(t, "secret")
	state.Origins = []string{"http://127.0.0.1:1420"}
	handler := newTestHandler(state)
	req := httptest.NewRequest(http.MethodGet, "/api/system/info", nil)
	req.Host = "127.0.0.1:8080"
	req.Header.Set("Origin", "http://127.0.0.1:1420")
	req.Header.Set("Authorization", "Bearer secret")
	res := httptest.NewRecorder()
	handler.ServeHTTP(res, req)
	if res.Code != http.StatusOK {
		t.Fatal(res.Code, res.Body.String())
	}
}

func TestServesUIWithoutToken(t *testing.T) {
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "index.html"), []byte("<html></html>"), 0o644); err != nil {
		t.Fatal(err)
	}
	handler := newTestHandler(authState(t, "secret"), dir)
	req := httptest.NewRequest(http.MethodGet, "/", nil)
	req.Host = "127.0.0.1:8080"
	res := httptest.NewRecorder()
	handler.ServeHTTP(res, req)
	if res.Code != http.StatusOK {
		t.Fatal(res.Code)
	}
}

func TestServesUIOnApiPlaygroundRoute(t *testing.T) {
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "index.html"), []byte("<html></html>"), 0o644); err != nil {
		t.Fatal(err)
	}
	handler := newTestHandler(authState(t, "secret"), dir)
	// 精确的 /api 是前端「接口演示」页的路由：直接打开要拿到页面，不需要 token。
	req := httptest.NewRequest(http.MethodGet, "/api", nil)
	req.Host = "127.0.0.1:8080"
	res := httptest.NewRecorder()
	handler.ServeHTTP(res, req)
	if res.Code != http.StatusOK || res.Body.String() != "<html></html>" {
		t.Fatal(res.Code, res.Body.String())
	}
	// 带子路径的仍然是接口：没有 token 时照旧被拦截。
	if status, _ := send(handler, http.MethodGet, "/api/unknown", ""); status != http.StatusUnauthorized {
		t.Fatal(status)
	}
}
