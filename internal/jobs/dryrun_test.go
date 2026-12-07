package jobs

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/gsxhnd/ourboros/internal/events"
)

func writeLogFile(t *testing.T, path string, lines []string) {
	t.Helper()
	if err := os.WriteFile(path, []byte(strings.Join(lines, "\n")+"\n"), 0o600); err != nil {
		t.Fatal(err)
	}
}

func appendLogFile(t *testing.T, path string, lines []string) {
	t.Helper()
	file, err := os.OpenFile(path, os.O_APPEND|os.O_WRONLY, 0o600)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = file.Close() }()
	if _, err := file.WriteString(strings.Join(lines, "\n") + "\n"); err != nil {
		t.Fatal(err)
	}
}

func TestReadDryRunLogMapsSkippedFiles(t *testing.T) {
	path := filepath.Join(t.TempDir(), "rclone.log")
	writeLogFile(t, path, []string{"{\"level\":\"info\",\"msg\":\"older run\"}"})
	info, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	lines := []string{
		"{\"level\":\"notice\",\"msg\":\"Skipped copy as --dry-run is set (size 8)\",\"skipped\":\"copy\",\"size\":8,\"object\":\"a.txt\"}",
		"{\"level\":\"notice\",\"msg\":\"Skipped move as --dry-run is set (size 4)\",\"skipped\":\"move\",\"size\":4,\"object\":\"sub/moved.txt\"}",
		"{\"level\":\"notice\",\"msg\":\"Skipped delete as --dry-run is set (size 5)\",\"skipped\":\"delete\",\"size\":5,\"object\":\"gone.txt\"}",
		"{\"level\":\"notice\",\"msg\":\"Skipped update modification time as --dry-run is set (size 5)\",\"skipped\":\"update modification time\",\"object\":\"same.txt\"}",
		"{\"level\":\"notice\",\"msg\":\"Skipped remove directory as --dry-run is set\",\"skipped\":\"remove directory\",\"object\":\"empty\"}",
		"{\"level\":\"notice\",\"msg\":\"Skipped copy as --dry-run is set (size 8)\",\"skipped\":\"copy\",\"size\":8,\"object\":\"a.txt\"}",
		"{\"level\":\"notice\",\"msg\":\"Skipped server-side copy as --dry-run is set (size 9)\",\"skipped\":\"server-side copy\",\"size\":9,\"object\":\"server.txt\"}",
	}
	appendLogFile(t, path, lines)

	entries, truncated, err := readDryRunLog(path, info.Size())
	if err != nil {
		t.Fatal(err)
	}
	if truncated {
		t.Fatal("small log must not be truncated")
	}
	if len(entries) != 5 {
		t.Fatalf("entries = %d, want 5: %+v", len(entries), entries)
	}
	if entries[0].Name != "a.txt" || entries[0].What != "transferring" || entries[0].Size != 8 {
		t.Fatalf("copy entry = %+v", entries[0])
	}
	if entries[1].Name != "sub/moved.txt" || entries[1].What != "moving" {
		t.Fatalf("move entry = %+v", entries[1])
	}
	if entries[2].Name != "gone.txt" || entries[2].What != "deleting" {
		t.Fatalf("delete entry = %+v", entries[2])
	}
	if entries[3].Name != "same.txt" || entries[3].What != "updating" {
		t.Fatalf("mtime update entry = %+v", entries[3])
	}
	if entries[4].Name != "server.txt" || entries[4].What != "transferring" {
		t.Fatalf("server-side copy entry = %+v", entries[4])
	}
}

func TestReadDryRunLogRejectsRotatedFile(t *testing.T) {
	path := filepath.Join(t.TempDir(), "rclone.log")
	writeLogFile(t, path, []string{"{\"level\":\"info\"}"})
	if _, _, err := readDryRunLog(path, 1<<20); err == nil {
		t.Fatal("offset past the file must fail so the caller can fall back")
	}
}

func TestReadDryRunLogTruncatesAtLimit(t *testing.T) {
	path := filepath.Join(t.TempDir(), "rclone.log")
	lines := make([]string, 0, maxDryRunPreviewEntries+2)
	for i := 0; i < maxDryRunPreviewEntries+2; i++ {
		lines = append(lines, fmt.Sprintf("{\"level\":\"notice\",\"msg\":\"Skipped copy as --dry-run is set (size 1)\",\"skipped\":\"copy\",\"size\":1,\"object\":\"file-%d.txt\"}", i))
	}
	writeLogFile(t, path, lines)
	entries, truncated, err := readDryRunLog(path, 0)
	if err != nil {
		t.Fatal(err)
	}
	if !truncated {
		t.Fatal("log over the cap must be truncated")
	}
	if len(entries) != maxDryRunPreviewEntries {
		t.Fatalf("entries = %d, want %d", len(entries), maxDryRunPreviewEntries)
	}
}

func TestMergePreviewEntriesKeepsFailureDetails(t *testing.T) {
	primary := []LogEntry{{Name: "a.txt", What: "transferring", Size: 4}}
	fallback := []LogEntry{{Name: "a.txt", What: "transferring", Error: "denied"}, {Name: "b.txt", What: "deleting"}}
	merged := mergePreviewEntries(primary, fallback)
	if len(merged) != 2 {
		t.Fatalf("merged = %+v", merged)
	}
	if merged[0].Error != "denied" {
		t.Fatalf("failure detail lost: %+v", merged[0])
	}
	if merged[1].Name != "b.txt" || merged[1].What != "deleting" {
		t.Fatalf("fallback entry missing: %+v", merged[1])
	}
}

func TestPreviewLogFallsBackAndFlagsTruncation(t *testing.T) {
	f := newFakeRC(t)
	f.on("core/transferred", func(map[string]any) map[string]any {
		items := make([]any, 0, 100)
		for i := 0; i < 100; i++ {
			items = append(items, map[string]any{"name": fmt.Sprintf("f-%d.txt", i), "what": "transferring", "size": 1})
		}
		return map[string]any{"transferred": items}
	})
	store := New(context.Background(), events.New(), attach(t, f), nil, nil)
	store.jobs["j"] = &record{snapshot: Snapshot{ID: "j", DryRun: true}}
	entries, truncated := store.previewLog("j", true, &Progress{Transfers: 150, Deletes: 10})
	if len(entries) != 100 {
		t.Fatalf("entries = %d, want 100", len(entries))
	}
	if !truncated {
		t.Fatal("the RC fallback should flag the missing changes")
	}
}

func TestPreviewLogReadsManagedLogFile(t *testing.T) {
	path := filepath.Join(t.TempDir(), "rclone.log")
	writeLogFile(t, path, []string{
		"{\"level\":\"notice\",\"msg\":\"Skipped copy as --dry-run is set (size 4)\",\"skipped\":\"copy\",\"size\":4,\"object\":\"a.txt\"}",
		"{\"level\":\"notice\",\"msg\":\"Skipped delete as --dry-run is set (size 5)\",\"skipped\":\"delete\",\"size\":5,\"object\":\"sub/gone.txt\"}",
	})
	f := newFakeRC(t)
	store := New(context.Background(), events.New(), attach(t, f), nil, nil)
	store.jobs["j"] = &record{snapshot: Snapshot{ID: "j", DryRun: true}, dryRunLogPath: path}
	entries, truncated := store.previewLog("j", true, &Progress{Transfers: 1, Deletes: 1})
	if len(entries) != 2 || truncated {
		t.Fatalf("entries = %+v, truncated = %v", entries, truncated)
	}
	if entries[0].Name != "a.txt" || entries[1].Name != "sub/gone.txt" {
		t.Fatalf("entries = %+v", entries)
	}
}
