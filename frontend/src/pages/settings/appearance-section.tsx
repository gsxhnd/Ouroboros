import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"
import {
  CheckIcon,
  MonitorIcon,
  MoonIcon,
  RotateCcwIcon,
  SunIcon,
} from "lucide-react"
import { toast } from "sonner"

import {
  ACCENTS,
  APPEARANCE_DEFAULTS,
  DENSITIES,
  RADII,
  useTheme,
  type Accent,
  type Theme,
} from "@/app/providers/theme-provider"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Separator } from "@/components/ui/separator"
import { cn } from "cn"

/**
 * 外观：明暗模式、主题色、圆角与密度。全部是浏览器界面偏好，存 localStorage，
 * 与服务端 SettingsDocument 无关（和侧边栏顺序一样）。
 *
 * 选项用原生 radio：方向键切换、读屏播报都是浏览器自带行为，外观画在相邻的
 * span 上（peer-* 变体），不另外造一套 roving tabindex。
 */
function OptionGroup({
  label,
  name,
  className,
  children,
}: {
  label: string
  name: string
  className: string
  children: ReactNode
}) {
  return (
    <div className="flex flex-col gap-2">
      <span id={`${name}-label`} className="text-sm font-medium">
        {label}
      </span>
      <div
        role="radiogroup"
        aria-labelledby={`${name}-label`}
        className={className}
      >
        {children}
      </div>
    </div>
  )
}

function Option<T extends string>({
  name,
  value,
  checked,
  onChange,
  children,
}: {
  name: string
  value: T
  checked: boolean
  onChange: (value: T) => void
  children: ReactNode
}) {
  return (
    <label className="relative cursor-pointer">
      <input
        type="radio"
        name={name}
        value={value}
        checked={checked}
        onChange={() => onChange(value)}
        className="peer sr-only"
      />
      <span
        className={cn(
          "flex h-9 items-center justify-center gap-2 rounded-lg border border-border bg-background px-1 text-sm whitespace-nowrap text-muted-foreground transition-colors sm:px-3",
          "hover:bg-muted/60 hover:text-foreground",
          "peer-checked:border-primary peer-checked:bg-primary/5 peer-checked:font-medium peer-checked:text-foreground",
          "peer-focus-visible:ring-3 peer-focus-visible:ring-ring/50"
        )}
      >
        {children}
      </span>
    </label>
  )
}

/** 主题色块：颜色来自 index.css 里同一组 [data-accent] 参数，不是另抄一份色值。 */
function Swatch({
  accent,
  label,
  checked,
  onChange,
}: {
  accent: Accent
  label: string
  checked: boolean
  onChange: (accent: Accent) => void
}) {
  return (
    <label className="relative flex cursor-pointer flex-col items-center gap-1.5">
      <input
        type="radio"
        name="appearance-accent"
        value={accent}
        checked={checked}
        onChange={() => onChange(accent)}
        className="peer sr-only"
      />
      <span
        data-accent={accent}
        className={cn(
          "flex size-7 items-center justify-center rounded-full bg-(--swatch) text-(--swatch-on) ring-offset-2 ring-offset-background transition-shadow",
          "peer-checked:ring-2 peer-checked:ring-ring peer-focus-visible:ring-3",
          // 选中态除了描边再给一个对勾，不只靠颜色区分。
          "peer-checked:[&>svg]:opacity-100"
        )}
      >
        <CheckIcon className="size-4 opacity-0 transition-opacity" />
      </span>
      <span className="text-xs text-muted-foreground peer-checked:text-foreground">
        {label}
      </span>
    </label>
  )
}

export function AppearanceSection() {
  const { t } = useTranslation()
  const {
    theme,
    setTheme,
    accent,
    setAccent,
    radius,
    setRadius,
    density,
    setDensity,
  } = useTheme()
  const isDefault =
    theme === APPEARANCE_DEFAULTS.theme &&
    accent === APPEARANCE_DEFAULTS.accent &&
    radius === APPEARANCE_DEFAULTS.radius &&
    density === APPEARANCE_DEFAULTS.density

  const reset = () => {
    setTheme(APPEARANCE_DEFAULTS.theme)
    setAccent(APPEARANCE_DEFAULTS.accent)
    setRadius(APPEARANCE_DEFAULTS.radius)
    setDensity(APPEARANCE_DEFAULTS.density)
    toast.success(t("settings.appearanceReset"))
  }

  const modes: { value: Theme; label: string; icon: ReactNode }[] = [
    { value: "light", label: t("settings.themeLight"), icon: <SunIcon /> },
    { value: "dark", label: t("settings.themeDark"), icon: <MoonIcon /> },
    {
      value: "system",
      label: t("settings.themeSystem"),
      icon: <MonitorIcon />,
    },
  ]

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("settings.appearanceTitle")}</CardTitle>
        <CardDescription>{t("settings.appearanceDescription")}</CardDescription>
        <CardAction>
          <Button
            variant="outline"
            size="sm"
            disabled={isDefault}
            onClick={reset}
          >
            <RotateCcwIcon data-icon="inline-start" />
            {t("settings.resetAppearance")}
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        <OptionGroup
          label={t("settings.themeMode")}
          name="appearance-theme"
          className="grid grid-cols-3 gap-2 sm:inline-flex"
        >
          {modes.map((mode) => (
            <Option
              key={mode.value}
              name="appearance-theme"
              value={mode.value}
              checked={theme === mode.value}
              onChange={setTheme}
            >
              {mode.icon}
              {mode.label}
            </Option>
          ))}
        </OptionGroup>

        <Separator />

        <OptionGroup
          label={t("settings.accentColor")}
          name="appearance-accent"
          className="flex flex-wrap gap-x-4 gap-y-3"
        >
          {ACCENTS.map((value) => (
            <Swatch
              key={value}
              accent={value}
              label={t(`settings.accent.${value}`)}
              checked={accent === value}
              onChange={setAccent}
            />
          ))}
        </OptionGroup>

        <Separator />

        <OptionGroup
          label={t("settings.radius")}
          name="appearance-radius"
          className="grid grid-cols-3 gap-2 sm:inline-flex"
        >
          {RADII.map((value) => (
            <Option
              key={value}
              name="appearance-radius"
              value={value}
              checked={radius === value}
              onChange={setRadius}
            >
              {t(`settings.radiusOptions.${value}`)}
            </Option>
          ))}
        </OptionGroup>

        <OptionGroup
          label={t("settings.density")}
          name="appearance-density"
          className="grid grid-cols-2 gap-2 sm:inline-flex"
        >
          {DENSITIES.map((value) => (
            <Option
              key={value}
              name="appearance-density"
              value={value}
              checked={density === value}
              onChange={setDensity}
            >
              {t(`settings.densityOptions.${value}`)}
            </Option>
          ))}
        </OptionGroup>
      </CardContent>
    </Card>
  )
}
