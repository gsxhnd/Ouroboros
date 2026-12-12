package httpapi

import (
	"crypto/subtle"
	"net"
	"net/http"
	"strings"

	"github.com/gsxhnd/ourboros/internal/core"
)

// withAuth protects the typed API when the server is exposed beyond loopback
// (--auth-token set). The token comes from the Authorization: Bearer header,
// with an access_token query fallback for EventSource, which cannot set
// headers. Comparison is constant-time. Origin is checked for every API
// request, including tokenless loopback mode, because simple cross-origin
// POSTs can reach state-changing endpoints that accept an empty body.
func withAuth(token string, origins []string, next http.Handler) http.Handler {
	allowed := map[string]struct{}{}
	for _, origin := range origins {
		allowed[origin] = struct{}{}
	}
	expected := []byte(token)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// Origin is checked even when no token is configured: a malicious page
		// can still reach a loopback-only instance with a simple cross-origin
		// POST, and several state-changing endpoints accept an empty body.
		if !originAllowed(r, allowed) {
			writeAPIError(w, http.StatusForbidden, "forbidden", "cross-origin requests are not allowed", map[string]any{})
			return
		}
		// 无 token（回环模式）时还要求 Host 是回环地址：Origin 与 Host 相等
		// 的“同源”判断在 DNS rebinding 下会被绕过（攻击者域名 TTL=0 指向
		// 127.0.0.1，页面与 Host 都是 evil.com）。浏览器页面无法伪造回环
		// Host，这一层把该类页面挡在 API 之外；配置了 token 的部署不受限。
		if token == "" && !loopbackHost(r.Host) {
			writeAPIError(w, http.StatusForbidden, "forbidden", "tokenless mode only accepts loopback hosts", map[string]any{})
			return
		}
		if token != "" {
			provided := bearerToken(r)
			if provided == "" || subtle.ConstantTimeCompare([]byte(provided), expected) != 1 {
				w.Header().Set("WWW-Authenticate", `Bearer realm="ourboros"`)
				writeError(w, core.Unauthorized())
				return
			}
		}
		next.ServeHTTP(w, r)
	})
}

// originAllowed hardens the query-parameter token path: a browser page on
// another origin could drive SSE with a leaked token, so cross-origin requests
// are rejected unless the origin is explicitly allowed or is the served host.
func originAllowed(r *http.Request, allowed map[string]struct{}) bool {
	origin := r.Header.Get("Origin")
	if origin == "" {
		return true
	}
	if _, ok := allowed[origin]; ok {
		return true
	}
	// Same-host pages (the self-hosted UI) are always trusted.
	for _, scheme := range []string{"http://", "https://"} {
		if origin == scheme+r.Host {
			return true
		}
	}
	return false
}

// loopbackHost 报告 Host 头的主机部分是否为回环地址（127.0.0.1/::1/
// localhost）。Host 一定带端口；解析失败按非回环处理。
func loopbackHost(host string) bool {
	hostname := host
	if parsed, _, err := net.SplitHostPort(host); err == nil {
		hostname = parsed
	}
	hostname = strings.Trim(hostname, "[]")
	if strings.EqualFold(hostname, "localhost") {
		return true
	}
	ip := net.ParseIP(hostname)
	return ip != nil && ip.IsLoopback()
}

func bearerToken(r *http.Request) string {
	header := r.Header.Get("Authorization")
	if token, ok := strings.CutPrefix(header, "Bearer "); ok {
		return strings.TrimSpace(token)
	}
	if header == "" {
		return r.URL.Query().Get("access_token")
	}
	return ""
}

func withCORS(origins []string, next http.Handler) http.Handler {
	allowed := map[string]struct{}{}
	for _, origin := range origins {
		allowed[origin] = struct{}{}
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if origin := r.Header.Get("Origin"); origin != "" {
			if _, ok := allowed[origin]; ok {
				w.Header().Set("Access-Control-Allow-Origin", origin)
				w.Header().Set("Vary", "Origin")
				w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
				w.Header().Set("Access-Control-Allow-Headers", "Content-Type, Accept, Authorization")
			}
		}
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}
