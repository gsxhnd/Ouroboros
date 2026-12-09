package rclone

import (
	"reflect"
	"testing"

	"github.com/gsxhnd/ourboros/internal/paths"
)

func TestMountArgsUseNFSOnDarwin(t *testing.T) {
	source := paths.Locator{Kind: paths.KindRemote, FS: "drive", Remote: "photos"}
	got := mountArgs(
		Settings{Config: "/tmp/rclone.conf"},
		source,
		"/tmp/mnt",
		[]string{"--allow-other"},
		"darwin",
	)
	want := []string{
		"nfsmount", "drive:photos", "/tmp/mnt",
		"--config", "/tmp/rclone.conf",
		"--vfs-cache-mode", "full",
		"--allow-other",
	}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("darwin mount args = %q, want %q", got, want)
	}
}

func TestMountArgsExplicitCacheModeOverridesDarwinDefault(t *testing.T) {
	source := paths.Locator{Kind: paths.KindRemote, FS: "drive", Remote: "photos"}
	for _, extra := range [][]string{
		{"--vfs-cache-mode", "off"},
		{"--vfs-cache-mode=off"},
	} {
		got := mountArgs(Settings{}, source, "/tmp/mnt", extra, "darwin")
		for _, arg := range got {
			if arg == "full" {
				t.Fatalf("explicit cache mode %q should replace the default, got %q", extra, got)
			}
		}
	}
}

func TestMountArgsUseFuseOnLinux(t *testing.T) {
	source := paths.Locator{Kind: paths.KindRemote, FS: "drive", Remote: "photos"}
	got := mountArgs(Settings{}, source, "/tmp/mnt", nil, "linux")
	want := []string{"mount", "drive:photos", "/tmp/mnt"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("linux mount args = %q, want %q", got, want)
	}
}
