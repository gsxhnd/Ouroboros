package jobs

import (
	"bufio"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"strings"
)

// maxDryRunPreviewEntries 限制单次预演保留的变更条数。rclone 的
// core/transferred 只有最近 100 条，因此托管模式改为读取 rclone JSON 日志，
// 这里再设一个远高于 100 的安全上限，避免异常大的清单撑爆历史与 SSE。
const maxDryRunPreviewEntries = 5000

// dryRunLogChangeKinds 把 rclone 日志里的 skipped 动作映射成界面使用的
// what 值。文件的 mtime 更新也是正式运行会执行的变更，保留；目录类动作
// （修改目录时间、删除空目录、目录移动）不计入文件清单，直接忽略。
var dryRunLogChangeKinds = map[string]string{
	"copy":                     "transferring",
	"server-side copy":         "transferring",
	"move":                     "moving",
	"server-side move":         "moving",
	"delete":                   "deleting",
	"rename":                   "renaming",
	"update modification time": "updating",
}

type dryRunLogLine struct {
	Msg     string `json:"msg"`
	Skipped string `json:"skipped"`
	Object  string `json:"object"`
	Size    any    `json:"size"`
}

// readDryRunLog 从 offset 开始读取 rclone 的 JSON 日志，提取
// “Skipped ... as --dry-run is set” 记录。返回的 truncated 表示命中了
// maxDryRunPreviewEntries 上限；offset 之前的内容属于更早的运行，不会读取。
func readDryRunLog(path string, offset int64) ([]LogEntry, bool, error) {
	file, err := os.Open(path)
	if err != nil {
		return nil, false, err
	}
	defer func() { _ = file.Close() }()
	info, err := file.Stat()
	if err != nil {
		return nil, false, err
	}
	if offset < 0 || info.Size() < offset {
		return nil, false, fmt.Errorf("rclone log file was rotated or truncated")
	}
	if _, err := file.Seek(offset, io.SeekStart); err != nil {
		return nil, false, err
	}
	scanner := bufio.NewScanner(file)
	scanner.Buffer(make([]byte, 64*1024), 1024*1024)
	entries := make([]LogEntry, 0, 64)
	seen := map[string]struct{}{}
	truncated := false
	for scanner.Scan() {
		line := scanner.Bytes()
		if len(line) == 0 || line[0] != '{' {
			continue
		}
		var record dryRunLogLine
		if err := json.Unmarshal(line, &record); err != nil {
			continue
		}
		if !strings.Contains(record.Msg, "as --dry-run is set") {
			continue
		}
		what, ok := dryRunLogChangeKinds[record.Skipped]
		if !ok {
			continue
		}
		name := strings.TrimSpace(record.Object)
		if name == "" {
			continue
		}
		key := name + "\x00" + what
		if _, exists := seen[key]; exists {
			continue
		}
		if len(entries) >= maxDryRunPreviewEntries {
			truncated = true
			break
		}
		seen[key] = struct{}{}
		entries = append(entries, LogEntry{
			Name: name,
			What: what,
			Size: asUint(record.Size),
		})
	}
	if err := scanner.Err(); err != nil {
		return entries, true, err
	}
	return entries, truncated, nil
}

// previewLog 返回一次运行的预演清单：托管模式优先读取 rclone 日志（完整），
// 外部 RC 或日志不可用时退回 core/transferred，并按最终统计判断是否被截断。
func (s *Store) previewLog(jobID string, dryRun bool, progress *Progress) ([]LogEntry, bool) {
	if !dryRun {
		return s.captureLog(jobID, false), false
	}
	s.mu.Lock()
	logPath := ""
	var logOffset int64
	if record, ok := s.jobs[jobID]; ok {
		logPath, logOffset = record.dryRunLogPath, record.dryRunLogOffset
	}
	s.mu.Unlock()

	transferred := s.captureLog(jobID, true)
	expected := previewExpectedChanges(progress)
	if logPath != "" {
		entries, truncated, err := readDryRunLog(logPath, logOffset)
		if err == nil && (len(entries) > 0 || expected == 0) {
			merged := mergePreviewEntries(entries, transferred)
			// 日志在运行中途轮转、或 rclone 的写盘尚未刷新时，日志条目可能
			// 少于统计预期；标记不完整，避免界面把残缺清单当成全部。
			if len(merged) < expected {
				truncated = true
			}
			return merged, truncated
		}
		// 日志不可读或没有解析到记录，但统计显示有变更：退回 RC 清单。
	}
	return transferred, len(transferred) < expected
}

// previewExpectedChanges 是 rclone 统计里预期会发生的文件变更数。move 的
// dry-run 在 core/stats 里仍计入 transfers，因此 transfers + deletes 可覆盖
// 普通单向与镜像同步。bisync 等特殊操作可能对不上，只用于判断截断提示。
func previewExpectedChanges(progress *Progress) int {
	if progress == nil {
		return 0
	}
	return int(progress.Transfers + progress.Deletes)
}

// mergePreviewEntries 合并日志清单和 core/transferred 的失败条目：日志里有
// 同名条目时优先保留带 error 的版本，避免预演遗漏失败原因。
func mergePreviewEntries(primary, fallback []LogEntry) []LogEntry {
	entries := make([]LogEntry, len(primary))
	copy(entries, primary)
	index := make(map[string]int, len(entries))
	for i, entry := range entries {
		index[entry.Name+"\x00"+entry.What] = i
	}
	for _, entry := range fallback {
		key := entry.Name + "\x00" + entry.What
		if i, ok := index[key]; ok {
			if entry.Error != "" && entries[i].Error == "" {
				entries[i] = entry
			}
			continue
		}
		index[key] = len(entries)
		entries = append(entries, entry)
	}
	return entries
}
