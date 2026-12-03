package workspace

import (
	"strings"
	"testing"
)

func TestValidateFiltersNilAndEmpty(t *testing.T) {
	if err := ValidateFilters(OpCopy, nil); err != nil {
		t.Fatal(err)
	}
	if err := ValidateFilters(OpSync, &SyncFilters{}); err != nil {
		t.Fatal(err)
	}
}

func TestValidateFiltersRejectsBisync(t *testing.T) {
	filters := &SyncFilters{Exclude: []string{"*.tmp"}}
	if err := ValidateFilters(OpBisync, filters); err == nil {
		t.Fatal("bisync must reject filters")
	}
	// 空过滤器对双向同步仍然合法。
	if err := ValidateFilters(OpBisync, &SyncFilters{}); err != nil {
		t.Fatal(err)
	}
}

func TestValidateFiltersCleansPatterns(t *testing.T) {
	filters := &SyncFilters{
		Include: []string{"  photos/**  ", "", "docs/*"},
		Exclude: []string{"   "},
		MinSize: " 10M ",
		MaxSize: "1GiB",
	}
	if err := ValidateFilters(OpCopy, filters); err != nil {
		t.Fatal(err)
	}
	if len(filters.Include) != 2 || filters.Include[0] != "photos/**" || filters.Include[1] != "docs/*" {
		t.Fatalf("include = %v", filters.Include)
	}
	if filters.Exclude != nil {
		t.Fatalf("exclude = %v", filters.Exclude)
	}
	if filters.MinSize != "10M" || filters.MaxSize != "1GiB" {
		t.Fatalf("sizes = %q / %q", filters.MinSize, filters.MaxSize)
	}
}

func TestValidateFiltersSizeChecks(t *testing.T) {
	filters := &SyncFilters{MinSize: "off"}
	if err := ValidateFilters(OpCopy, filters); err == nil {
		t.Fatal("off is meaningless for min-size and must be rejected")
	}
	filters = &SyncFilters{MaxSize: "abc"}
	if err := ValidateFilters(OpCopy, filters); err == nil {
		t.Fatal("non-size value must be rejected")
	}
	filters = &SyncFilters{MaxSize: "0"}
	if err := ValidateFilters(OpCopy, filters); err == nil {
		t.Fatal("zero size must be rejected")
	}
}

func TestValidateFiltersLimits(t *testing.T) {
	patterns := make([]string, 0, maxFilterPatterns+1)
	for i := 0; i <= maxFilterPatterns; i++ {
		patterns = append(patterns, "p/**")
	}
	filters := &SyncFilters{Include: patterns}
	if err := ValidateFilters(OpCopy, filters); err == nil {
		t.Fatal("too many patterns must be rejected")
	}
	filters = &SyncFilters{Exclude: []string{strings.Repeat("a", maxFilterPatternLen+1)}}
	if err := ValidateFilters(OpCopy, filters); err == nil {
		t.Fatal("overlong pattern must be rejected")
	}
}
