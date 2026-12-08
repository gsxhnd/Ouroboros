package persist

import (
	"os"
	"path/filepath"
)

// DefaultDataDir returns the directory beside the Ourboros executable. The
// service only ships for Docker/NAS/server use, so it does not adopt desktop
// conventions such as macOS Application Support; without an override, settings,
// workspace, history and logs live next to the binary.
//
// Docker fixes OURBOROS_DATA_DIR=/app/data via ENV; development runs pass
// --data-dir explicitly so `go run` does not write into the Go build cache.
func DefaultDataDir() string {
	if raw := os.Getenv("OURBOROS_DATA_DIR"); raw != "" {
		return raw
	}
	if executable, err := os.Executable(); err == nil && executable != "" {
		return filepath.Dir(executable)
	}
	return filepath.Join(".", "ourboros-data")
}
