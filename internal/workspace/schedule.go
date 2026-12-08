package workspace

import (
	"encoding/json"
	"fmt"
	"time"

	"github.com/gsxhnd/ourboros/internal/core"
	"github.com/robfig/cron/v3"
)

// preset 时间细节的取值边界。月内日期限制在 1-28：五字段 cron 没有
// 「月末」语义，29-31 在小月会静默跳过，直接不允许选更可预期。
const (
	maxScheduleSecond   = 59
	maxScheduleMinute   = 59
	maxScheduleHour     = 23
	maxScheduleWeekday  = 6
	maxScheduleMonthDay = 28
)

// scheduleField 是一个 preset 时间细节字段的名字与取值范围，用于统一校验。
type scheduleField struct {
	name  string
	value *int
	min   int
	max   int
}

func scheduleFields(s Schedule) []scheduleField {
	return []scheduleField{
		{"second", s.Second, 0, maxScheduleSecond},
		{"minute", s.Minute, 0, maxScheduleMinute},
		{"hour", s.Hour, 0, maxScheduleHour},
		{"weekday", s.Weekday, 0, maxScheduleWeekday},
		{"month_day", s.MonthDay, 1, maxScheduleMonthDay},
	}
}

func ValidateSchedule(schedule Schedule) error {
	if _, err := time.LoadLocation(schedule.Timezone); err != nil {
		return core.InvalidRequest("invalid timezone " + schedule.Timezone)
	}
	for _, field := range scheduleFields(schedule) {
		if field.value == nil {
			continue
		}
		if *field.value < field.min || *field.value > field.max {
			return core.InvalidRequest(fmt.Sprintf(
				"schedule %s must be between %d and %d", field.name, field.min, field.max))
		}
	}
	if schedule.Mode == ModeOnce {
		if schedule.At == nil {
			return core.InvalidRequest("once schedule requires a time")
		}
		return nil
	}
	expression, err := schedule.CronExpression()
	if err != nil {
		return err
	}
	if schedule.Mode == ModeCron {
		if _, err := CronParser().Parse(expression); err != nil {
			return core.InvalidRequest("invalid cron expression: " + err.Error())
		}
	}
	return nil
}

// derefInt 返回指针指向的值；nil 时用 preset 的历史默认值，保证旧文档
// （没有时间细节字段）展开出的表达式与之前完全一致。
func derefInt(value *int, fallback int) int {
	if value == nil {
		return fallback
	}
	return *value
}

// CronExpression returns the five-field cron expression a schedule runs on.
// Presets expand to a fixed expression using their optional time detail
// fields (minute/hour/weekday/month_day), falling back to the historical
// defaults when unset; cron mode returns the user's text unparsed
// (ValidateSchedule checks its syntax).
func (s Schedule) CronExpression() (string, error) {
	second := derefInt(s.Second, 0)
	minute := derefInt(s.Minute, 0)
	hour := derefInt(s.Hour, 0)
	// Second 未设置时保持历史 5 段表达式，保证旧文档展开结果逐字符一致；
	// 显式设置秒时输出 6 段（CronParser 用 SecondOptional，两种都能解析）。
	secondsPrefix := func() string {
		if s.Second == nil {
			return ""
		}
		return fmt.Sprintf("%d ", second)
	}
	switch s.Mode {
	case ModePreset:
		if s.Preset == nil {
			return "", core.InvalidRequest("preset schedule requires a preset")
		}
		switch *s.Preset {
		case PresetHourly:
			return fmt.Sprintf("%s%d * * * *", secondsPrefix(), minute), nil
		case PresetWeekly:
			return fmt.Sprintf("%s%d %d * * %d", secondsPrefix(), minute, hour, derefInt(s.Weekday, 0)), nil
		case PresetMonthly:
			return fmt.Sprintf("%s%d %d %d * *", secondsPrefix(), minute, hour, derefInt(s.MonthDay, 1)), nil
		case PresetDaily:
			return fmt.Sprintf("%s%d %d * * *", secondsPrefix(), minute, hour), nil
		default:
			return "0 0 * * *", nil
		}
	case ModeCron:
		if s.Cron == nil || *s.Cron == "" {
			return "", core.InvalidRequest("cron schedule requires a cron expression")
		}
		return *s.Cron, nil
	case ModeOnce:
		return "", core.InvalidRequest("once schedule does not use a cron expression")
	default:
		return "", core.InvalidRequest("invalid schedule mode")
	}
}

func CronParser() cron.Parser {
	// SecondOptional：5 段（历史文档）与 6 段（带秒）表达式都能解析。
	return cron.NewParser(cron.SecondOptional | cron.Minute | cron.Hour | cron.Dom | cron.Month | cron.Dow)
}

// NextAt returns the next occurrence of the schedule at or after from.
// A one-shot schedule returns its absolute instant even when it is already
// past: callers use that to catch up an enabled once schedule that the
// scheduler has not recorded yet. A disabled schedule returns nil.
func (s Schedule) NextAt(from time.Time) (*time.Time, error) {
	if !s.Enabled {
		return nil, nil
	}
	if s.Mode == ModeOnce {
		if s.At == nil {
			return nil, core.InvalidRequest("once schedule requires a time")
		}
		at := s.At.UTC()
		return &at, nil
	}
	expression, err := s.CronExpression()
	if err != nil {
		return nil, err
	}
	parsed, err := CronParser().Parse(expression)
	if err != nil {
		return nil, core.InvalidRequest("invalid cron expression: " + err.Error())
	}
	location, err := time.LoadLocation(s.Timezone)
	if err != nil {
		return nil, core.InvalidRequest("invalid timezone " + s.Timezone)
	}
	next := parsed.Next(from.In(location)).UTC()
	return &next, nil
}

type Schedule struct {
	Mode   ScheduleMode    `json:"mode"`
	Preset *SchedulePreset `json:"preset,omitempty"`
	Cron   *string         `json:"cron,omitempty"`
	// preset 的时间细节，均可选；nil 表示用上面的历史默认值。
	// second/minute 对 hourly 生效，其余对 daily/weekly/monthly 生效。
	Second   *int `json:"second,omitempty"`
	Minute   *int `json:"minute,omitempty"`
	Hour     *int `json:"hour,omitempty"`
	Weekday  *int `json:"weekday,omitempty"`
	MonthDay *int `json:"month_day,omitempty"`
	// once 模式的执行时刻（绝对时间，RFC3339）；触发一次后调度器停用计划。
	At       *time.Time `json:"at,omitempty"`
	Timezone string     `json:"timezone"`
	Enabled  bool       `json:"enabled"`
}

func (s *Schedule) UnmarshalJSON(data []byte) error {
	type alias Schedule
	var raw alias
	if err := json.Unmarshal(data, &raw); err != nil {
		return err
	}
	*s = Schedule(raw)
	if s.Timezone == "" {
		s.Timezone = "UTC"
	}
	return nil
}

func DisabledSchedule() Schedule {
	preset := PresetDaily
	return Schedule{Mode: ModePreset, Preset: &preset, Timezone: "UTC", Enabled: false}
}

type ScheduleMode string

const (
	ModePreset ScheduleMode = "preset"
	ModeOnce   ScheduleMode = "once"
	ModeCron   ScheduleMode = "cron"
)

type SchedulePreset string

const (
	PresetHourly  SchedulePreset = "hourly"
	PresetDaily   SchedulePreset = "daily"
	PresetWeekly  SchedulePreset = "weekly"
	PresetMonthly SchedulePreset = "monthly"
)
