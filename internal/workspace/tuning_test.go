package workspace

import (
	"testing"
)

func TestValidateTuningNilAndEmpty(t *testing.T) {
	if err := ValidateTuning(nil); err != nil {
		t.Fatal(err)
	}
	tuning := &SyncTuning{}
	if err := ValidateTuning(tuning); err != nil {
		t.Fatal(err)
	}
	if !tuning.Empty() {
		t.Fatal("zero tuning should be empty")
	}
}

func TestValidateTuningNormalizesZero(t *testing.T) {
	zero := uint(0)
	tuning := &SyncTuning{Transfers: &zero, Checkers: &zero, MaxDelete: &zero}
	if err := ValidateTuning(tuning); err != nil {
		t.Fatal(err)
	}
	// 0 表示“未设置”，就地归一化为 nil。
	if tuning.Transfers != nil || tuning.Checkers != nil || tuning.MaxDelete != nil {
		t.Fatalf("zero values should normalize to nil: %+v", tuning)
	}
	if !tuning.Empty() {
		t.Fatal("normalized tuning should be empty")
	}
}

func TestValidateTuningBounds(t *testing.T) {
	tooBig := uint(maxParallelTransfers + 1)
	if err := ValidateTuning(&SyncTuning{Transfers: &tooBig}); err == nil {
		t.Fatal("transfers over the bound must be rejected")
	}
	checkers := uint(maxParallelCheckers + 1)
	if err := ValidateTuning(&SyncTuning{Checkers: &checkers}); err == nil {
		t.Fatal("checkers over the bound must be rejected")
	}
	valid := uint(8)
	if err := ValidateTuning(&SyncTuning{Transfers: &valid, Checkers: &valid}); err != nil {
		t.Fatal(err)
	}
}

func TestValidateTuningFlagsOnly(t *testing.T) {
	tuning := &SyncTuning{
		SizeOnly:       true,
		NoTraverse:     true,
		IgnoreExisting: true,
		Immutable:      true,
	}
	if err := ValidateTuning(tuning); err != nil {
		t.Fatal(err)
	}
	if tuning.Empty() {
		t.Fatal("flags-only tuning is not empty")
	}
}
