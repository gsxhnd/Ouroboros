import { lazy, useEffect, type ReactNode } from "react"
import { useTranslation } from "react-i18next"
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from "react-router"

import { AppShell } from "@/layouts/app-shell"
import { TokenGate } from "@/layouts/token-gate"
import { ErrorBoundary } from "@/app/error-boundary"
import { useNavItems } from "@/hooks/use-nav-order"

// 路由级代码分割：每个页面一个 chunk，首屏只带当前页代码。d3 等重组件
// 跟随使用它们的页面（总览、任务）进对应 chunk，不再挤进首屏包。
const ApiPlaygroundPage = lazy(() =>
  import("@/pages/api/api-playground-page").then((m) => ({
    default: m.ApiPlaygroundPage,
  }))
)
const FilesPage = lazy(() =>
  import("@/pages/files/files-page").then((m) => ({ default: m.FilesPage }))
)
const MountsPage = lazy(() =>
  import("@/pages/mounts/mounts-page").then((m) => ({ default: m.MountsPage }))
)
const OverviewPage = lazy(() =>
  import("@/pages/overview/overview-page").then((m) => ({
    default: m.OverviewPage,
  }))
)
const SettingsPage = lazy(() =>
  import("@/pages/settings/settings-page").then((m) => ({
    default: m.SettingsPage,
  }))
)
const StoragesPage = lazy(() =>
  import("@/pages/storages/storages-page").then((m) => ({
    default: m.StoragesPage,
  }))
)
const SyncPage = lazy(() =>
  import("@/pages/sync/sync-page").then((m) => ({ default: m.SyncPage }))
)
const TaskDetailPage = lazy(() =>
  import("@/pages/sync/task-detail-page").then((m) => ({
    default: m.TaskDetailPage,
  }))
)
const AppearanceSection = lazy(() =>
  import("@/pages/settings/appearance-section").then((m) => ({
    default: m.AppearanceSection,
  }))
)
const BinarySection = lazy(() =>
  import("@/pages/settings/binary-section").then((m) => ({
    default: m.BinarySection,
  }))
)
const ConnectionSection = lazy(() =>
  import("@/pages/settings/sections").then((m) => ({
    default: m.ConnectionSection,
  }))
)
const NotificationSection = lazy(() =>
  import("@/pages/settings/notification-section").then((m) => ({
    default: m.NotificationSection,
  }))
)
const NavigationSection = lazy(() =>
  import("@/pages/settings/navigation-section").then((m) => ({
    default: m.NavigationSection,
  }))
)
const RuntimeSection = lazy(() =>
  import("@/pages/settings/sections").then((m) => ({
    default: m.RuntimeSection,
  }))
)

/**
 * 浏览器标签页标题跟随当前路由：从 nav 注册表里按最长路径匹配取名称。
 * 放在 Routes 外的独立组件里，路由切换只重渲染它自己。
 */
function DocumentTitle() {
  const { t } = useTranslation()
  const { pathname } = useLocation()
  const navItems = useNavItems()

  useEffect(() => {
    const match = [...navItems]
      .sort((a, b) => b.path.length - a.path.length)
      .find(
        (item) => pathname === item.path || pathname.startsWith(item.path + "/")
      )
    document.title = match ? `${t(match.labelKey)} · Ourboros` : "Ourboros"
  }, [pathname, t, navItems])

  return null
}

/**
 * 路由内的错误边界：resetKey 用当前路径，出错后导航即可复位；兜底界面
 * 自带“回到首页”，因为出错时整个 Routes 已被替换、侧边栏不可用。
 */
function RoutedErrorBoundary({ children }: { children: ReactNode }) {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const { t } = useTranslation()
  return (
    <ErrorBoundary
      resetKey={pathname}
      fallback={
        <div className="flex min-h-svh flex-col items-center justify-center gap-3 p-6 text-center">
          <p className="max-w-md text-sm text-pretty text-muted-foreground">
            {t("errors.pageLoadFailed")}
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              className="rounded-lg border border-input bg-transparent px-3 py-1.5 text-sm transition-colors hover:bg-input/50"
              onClick={() => navigate("/", { replace: true })}
            >
              {t("nav.overview")}
            </button>
            <button
              type="button"
              className="rounded-lg border border-input bg-transparent px-3 py-1.5 text-sm transition-colors hover:bg-input/50"
              onClick={() => window.location.reload()}
            >
              {t("common.refresh")}
            </button>
          </div>
        </div>
      }
    >
      {children}
    </ErrorBoundary>
  )
}

/**
 * 路由即视图：侧边栏分组与命令面板共用 app/nav.ts 中的路径。
 * 页面全部懒加载，chunk 加载期间的占位在 AppShell 的 Outlet 处。
 * `/` 重定向到概览；设置页内部分为六个子路由。
 */
export function App() {
  return (
    <BrowserRouter>
      <DocumentTitle />
      <RoutedErrorBoundary>
        <Routes>
          <Route element={<AppShell />}>
            <Route index element={<Navigate to="/overview" replace />} />
            <Route path="tasks" element={<SyncPage />} />
            <Route path="tasks/:taskId" element={<TaskDetailPage />} />
            <Route path="files" element={<FilesPage />} />
            <Route path="mounts" element={<MountsPage />} />
            <Route path="storages" element={<StoragesPage />} />
            <Route path="overview" element={<OverviewPage />} />
            <Route path="settings" element={<SettingsPage />}>
              <Route index element={<Navigate to="connection" replace />} />
              <Route path="connection" element={<ConnectionSection />} />
              <Route path="appearance" element={<AppearanceSection />} />
              <Route path="notifications" element={<NotificationSection />} />
              <Route path="navigation" element={<NavigationSection />} />
              <Route path="binary" element={<BinarySection />} />
              <Route path="runtime" element={<RuntimeSection />} />
            </Route>
            <Route path="api" element={<ApiPlaygroundPage />} />
            <Route path="*" element={<Navigate to="/overview" replace />} />
          </Route>
        </Routes>
      </RoutedErrorBoundary>
      <TokenGate />
    </BrowserRouter>
  )
}
