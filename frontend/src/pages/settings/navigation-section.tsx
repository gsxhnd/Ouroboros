import { useState } from "react"
import { useTranslation } from "react-i18next"
import { motion, useReducedMotion } from "motion/react"
import {
  ArrowDownIcon,
  ArrowUpIcon,
  GripVerticalIcon,
  LockKeyholeIcon,
  RotateCcwIcon,
} from "lucide-react"
import { toast } from "sonner"

import { PINNED_NAV_ITEMS } from "@/app/nav"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { useSortableNavItems } from "@/hooks/use-nav-order"
import { useNavOrderStore } from "@/stores/navigation-preferences-store"
import { cn } from "cn"

/**
 * 侧栏排序：拖拽行或用上下按钮调整，改动即时生效。
 * 顺序属于浏览器界面偏好，存 localStorage，与服务端 SettingsDocument 无关。
 */
export function NavigationSection() {
  const { t } = useTranslation()
  const items = useSortableNavItems()
  const move = useNavOrderStore((state) => state.move)
  const moveTo = useNavOrderStore((state) => state.moveTo)
  const reset = useNavOrderStore((state) => state.reset)
  const reduced = useReducedMotion()
  const [dragging, setDragging] = useState<string | null>(null)
  const [over, setOver] = useState<string | null>(null)

  const clearDrag = () => {
    setDragging(null)
    setOver(null)
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("settings.navOrderTitle")}</CardTitle>
        <CardDescription>{t("settings.navOrderDescription")}</CardDescription>
        <CardAction>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              reset()
              toast.success(t("settings.navOrderReset"))
            }}
          >
            <RotateCcwIcon data-icon="inline-start" />
            {t("settings.resetNavOrder")}
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent>
        <ol
          className="flex flex-col gap-1.5"
          aria-label={t("settings.navOrderTitle")}
        >
          {items.map((item, index) => {
            const isDragging = dragging === item.path
            const isOver = over === item.path && !isDragging
            return (
              <li
                key={item.path}
                draggable
                onDragStart={(event) => {
                  event.dataTransfer.effectAllowed = "move"
                  event.dataTransfer.setData("text/plain", item.path)
                  setDragging(item.path)
                }}
                onDragOver={(event) => {
                  event.preventDefault()
                  event.dataTransfer.dropEffect = "move"
                  if (over !== item.path) {
                    setOver(item.path)
                  }
                }}
                onDrop={(event) => {
                  event.preventDefault()
                  const source =
                    event.dataTransfer.getData("text/plain") || dragging
                  if (source) {
                    moveTo(source, item.path)
                  }
                  clearDrag()
                }}
                onDragEnd={clearDrag}
                className="list-none"
              >
                <motion.div
                  layout={!reduced}
                  transition={{ duration: 0.22 }}
                  className={cn(
                    "flex items-center gap-2 rounded-lg border border-transparent bg-muted/40 px-2 py-2 transition-colors hover:border-foreground/10 hover:bg-muted/70",
                    isDragging && "opacity-50",
                    isOver &&
                      "border-primary/40 bg-primary/5 ring-2 ring-primary/15"
                  )}
                >
                  <GripVerticalIcon
                    aria-hidden
                    className="size-4 shrink-0 cursor-grab text-muted-foreground/70 active:cursor-grabbing"
                  />
                  <item.icon
                    aria-hidden
                    className="size-4 shrink-0 text-muted-foreground"
                  />
                  <span className="min-w-0 flex-1 truncate text-sm">
                    {t(item.labelKey)}
                  </span>
                  <span className="hidden rounded-md bg-background px-1.5 py-0.5 text-[10px] leading-none text-muted-foreground ring-1 ring-foreground/10 sm:inline">
                    {t(item.groupLabelKey)}
                  </span>
                  <div className="flex shrink-0 items-center gap-0.5">
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      aria-label={t("settings.moveUp", {
                        name: t(item.labelKey),
                      })}
                      disabled={index === 0}
                      onClick={() => move(item.path, -1)}
                    >
                      <ArrowUpIcon />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      aria-label={t("settings.moveDown", {
                        name: t(item.labelKey),
                      })}
                      disabled={index === items.length - 1}
                      onClick={() => move(item.path, 1)}
                    >
                      <ArrowDownIcon />
                    </Button>
                  </div>
                </motion.div>
              </li>
            )
          })}
        </ol>

        <p className="mt-3 text-xs text-muted-foreground">
          {t("settings.navOrderHint")}
        </p>

        {PINNED_NAV_ITEMS.map((item) => (
          <div
            key={item.path}
            className="mt-2 flex items-center gap-2 rounded-lg bg-muted/40 px-3 py-2 text-xs text-muted-foreground"
          >
            <LockKeyholeIcon aria-hidden className="size-3.5 shrink-0" />
            <span className="font-medium text-foreground">
              {t(item.labelKey)}
            </span>
            <span>{t("settings.pinnedBottom")}</span>
          </div>
        ))}
      </CardContent>
    </Card>
  )
}
