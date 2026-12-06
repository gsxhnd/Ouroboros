package version

import "testing"

func TestDisplay(t *testing.T) {
	cases := []struct {
		name    string
		version string
		want    string
	}{
		{"default is dev", DevVersion, DevVersion},
		{"empty falls back to dev", "", DevVersion},
		{"injected version gets v prefix", "0.0.1", "v0.0.1"},
		{"already prefixed is kept", "v0.0.1", "v0.0.1"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			original := Version
			t.Cleanup(func() { Version = original })
			Version = c.version
			if got := Display(); got != c.want {
				t.Fatalf("Display() with Version=%q = %q, want %q", c.version, got, c.want)
			}
		})
	}
}
