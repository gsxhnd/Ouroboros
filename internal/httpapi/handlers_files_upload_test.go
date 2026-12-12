package httpapi

import (
	"bytes"
	"context"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"testing"

	"github.com/gsxhnd/ourboros/internal/app"
)

// rclone 缺失时，上传也要给出可诊断的错误而不是 panic。
func TestFilesUploadValidationWithoutRclone(t *testing.T) {
	state, local := testState(t)
	handler := newTestHandler(state)

	body := &bytes.Buffer{}
	writer := multipart.NewWriter(body)
	part, _ := writer.CreateFormFile("file", "hello.txt")
	_, _ = part.Write([]byte("hi"))
	_ = writer.Close()
	req := httptest.NewRequest(http.MethodPost, "/api/files/upload?fs="+local, body)
	req.Host = "127.0.0.1:8080"
	req.Header.Set("Content-Type", writer.FormDataContentType())
	res := httptest.NewRecorder()
	handler.ServeHTTP(res, req)
	if res.Code != http.StatusServiceUnavailable {
		t.Fatal(res.Code, res.Body.String())
	}

	// 非 multipart 请求体直接拒绝。
	req = httptest.NewRequest(http.MethodPost, "/api/files/upload?fs="+local, bytes.NewBufferString("{}"))
	req.Host = "127.0.0.1:8080"
	req.Header.Set("Content-Type", "application/json")
	res = httptest.NewRecorder()
	handler.ServeHTTP(res, req)
	if res.Code != http.StatusBadRequest {
		t.Fatal(res.Code, res.Body.String())
	}
}

func TestFilesUpload(t *testing.T) {
	if _, err := exec.LookPath("rclone"); err != nil {
		t.Skip("rclone is not installed")
	}
	dir := t.TempDir()
	local := filepath.Join(dir, "local")
	target := filepath.Join(local, "incoming")
	if err := os.MkdirAll(target, 0o755); err != nil {
		t.Fatal(err)
	}
	state, err := app.New(context.Background(), app.Config{
		DataDir:      dir,
		RcloneBin:    "rclone",
		RcloneConfig: filepath.Join(dir, "rclone.conf"),
	})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(state.Close)
	if _, err := state.Rclone.EnsureRunning(context.Background()); err != nil {
		t.Fatal(err)
	}
	handler := newTestHandler(state)

	upload := func(name string, targetDir string) (*httptest.ResponseRecorder, *multipart.Writer, *bytes.Buffer) {
		body := &bytes.Buffer{}
		writer := multipart.NewWriter(body)
		part, _ := writer.CreateFormFile("file", name)
		_, _ = part.Write([]byte("uploaded: " + name))
		_ = writer.Close()
		req := httptest.NewRequest(http.MethodPost, "/api/files/upload?fs="+local+"&remote="+targetDir, body)
		req.Host = "127.0.0.1:8080"
		req.Header.Set("Content-Type", writer.FormDataContentType())
		res := httptest.NewRecorder()
		handler.ServeHTTP(res, req)
		return res, writer, body
	}

	// 查询参数指定 name：对象名由服务端控制。
	res, _, _ := upload("ignored.txt", "incoming")
	if res.Code != http.StatusOK {
		t.Fatal(res.Code, res.Body.String())
	}
	content, err := os.ReadFile(filepath.Join(target, "ignored.txt"))
	if err != nil || string(content) != "uploaded: ignored.txt" {
		t.Fatalf("uploaded file = %q, err %v", content, err)
	}

	// 未提供 name 时使用 part 自带的文件名。
	res, _, _ = upload("from-part.txt", "incoming")
	if res.Code != http.StatusOK {
		t.Fatal(res.Code, res.Body.String())
	}
	if _, err := os.Stat(filepath.Join(target, "from-part.txt")); err != nil {
		t.Fatal(err)
	}

	// fs 根目录（remote 为空）也要能上传。
	res, _, _ = upload("root.txt", "")
	if res.Code != http.StatusOK {
		t.Fatal(res.Code, res.Body.String())
	}
	if _, err := os.Stat(filepath.Join(local, "root.txt")); err != nil {
		t.Fatal(err)
	}

	// 路径穿越名字（通过 query 注入）必须被拒绝。
	body2 := &bytes.Buffer{}
	writer2 := multipart.NewWriter(body2)
	part2, _ := writer2.CreateFormFile("file", "escape.txt")
	_, _ = part2.Write([]byte("nope"))
	_ = writer2.Close()
	req2 := httptest.NewRequest(http.MethodPost, "/api/files/upload?fs="+local+"&remote=incoming&name=..%2Fescape.txt", body2)
	req2.Host = "127.0.0.1:8080"
	req2.Header.Set("Content-Type", writer2.FormDataContentType())
	res2 := httptest.NewRecorder()
	handler.ServeHTTP(res2, req2)
	if res2.Code != http.StatusBadRequest {
		t.Fatalf("traversal name should be rejected: %d %s", res2.Code, res2.Body.String())
	}
	if _, err := os.Stat(filepath.Join(local, "escape.txt")); err == nil {
		t.Fatal("traversal file must not exist")
	}
}
