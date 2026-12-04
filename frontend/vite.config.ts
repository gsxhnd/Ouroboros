import path from "path"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

// The Go API listens here (`go run ./cmd/ourboros server`); dev and preview
// both forward API traffic to it so the UI never talks to rclone directly.
// 只代理带子路径的 /api/…：精确的 /api 是前端「接口演示」页的路由，
// 要留给 Vite 的 SPA 回退，否则开发时直接打开该页会 404。
const apiProxy = {
  "/api/": { target: "http://127.0.0.1:8080", changeOrigin: true },
  "/health": { target: "http://127.0.0.1:8080", changeOrigin: true },
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
    },
  },
  build: {
    // 主 chunk（外壳 + i18n 资源 + react 等）约 540KB；页面与 d3 已按路由
    // 拆分，警告阈值只对主包生效，调到 600 避免每次构建误报。
    chunkSizeWarningLimit: 600,
  },
  server: {
    host: "127.0.0.1",
    port: 1420,
    strictPort: true,
    proxy: apiProxy,
  },
  preview: {
    host: "127.0.0.1",
    port: 1420,
    proxy: apiProxy,
  },
})
