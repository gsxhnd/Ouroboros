package workspace

import (
	"testing"
	"time"
)

func TestScheduleCronExpression(t *testing.T) {
	cron := "*/5 * * * *"
	empty := ""
	cases := []struct {
		name     string
		schedule Schedule
		want     string
		wantErr  bool
	}{
		{"hourly", Schedule{Mode: ModePreset, Preset: ptrPreset(PresetHourly)}, "0 * * * *", false},
		{"daily", Schedule{Mode: ModePreset, Preset: ptrPreset(PresetDaily)}, "0 0 * * *", false},
		{"weekly", Schedule{Mode: ModePreset, Preset: ptrPreset(PresetWeekly)}, "0 0 * * 0", false},
		{"cron passthrough", Schedule{Mode: ModeCron, Cron: &cron}, cron, false},
		{"preset missing", Schedule{Mode: ModePreset}, "", true},
		{"cron missing", Schedule{Mode: ModeCron}, "", true},
		{"cron empty", Schedule{Mode: ModeCron, Cron: &empty}, "", true},
		{"unknown mode", Schedule{Mode: "weird"}, "", true},
	}
	for _, tc := range cases {
		got, err := tc.schedule.CronExpression()
		if (err != nil) != tc.wantErr || got != tc.want {
			t.Errorf("%s: got (%q, %v), want (%q, err=%v)", tc.name, got, err, tc.want, tc.wantErr)
		}
	}
}

func TestValidateScheduleSharesExpressionRules(t *testing.T) {
	bad := "not a cron"
	good := "0 3 * * 1"
	for name, tc := range map[string]struct {
		schedule Schedule
		wantErr  bool
	}{
		"valid preset":      {Schedule{Mode: ModePreset, Preset: ptrPreset(PresetDaily), Timezone: "UTC"}, false},
		"valid cron":        {Schedule{Mode: ModeCron, Cron: &good, Timezone: "UTC"}, false},
		"bad cron syntax":   {Schedule{Mode: ModeCron, Cron: &bad, Timezone: "UTC"}, true},
		"bad timezone":      {Schedule{Mode: ModePreset, Preset: ptrPreset(PresetDaily), Timezone: "Mars/Base"}, true},
		"preset without id": {Schedule{Mode: ModePreset, Timezone: "UTC"}, true},
	} {
		if err := ValidateSchedule(tc.schedule); (err != nil) != tc.wantErr {
			t.Errorf("%s: err = %v, wantErr %v", name, err, tc.wantErr)
		}
	}
}

func ptrPreset(p SchedulePreset) *SchedulePreset { return &p }

func TestScheduleCronExpressionTimeDetails(t *testing.T) {
	minute := 30
	hour := 8
	weekday := 1
	monthDay := 15
	badMinute := 60
	badMonthDay := 29
	badWeekday := 7
	negative := -1
	cases := []struct {
		name     string
		schedule Schedule
		want     string
	}{
		{
			"hourly at :30",
			Schedule{Mode: ModePreset, Preset: ptrPreset(PresetHourly), Minute: &minute},
			"30 * * * *",
		},
		{
			"daily at 08:30",
			Schedule{Mode: ModePreset, Preset: ptrPreset(PresetDaily), Minute: &minute, Hour: &hour},
			"30 8 * * *",
		},
		{
			"weekly monday 08:30",
			Schedule{Mode: ModePreset, Preset: ptrPreset(PresetWeekly), Minute: &minute, Hour: &hour, Weekday: &weekday},
			"30 8 * * 1",
		},
		{
			"monthly on the 15th",
			Schedule{Mode: ModePreset, Preset: ptrPreset(PresetMonthly), Minute: &minute, Hour: &hour, MonthDay: &monthDay},
			"30 8 15 * *",
		},
		{
			"monthly defaults to the 1st",
			Schedule{Mode: ModePreset, Preset: ptrPreset(PresetMonthly)},
			"0 0 1 * *",
		},
		{
			"details on cron mode are ignored",
			Schedule{Mode: ModeCron, Cron: ptrString("*/5 * * * *"), Minute: &minute},
			"*/5 * * * *",
		},
	}
	for _, tc := range cases {
		got, err := tc.schedule.CronExpression()
		if err != nil || got != tc.want {
			t.Errorf("%s: got (%q, %v), want %q", tc.name, got, err, tc.want)
		}
	}

	for name, schedule := range map[string]Schedule{
		"minute too large":    {Mode: ModePreset, Preset: ptrPreset(PresetHourly), Minute: &badMinute, Timezone: "UTC"},
		"minute negative":     {Mode: ModePreset, Preset: ptrPreset(PresetHourly), Minute: &negative, Timezone: "UTC"},
		"hour too large":      {Mode: ModePreset, Preset: ptrPreset(PresetDaily), Hour: &badMinute, Timezone: "UTC"},
		"weekday too large":   {Mode: ModePreset, Preset: ptrPreset(PresetWeekly), Weekday: &badWeekday, Timezone: "UTC"},
		"month day too large": {Mode: ModePreset, Preset: ptrPreset(PresetMonthly), MonthDay: &badMonthDay, Timezone: "UTC"},
		"month day zero":      {Mode: ModePreset, Preset: ptrPreset(PresetMonthly), MonthDay: &negative, Timezone: "UTC"},
	} {
		if err := ValidateSchedule(schedule); err == nil {
			t.Errorf("%s: expected a validation error", name)
		}
	}
}

func TestScheduleCronExpressionSeconds(t *testing.T) {
	second := 45
	minute := 30
	hour := 8
	cases := []struct {
		name     string
		schedule Schedule
		want     string
	}{
		{
			"hourly at :30:45",
			Schedule{Mode: ModePreset, Preset: ptrPreset(PresetHourly), Minute: &minute, Second: &second},
			"45 30 * * * *",
		},
		{
			"daily at 08:30:45",
			Schedule{Mode: ModePreset, Preset: ptrPreset(PresetDaily), Minute: &minute, Hour: &hour, Second: &second},
			"45 30 8 * * *",
		},
		{
			"second nil keeps the historical 5-field expression",
			Schedule{Mode: ModePreset, Preset: ptrPreset(PresetDaily), Minute: &minute, Hour: &hour},
			"30 8 * * *",
		},
	}
	for _, tc := range cases {
		got, err := tc.schedule.CronExpression()
		if err != nil || got != tc.want {
			t.Errorf("%s: got (%q, %v), want %q", tc.name, got, err, tc.want)
		}
	}
	// 6 段表达式必须能被 CronParser 解析（调度器直接消费展开结果）。
	for _, expr := range []string{"45 30 * * * *", "45 30 8 * * *", "45 30 8 * * 1", "45 30 8 15 * *"} {
		if _, err := CronParser().Parse(expr); err != nil {
			t.Errorf("parser rejected %q: %v", expr, err)
		}
	}
	if err := ValidateSchedule(Schedule{Mode: ModePreset, Preset: ptrPreset(PresetHourly), Minute: &minute, Second: &second, Timezone: "UTC"}); err != nil {
		t.Errorf("valid seconds rejected: %v", err)
	}
	badSecond := 60
	if err := ValidateSchedule(Schedule{Mode: ModePreset, Preset: ptrPreset(PresetHourly), Second: &badSecond, Timezone: "UTC"}); err == nil {
		t.Error("second 60 should be rejected")
	}
}

func TestValidateScheduleOnce(t *testing.T) {
	at := time.Date(2026, 12, 25, 8, 0, 0, 0, time.UTC)
	if err := ValidateSchedule(Schedule{Mode: ModeOnce, At: &at, Timezone: "UTC"}); err != nil {
		t.Errorf("valid once rejected: %v", err)
	}
	if err := ValidateSchedule(Schedule{Mode: ModeOnce, Timezone: "UTC"}); err == nil {
		t.Error("once without a time should be rejected")
	}
}
