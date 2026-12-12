package rclone

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"sync"
	"time"

	"github.com/gsxhnd/ourboros/internal/core"
)

const downloadsBase = "https://downloads.rclone.org"

type DownloadManager struct {
	client *Client
	// base is the download site's root URL. It is a field only so tests can
	// point the manager at a local server.
	base  string
	mu    sync.Mutex
	tasks []*downloadTask
}

type downloadTask struct {
	snapshot DownloadSnapshot
	cancel   context.CancelFunc
}

func NewDownloadManager(client *Client) *DownloadManager {
	if client == nil {
		client = NewClient()
	}
	return &DownloadManager{client: client, base: downloadsBase}
}

func (m *DownloadManager) Snapshot(id string) (DownloadSnapshot, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	for _, task := range m.tasks {
		if task.snapshot.ID == id {
			return task.snapshot, nil
		}
	}
	return DownloadSnapshot{}, core.NotFound("download " + id)
}

func (m *DownloadManager) Start(ctx context.Context, version, versionsDir string, onProgress func(DownloadSnapshot)) (DownloadSnapshot, error) {
	version, err := SafeVersion(version)
	if err != nil {
		return DownloadSnapshot{}, err
	}
	id := fmt.Sprintf("dl-%s-%d", version, time.Now().UnixMilli())
	taskCtx, cancel := context.WithCancel(ctx)
	snapshot := DownloadSnapshot{ID: id, Version: version, Status: DownloadQueued}
	m.mu.Lock()
	// 同一版本并发下载会同时 O_TRUNC 同一个 .part/最终路径，交错写入得到
	// 损坏的二进制；一个任务校验失败时的清理还会删掉另一个正在用的文件。
	for _, task := range m.tasks {
		if task.snapshot.Version == version && !task.snapshot.Status.Terminal() {
			m.mu.Unlock()
			cancel()
			return DownloadSnapshot{}, core.Conflict("a download for rclone " + version + " is already in progress")
		}
	}
	m.tasks = append(m.tasks, &downloadTask{snapshot: snapshot, cancel: cancel})
	m.mu.Unlock()

	core.Go("rclone.download", func() {
		// 终态后保留一段窗口（SSE 断线重连的 onOpen 会回拉快照），随后
		// 从表里移除并释放 context：否则 tasks 只增不减，长期运行的实例
		// 的列表扫描会无限变长。
		defer time.AfterFunc(downloadRetention, func() { m.remove(id) })
		err := m.run(taskCtx, id, version, versionsDir, onProgress)
		if err != nil && taskCtx.Err() == nil {
			message := err.Error()
			m.update(id, func(snapshot *DownloadSnapshot) {
				snapshot.Status = DownloadFailed
				snapshot.Error = &message
			})
			if current, snapErr := m.Snapshot(id); snapErr == nil && onProgress != nil {
				onProgress(current)
			}
		}
	})
	return snapshot, nil
}

func (m *DownloadManager) Cancel(id string) (DownloadSnapshot, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	for _, task := range m.tasks {
		if task.snapshot.ID != id {
			continue
		}
		task.cancel()
		switch task.snapshot.Status {
		case DownloadCompleted, DownloadFailed, DownloadCancelled:
		default:
			task.snapshot.Status = DownloadCancelled
			message := "download cancelled"
			task.snapshot.Error = &message
		}
		return task.snapshot, nil
	}
	return DownloadSnapshot{}, core.NotFound("download " + id)
}

// downloadRetention 是终态下载在表里保留的时长，覆盖一次断线重连后的
// 快照回拉（见 binary-section 的 onOpen）。
const downloadRetention = 2 * time.Minute

// remove 释放一个已到终态的下载：取消其 context 并从表里删除。
func (m *DownloadManager) remove(id string) {
	m.mu.Lock()
	defer m.mu.Unlock()
	for i, task := range m.tasks {
		if task.snapshot.ID == id {
			task.cancel()
			m.tasks = append(m.tasks[:i], m.tasks[i+1:]...)
			return
		}
	}
}

func (m *DownloadManager) update(id string, mutate func(*DownloadSnapshot)) {
	m.mu.Lock()
	defer m.mu.Unlock()
	for _, task := range m.tasks {
		if task.snapshot.ID == id {
			mutate(&task.snapshot)
			return
		}
	}
}

// run downloads, verifies and installs one rclone release. Each stage reports
// its status through emit so the UI can show where a download is.
func (m *DownloadManager) run(ctx context.Context, id, version, versionsDir string, onProgress func(DownloadSnapshot)) error {
	release, err := m.releaseFor(version)
	if err != nil {
		return err
	}
	m.emit(id, onProgress, func(snapshot *DownloadSnapshot) {
		snapshot.Status = DownloadDownloading
	})
	archive, err := m.fetchArchive(ctx, id, release, onProgress)
	if err != nil {
		return err
	}

	m.emit(id, onProgress, func(snapshot *DownloadSnapshot) {
		snapshot.Status = DownloadVerifying
	})
	if err := m.verifyArchive(ctx, release, archive); err != nil {
		return err
	}

	m.emit(id, onProgress, func(snapshot *DownloadSnapshot) {
		snapshot.Status = DownloadExtracting
	})
	if err := m.install(ctx, archive, version, versionsDir); err != nil {
		return err
	}
	m.emit(id, onProgress, func(snapshot *DownloadSnapshot) {
		snapshot.Status = DownloadCompleted
		snapshot.Error = nil
	})
	return nil
}

// releaseFor resolves version to this platform's archive, rooted at the
// manager's download base.
func (m *DownloadManager) releaseFor(version string) (Release, error) {
	release, err := ReleaseForPlatform(version)
	if err != nil {
		return Release{}, err
	}
	release.URL = m.base + "/" + release.Version + "/" + release.Filename
	return release, nil
}

// fetchArchive streams the release archive into memory, reporting byte
// progress, and stops promptly when ctx is cancelled.
func (m *DownloadManager) fetchArchive(ctx context.Context, id string, release Release, onProgress func(DownloadSnapshot)) ([]byte, error) {
	res, err := m.client.GetStream(ctx, release.URL)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	if res.ContentLength > 0 {
		total := uint64(res.ContentLength)
		m.emit(id, onProgress, func(snapshot *DownloadSnapshot) {
			snapshot.TotalBytes = &total
		})
	}
	var buf bytes.Buffer
	chunk := make([]byte, 32*1024)
	for {
		if ctx.Err() != nil {
			return nil, core.InvalidRequest("download cancelled")
		}
		n, readErr := res.Body.Read(chunk)
		if n > 0 {
			buf.Write(chunk[:n])
			size := uint64(buf.Len())
			m.emit(id, onProgress, func(snapshot *DownloadSnapshot) {
				snapshot.Bytes = size
				snapshot.Status = DownloadDownloading
			})
		}
		if readErr == io.EOF {
			return buf.Bytes(), nil
		}
		if readErr != nil {
			return nil, core.Transport(readErr.Error())
		}
	}
}

// verifyArchive checks the archive against the official SHA-256 manifest.
func (m *DownloadManager) verifyArchive(ctx context.Context, release Release, archive []byte) error {
	manifest, err := m.client.GetText(ctx, m.base+"/"+release.Version+"/SHA256SUMS")
	if err != nil {
		return err
	}
	expected, err := ParseSHA256Sums(manifest, release.Filename)
	if err != nil {
		return err
	}
	if sha256Hex(archive) != expected {
		return core.InvalidRequest("SHA-256 mismatch for " + release.Filename)
	}
	return nil
}

// install unpacks the binary into versionsDir and confirms it runs; a binary
// that fails its version check is removed rather than left behind.
func (m *DownloadManager) install(ctx context.Context, archive []byte, version, versionsDir string) error {
	if err := os.MkdirAll(filepath.Join(versionsDir, version), 0o755); err != nil {
		return core.IO(err)
	}
	dest := ManagedBinaryPath(versionsDir, version)
	// 先解压到 .part、校验通过后再 rename 到最终路径：直接写最终路径
	// （O_TRUNC）在解压失败时会留下半截可执行文件，甚至毁掉一个原本
	// 可用的已装版本。
	tmp := dest + ".part"
	if err := extractRcloneBinary(archive, tmp); err != nil {
		_ = os.Remove(tmp)
		return err
	}
	candidate := inspect(ctx, tmp, SourceManaged, true)
	if !candidate.Valid {
		_ = os.Remove(tmp)
		message := "downloaded rclone failed version check"
		if candidate.Error != nil {
			message = *candidate.Error
		}
		return core.InvalidRequest(message)
	}
	if err := os.Rename(tmp, dest); err != nil {
		_ = os.Remove(tmp)
		return core.IO(err)
	}
	return nil
}

func (m *DownloadManager) emit(id string, onProgress func(DownloadSnapshot), mutate func(*DownloadSnapshot)) {
	m.update(id, mutate)
	if onProgress == nil {
		return
	}
	if snapshot, err := m.Snapshot(id); err == nil {
		onProgress(snapshot)
	}
}

type Release struct {
	Version  string `json:"version"`
	Filename string `json:"filename"`
	URL      string `json:"url"`
}

type DownloadStatus string

// Terminal reports whether the status is final; terminal downloads keep
// their snapshot for downloadRetention before being dropped from the table.
func (s DownloadStatus) Terminal() bool {
	switch s {
	case DownloadCompleted, DownloadFailed, DownloadCancelled:
		return true
	default:
		return false
	}
}

const (
	DownloadQueued      DownloadStatus = "queued"
	DownloadDownloading DownloadStatus = "downloading"
	DownloadVerifying   DownloadStatus = "verifying"
	DownloadExtracting  DownloadStatus = "extracting"
	DownloadCompleted   DownloadStatus = "completed"
	DownloadFailed      DownloadStatus = "failed"
	DownloadCancelled   DownloadStatus = "cancelled"
)

type DownloadSnapshot struct {
	ID         string         `json:"id"`
	Version    string         `json:"version"`
	Status     DownloadStatus `json:"status"`
	Bytes      uint64         `json:"bytes"`
	TotalBytes *uint64        `json:"total_bytes"`
	Error      *string        `json:"error,omitempty"`
}
