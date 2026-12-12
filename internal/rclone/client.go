package rclone

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"net/url"
	"time"

	"github.com/gsxhnd/ourboros/internal/core"
	"github.com/gsxhnd/ourboros/internal/version"
)

type Client struct {
	// http 刻意不设整体超时（Timeout=0）：RC 调用可能是长时间的同步操作
	// （大文件复制、目录同步、purge、大目录 list），任何固定上限都会在
	// 确定的时间点掐断它们。取消依赖调用方的 context——HTTP 请求 ctx、
	// 浏览器断开或关停信号。快速探测（Version）在内部自行加短超时。
	http *http.Client
}

func NewClient() *Client {
	return &Client{http: &http.Client{}}
}

func (c *Client) Call(ctx context.Context, rcURL string, auth *Auth, command string, body any) (Response, error) {
	if err := ValidateCommand(command); err != nil {
		return Response{}, err
	}
	payload, err := json.Marshal(body)
	if err != nil {
		return Response{}, core.InvalidRequest(err.Error())
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, JoinRCURL(rcURL, command), bytes.NewReader(payload))
	if err != nil {
		return Response{}, core.Transport(redactAuth(err.Error(), auth))
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("User-Agent", "ourboros/"+version.Display())
	if auth != nil {
		req.SetBasicAuth(auth.User, auth.Pass)
	}
	res, err := c.http.Do(req)
	if err != nil {
		return Response{}, core.Transport(redactAuth(err.Error(), auth))
	}
	defer res.Body.Close()
	raw, err := io.ReadAll(res.Body)
	if err != nil {
		return Response{}, core.Transport(redactAuth(err.Error(), auth))
	}
	parsed := map[string]any{}
	if len(bytes.TrimSpace(raw)) > 0 {
		dec := json.NewDecoder(bytes.NewReader(raw))
		dec.UseNumber()
		if err := dec.Decode(&parsed); err != nil {
			parsed = map[string]any{"error": string(raw)}
		}
	}
	return Response{Status: res.StatusCode, Body: parsed}, nil
}

// CallUpload streams a multipart upload to an RC endpoint such as
// operations/uploadfile. RC parameters (fs, remote, ...) travel in the URL
// query because rclone treats every multipart part of the body as a file. The
// request body is streamed through an io.Pipe so nothing is buffered in
// memory; the client has no overall timeout — the caller's context governs
// cancellation.
func (c *Client) CallUpload(ctx context.Context, rcURL string, auth *Auth, command string, params map[string]string, fileName string, content io.Reader) (Response, error) {
	if err := ValidateCommand(command); err != nil {
		return Response{}, err
	}
	target, err := url.Parse(JoinRCURL(rcURL, command))
	if err != nil {
		return Response{}, core.Transport(redactAuth(err.Error(), auth))
	}
	query := target.Query()
	for key, value := range params {
		query.Set(key, value)
	}
	target.RawQuery = query.Encode()

	pr, pw := io.Pipe()
	writer := multipart.NewWriter(pw)
	// 先建请求再起写入 goroutine：顺序反过来时 NewRequest 失败的错误路径
	// 会留下一个永远阻塞在 io.Copy 上的 goroutine（pr 没人关闭）。
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, target.String(), pr)
	if err != nil {
		return Response{}, core.Transport(redactAuth(err.Error(), auth))
	}
	go func() {
		part, err := writer.CreateFormFile("file", fileName)
		if err == nil {
			_, err = io.Copy(part, content)
		}
		if err == nil {
			err = writer.Close()
		}
		// 关闭管道：成功时 EOF，失败时把错误传给读端的请求体。
		_ = pw.CloseWithError(err)
	}()
	req.Header.Set("Content-Type", writer.FormDataContentType())
	req.Header.Set("User-Agent", "ourboros/"+version.Display())
	if auth != nil {
		req.SetBasicAuth(auth.User, auth.Pass)
	}
	res, err := c.http.Do(req)
	if err != nil {
		return Response{}, core.Transport(redactAuth(err.Error(), auth))
	}
	defer res.Body.Close()
	raw, err := io.ReadAll(res.Body)
	if err != nil {
		return Response{}, core.Transport(redactAuth(err.Error(), auth))
	}
	parsed := map[string]any{}
	if len(bytes.TrimSpace(raw)) > 0 {
		dec := json.NewDecoder(bytes.NewReader(raw))
		dec.UseNumber()
		if err := dec.Decode(&parsed); err != nil {
			parsed = map[string]any{"error": string(raw)}
		}
	}
	return Response{Status: res.StatusCode, Body: parsed}, nil
}

// Version 是快速探测：内部加短超时，避免挂死的 RC 端点把就绪轮询或
// 状态检查拖到无限长（调用方 ctx 更早取消时以它为准）。
func (c *Client) Version(ctx context.Context, rcURL string, auth *Auth) (VersionInfo, error) {
	ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	res, err := c.Call(ctx, rcURL, auth, "core/version", map[string]any{})
	if err != nil {
		return VersionInfo{}, err
	}
	if !res.OK() {
		return VersionInfo{}, core.Transport(redactAuth(upstreamMessage(res.Body), auth))
	}
	raw, err := json.Marshal(res.Body)
	if err != nil {
		return VersionInfo{}, core.Transport(err.Error())
	}
	var info VersionInfo
	if err := json.Unmarshal(raw, &info); err != nil {
		return VersionInfo{}, core.Transport(err.Error())
	}
	return info, nil
}

func (c *Client) GetText(ctx context.Context, rawURL string) (string, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, rawURL, nil)
	if err != nil {
		return "", core.Transport(err.Error())
	}
	req.Header.Set("User-Agent", "ourboros/"+version.Display())
	res, err := c.http.Do(req)
	if err != nil {
		return "", core.Transport(err.Error())
	}
	defer res.Body.Close()
	body, err := io.ReadAll(res.Body)
	if err != nil {
		return "", core.Transport(err.Error())
	}
	if res.StatusCode < 200 || res.StatusCode >= 300 {
		return "", core.Transport(fmt.Sprintf("GET %s returned %d", rawURL, res.StatusCode))
	}
	return string(body), nil
}

func (c *Client) GetStream(ctx context.Context, rawURL string) (*http.Response, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, rawURL, nil)
	if err != nil {
		return nil, core.Transport(err.Error())
	}
	req.Header.Set("User-Agent", "ourboros/"+version.Display())
	res, err := c.http.Do(req)
	if err != nil {
		return nil, core.Transport(err.Error())
	}
	if res.StatusCode < 200 || res.StatusCode >= 300 {
		res.Body.Close()
		return nil, core.Transport(fmt.Sprintf("GET %s returned %d", rawURL, res.StatusCode))
	}
	return res, nil
}

// ErrorMessage returns the "error" text rclone put in the response body, or
// fallback when the body carries none.
func (r Response) ErrorMessage(fallback string) string {
	if message, ok := r.Body["error"].(string); ok && message != "" {
		return message
	}
	return fallback
}

// Err converts a non-2xx response into a core.Upstream error, and returns nil
// for a successful one.
func (r Response) Err(fallback string) error {
	if r.OK() {
		return nil
	}
	return core.Upstream(r.ErrorMessage(fallback))
}

func upstreamMessage(body map[string]any) string {
	return Response{Body: body}.ErrorMessage("rclone rc returned an error")
}

type Response struct {
	Status int
	Body   map[string]any
}

func (r Response) OK() bool { return r.Status >= 200 && r.Status < 300 }

type Auth struct {
	User string
	Pass string
}

type VersionInfo struct {
	Version   string `json:"version"`
	OS        string `json:"os"`
	Arch      string `json:"arch"`
	OSVersion string `json:"osVersion"`
	GoVersion string `json:"goVersion"`
	Linking   string `json:"linking"`
	IsBeta    bool   `json:"isBeta"`
}
