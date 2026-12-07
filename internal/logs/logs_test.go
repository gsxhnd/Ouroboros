package logs

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestSetupCreatesWritableLogFile(t *testing.T) {
	dir := t.TempDir()
	file, err := Setup(dir)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = file.Close() }()

	if _, err := file.Write([]byte("hello log\n")); err != nil {
		t.Fatal(err)
	}
	raw, err := os.ReadFile(filepath.Join(dir, FileName))
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(raw), "hello log") {
		t.Fatalf("log content missing: %q", raw)
	}
}

func TestSetupRotatesOversizedLog(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, FileName)
	if err := os.WriteFile(path, []byte(strings.Repeat("x", maxLogBytes+1)), 0o600); err != nil {
		t.Fatal(err)
	}
	file, err := Setup(dir)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = file.Close() }()

	if _, err := os.Stat(path + ".old"); err != nil {
		t.Fatalf("oversized log should be rotated to .old: %v", err)
	}
	if _, err := os.Stat(path); err != nil {
		t.Fatalf("fresh log file should exist: %v", err)
	}
}

func TestSetupEmptyDirIsStderrOnly(t *testing.T) {
	file, err := Setup("")
	if err != nil {
		t.Fatal(err)
	}
	if err := file.Close(); err != nil {
		t.Fatal(err)
	}
	if _, err := file.Write([]byte("still works")); err != nil {
		t.Fatalf("stderr-only writer should stay writable: %v", err)
	}
}

func TestSetupUnwritableDirFails(t *testing.T) {
	// 指向一个普通文件当目录，MkdirAll 必然失败。
	filePath := filepath.Join(t.TempDir(), "not-a-dir")
	if err := os.WriteFile(filePath, []byte("x"), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := Setup(filePath); err == nil {
		t.Fatal("unwritable dir should fail and let the caller degrade to stderr")
	}
}
