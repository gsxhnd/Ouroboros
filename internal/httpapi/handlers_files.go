package httpapi

import (
	"io"
	"log/slog"
	"mime"
	"mime/multipart"
	"net/http"
	"strconv"
	"strings"

	"github.com/gsxhnd/ourboros/internal/core"
	"github.com/gsxhnd/ourboros/internal/service"
)

func (a *api) filesList(w http.ResponseWriter, r *http.Request) {
	files, err := a.svc.Files.List(r.Context(), fileQuery(r))
	if err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, files)
}

func (a *api) filesMkdir(w http.ResponseWriter, r *http.Request) {
	var body service.FileBody
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, err)
		return
	}
	result, err := a.svc.Files.Mkdir(r.Context(), body)
	if err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (a *api) filesCopy(w http.ResponseWriter, r *http.Request) {
	a.transfer(w, r, false)
}

func (a *api) filesMove(w http.ResponseWriter, r *http.Request) {
	a.transfer(w, r, true)
}

// filesUpload 流式转发浏览器上传的文件到 rclone（operations/uploadfile）。
// fs/remote/name 走 URL query；multipart body 里的文件 part 通过流直接
// 涌向 rclone，不经过临时文件。对象名优先取 query 的 name，否则用 part
// 自带的文件名，最终由服务层校验。
func (a *api) filesUpload(w http.ResponseWriter, r *http.Request) {
	query := service.FileQuery{
		FS:     r.URL.Query().Get("fs"),
		Remote: queryPtr(r.URL.Query(), "remote"),
	}
	name := r.URL.Query().Get("name")
	body, fileName, err := multipartRequestBody(r)
	if err != nil {
		writeError(w, err)
		return
	}
	if name == "" {
		name = fileName
	}
	result, err := a.svc.Files.Upload(r.Context(), query, name, body)
	if err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

// multipartRequestBody 校验请求是 multipart 并返回第一个文件 part 的流。
// part 自带的 filename 只在 query 未提供 name 参数时作候选值，真正的对象
// 名由服务层校验并控制。
func multipartRequestBody(r *http.Request) (io.Reader, string, error) {
	mediaType, params, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if err != nil || !strings.HasPrefix(mediaType, "multipart/") {
		return nil, "", core.InvalidRequest("upload expects a multipart/form-data body")
	}
	boundary, ok := params["boundary"]
	if !ok || boundary == "" {
		return nil, "", core.InvalidRequest("upload multipart body is missing a boundary")
	}
	reader := multipart.NewReader(r.Body, boundary)
	for {
		part, err := reader.NextPart()
		if err != nil {
			return nil, "", core.InvalidRequest("upload multipart body has no file part")
		}
		if part.FileName() == "" {
			// form 字段（fs/remote 等）不在这里接受，忽略后继续找文件 part。
			_ = part.Close()
			continue
		}
		return part, part.FileName(), nil
	}
}

// filesDownload validates and opens the stream through the service, then
// handles HTTP-specific headers and streaming without buffering it in memory.
func (a *api) filesDownload(w http.ResponseWriter, r *http.Request) {
	stream, err := a.svc.Files.OpenDownload(r.Context(), fileQuery(r))
	if err != nil {
		writeError(w, err)
		return
	}
	defer stream.Body.Close()
	disposition := mime.FormatMediaType("attachment", map[string]string{"filename": stream.Name})
	if disposition != "" {
		w.Header().Set("Content-Disposition", disposition)
	}
	if stream.ContentType != "" {
		w.Header().Set("Content-Type", stream.ContentType)
	}
	if stream.Size >= 0 {
		w.Header().Set("Content-Length", strconv.FormatInt(stream.Size, 10))
	}
	w.WriteHeader(http.StatusOK)
	if _, err := io.Copy(w, stream.Body); err != nil && r.Context().Err() == nil {
		// 头已经按上游 Content-Length 发出：客户端只能靠字节数不足检测失败，
		// 服务端必须留下痕迹，否则 remote 掉线/凭据过期时无从排障。
		slog.Warn("file download stream failed", "err", err)
	}
}

func (a *api) filesDelete(w http.ResponseWriter, r *http.Request) {
	purge := r.URL.Query().Get("purge") == "true"
	result, err := a.svc.Files.Delete(r.Context(), fileQuery(r), purge)
	if err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (a *api) transfer(w http.ResponseWriter, r *http.Request, move bool) {
	var body service.TransferBody
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, err)
		return
	}
	var result service.TransferResult
	var err error
	if move {
		result, err = a.svc.Files.Move(r.Context(), body)
	} else {
		result, err = a.svc.Files.Copy(r.Context(), body)
	}
	if err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func fileQuery(r *http.Request) service.FileQuery {
	query := r.URL.Query()
	return service.FileQuery{
		FS:     query.Get("fs"),
		Remote: queryPtr(query, "remote"),
		Path:   queryPtr(query, "path"),
	}
}

func queryPtr(query interface {
	Has(string) bool
	Get(string) string
}, key string) *string {
	if !query.Has(key) {
		return nil
	}
	value := query.Get(key)
	return &value
}
