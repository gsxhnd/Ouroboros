import { memo, useCallback, useEffect, useRef, useState, Suspense } from "react"
import { flushSync } from "react-dom"
import { Outlet } from "react-router"
import { useReducedMotion } from "motion/react"
import {
  usePanelRef,
  type Layout,
  type PanelSize,
} from "react-resizable-panels"

import { AppHeader } from "@/layouts/app-header"
import { MobileSidebar } from "@/layouts/mobile-sidebar"
import { Sidebar } from "@/layouts/sidebar"
import { PageTransition } from "@/components/motion/reveal"
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@/components/ui/resizable"
import { Spinner } from "@/components/ui/spinner"
import { startRcloneStatusPolling } from "@/stores/rclone-store"
import { useMediaQuery } from "@/lib/use-media-query"

/**
 * 应用外壳布局：顶栏横跨窗口全宽；下方左侧是侧边栏、右侧是路由主区，
 * 两者在同一个可拖宽面板组里。折叠只把侧栏收到图标宽度，主区不卸载，
 * 避免切折叠时丢掉页面状态。展开宽度记在 localStorage。移动端不渲染
 * 常驻侧栏，由顶栏开关唤出抽屉（MobileSidebar）。
 */
const SIDEBAR_STORAGE_KEY = "ourboros.sidebar"
const SIDEBAR_LAYOUT_KEY = "ourboros.sidebar-layout"
const SIDEBAR_WIDTH_KEY = "ourboros.sidebar-width"
const SIDEBAR_DEFAULT_WIDTH = 232
/** 图标轨宽度：20px 图标 + 两侧留白，再窄图标就顶到边了。 */
const SIDEBAR_COLLAPSED_WIDTH = 56

/** 与 Tailwind 的 md 断点一致：767px 及以下按移动端处理。 */
const MOBILE_QUERY = "(max-width: 767px)"

function readCollapsed() {
  try {
    return localStorage.getItem(SIDEBAR_STORAGE_KEY) === "collapsed"
  } catch {
    return false
  }
}

function readSidebarLayout(): Layout | undefined {
  try {
    const raw = localStorage.getItem(SIDEBAR_LAYOUT_KEY)
    return raw ? (JSON.parse(raw) as Layout) : undefined
  } catch {
    return undefined
  }
}

function readExpandedWidth() {
  try {
    const value = Number(localStorage.getItem(SIDEBAR_WIDTH_KEY))
    if (Number.isFinite(value) && value >= 160 && value <= 420) {
      return value
    }
  } catch {
    // 读不到就用默认宽度。
  }
  return SIDEBAR_DEFAULT_WIDTH
}

function writeStorage(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    // 忽略存储失败；本次会话内布局仍然生效。
  }
}

/** 路由 chunk 加载期间的占位：只替换页面区，外壳保持不动。 */
function PageLoading() {
  return (
    <div className="flex flex-1 items-center justify-center p-6">
      <Spinner className="size-5" />
    </div>
  )
}

/**
 * 页面视口与折叠状态无关：折叠只是改侧栏面板的宽度。memo 隔离后，
 * 折叠动画前后 AppShell 的状态翻转（动画开关、折叠图标）不再连带
 * 整棵页面子树同步重渲染——重内容页面（表格、图表）上那些渲染块
 * 正好砸在动画帧之间，是折叠时画面抖动的主因。路由导航走 context，
 * 能穿透 memo 边界，切页不受影响。懒加载页面的 Suspense 也在这里。
 */
const PageViewport = memo(function PageViewport() {
  return (
    <main className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-muted/40 select-text">
      <PageTransition>
        <Suspense fallback={<PageLoading />}>
          <Outlet />
        </Suspense>
      </PageTransition>
    </main>
  )
})

export function AppShell() {
  useEffect(() => startRcloneStatusPolling(), [])

  const isMobile = useMediaQuery(MOBILE_QUERY)
  const reducedMotion = useReducedMotion()
  const sidebarRef = usePanelRef()
  const groupRef = useRef<HTMLDivElement>(null)
  const collapsedRef = useRef(readCollapsed())
  const expandedWidth = useRef(readExpandedWidth())
  const animateTimer = useRef<number | null>(null)
  // 折叠动画的中间宽度不能写回「展开宽度」，否则松手后会记成 160。
  const suspendWidthSave = useRef(false)
  const [shellStart] = useState(() => {
    const collapsed = readCollapsed()
    return {
      collapsed,
      layout: collapsed ? undefined : readSidebarLayout(),
    }
  })
  const [collapsed, setCollapsed] = useState(shellStart.collapsed)
  const [drawerRequested, setDrawerRequested] = useState(false)
  const [animateSidebar, setAnimateSidebar] = useState(false)
  // 断点切回桌面时丢掉打开请求，避免旋转屏幕后抽屉保持打开。
  if (!isMobile && drawerRequested) {
    setDrawerRequested(false)
  }
  const drawerOpen = isMobile && drawerRequested

  useEffect(
    () => () => {
      if (animateTimer.current !== null) {
        window.clearTimeout(animateTimer.current)
      }
    },
    []
  )

  // defaultSize 小于 minSize 时库会在挂载后才收起；补一次，保证刷新后仍是图标轨。
  useEffect(() => {
    if (shellStart.collapsed) {
      sidebarRef.current?.collapse()
    }
  }, [shellStart.collapsed, sidebarRef])

  const onSidebarResize = useCallback((size: PanelSize) => {
    // 首帧宽度可能是 0，不能当成折叠。
    if (size.inPixels < 1) {
      return
    }
    const next = size.inPixels < 80
    if (!next && !suspendWidthSave.current) {
      const width = Math.round(size.inPixels)
      if (width >= 160) {
        expandedWidth.current = width
        writeStorage(SIDEBAR_WIDTH_KEY, String(width))
      }
    }
    if (collapsedRef.current === next) {
      return
    }
    collapsedRef.current = next
    setCollapsed(next)
    writeStorage(SIDEBAR_STORAGE_KEY, next ? "collapsed" : "expanded")
  }, [])

  const toggleCollapsed = () => {
    const panel = sidebarRef.current
    if (!panel) {
      return
    }
    const shouldExpand = panel.isCollapsed() || collapsedRef.current
    suspendWidthSave.current = true
    if (!reducedMotion) {
      flushSync(() => setAnimateSidebar(true))
      // 先让过渡规则落到 DOM 上，再改宽度，否则没有动画。
      void groupRef.current?.offsetWidth
      if (animateTimer.current !== null) {
        window.clearTimeout(animateTimer.current)
      }
      // 过渡规则先落到 DOM 再改宽度，否则没有动画。data-shell-animate
      // 要活过整条动画链：宽度过渡 280ms，容器查询翻转在约 200ms 处
      // 才发生，之后侧栏内容过渡（淡出、收高）还要再跑 280ms。
      animateTimer.current = window.setTimeout(() => {
        suspendWidthSave.current = false
        setAnimateSidebar(false)
        animateTimer.current = null
      }, 600)
    } else {
      suspendWidthSave.current = false
    }
    if (shouldExpand) {
      panel.expand()
      panel.resize(expandedWidth.current)
      return
    }
    const width = Math.round(panel.getSize().inPixels)
    if (width >= 160) {
      expandedWidth.current = width
      writeStorage(SIDEBAR_WIDTH_KEY, String(width))
    }
    panel.collapse()
  }

  const header = (
    <AppHeader
      sidebarCollapsed={collapsed}
      onToggleSidebar={() =>
        isMobile ? setDrawerRequested(true) : toggleCollapsed()
      }
      mobile={isMobile}
    />
  )

  if (isMobile) {
    return (
      <div className="flex h-svh flex-col bg-background text-foreground select-none">
        {header}
        <div className="relative flex min-h-0 flex-1">
          <PageViewport />
          <MobileSidebar open={drawerOpen} onOpenChange={setDrawerRequested}>
            <Sidebar />
          </MobileSidebar>
        </div>
      </div>
    )
  }

  return (
    <div className="flex h-svh flex-col bg-background text-foreground select-none">
      {header}
      <div className="flex min-h-0 flex-1">
        <ResizablePanelGroup
          orientation="horizontal"
          elementRef={groupRef}
          defaultLayout={shellStart.layout}
          data-shell-animate={animateSidebar ? "" : undefined}
          onLayoutChanged={(layout) => {
            // 折叠宽度不写回展开布局，否则下次展开会回到图标轨。
            if (collapsedRef.current) {
              return
            }
            writeStorage(SIDEBAR_LAYOUT_KEY, JSON.stringify(layout))
          }}
        >
          <ResizablePanel
            id="sidebar"
            panelRef={sidebarRef}
            collapsible
            collapsedSize={SIDEBAR_COLLAPSED_WIDTH}
            defaultSize={
              shellStart.collapsed
                ? SIDEBAR_COLLAPSED_WIDTH
                : SIDEBAR_DEFAULT_WIDTH
            }
            minSize={160}
            maxSize={420}
            groupResizeBehavior="preserve-pixel-size"
            onResize={onSidebarResize}
          >
            <Sidebar collapsed={collapsed} />
          </ResizablePanel>
          <ResizableHandle />
          <ResizablePanel id="main">
            <div className="flex h-full min-h-0 flex-1 flex-col">
              <PageViewport />
            </div>
          </ResizablePanel>
        </ResizablePanelGroup>
      </div>
    </div>
  )
}
