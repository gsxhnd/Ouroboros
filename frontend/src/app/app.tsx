import { BrowserRouter, Navigate, Route, Routes } from "react-router"

import { AppShell } from "@/layouts/app-shell"
import { TokenGate } from "@/layouts/token-gate"
import { ConnectionSection, RuntimeSection } from "@/pages/settings/sections"
import { NotificationSection } from "@/pages/settings/notification-section"
import { BinarySection } from "@/pages/settings/binary-section"
import { ApiPlaygroundPage } from "@/pages/api/api-playground-page"
import { FilesPage } from "@/pages/files/files-page"
import { MountsPage } from "@/pages/mounts/mounts-page"
import { OverviewPage } from "@/pages/overview/overview-page"
import { SettingsPage } from "@/pages/settings/settings-page"
import { StoragesPage } from "@/pages/storages/storages-page"
import { SyncPage } from "@/pages/sync/sync-page"
import { TaskDetailPage } from "@/pages/sync/task-detail-page"

/**
 * 路由即视图：侧边栏分组与命令面板共用 app/nav.ts 中的路径。
 * `/` 重定向到任务首页；设置页内部分为三个子路由。
 */
export function App() {
  return (
    <>
      <BrowserRouter>
        <Routes>
          <Route element={<AppShell />}>
            <Route index element={<Navigate to="/tasks" replace />} />
            <Route path="tasks" element={<SyncPage />} />
            <Route path="tasks/:taskId" element={<TaskDetailPage />} />
            <Route path="files" element={<FilesPage />} />
            <Route path="mounts" element={<MountsPage />} />
            <Route path="storages" element={<StoragesPage />} />
            <Route path="overview" element={<OverviewPage />} />
            <Route path="settings" element={<SettingsPage />}>
              <Route index element={<Navigate to="connection" replace />} />
              <Route path="connection" element={<ConnectionSection />} />
              <Route path="notifications" element={<NotificationSection />} />
              <Route path="binary" element={<BinarySection />} />
              <Route path="runtime" element={<RuntimeSection />} />
            </Route>
            <Route path="api" element={<ApiPlaygroundPage />} />
            <Route path="*" element={<Navigate to="/tasks" replace />} />
          </Route>
        </Routes>
      </BrowserRouter>
      <TokenGate />
    </>
  )
}
