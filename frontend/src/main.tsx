import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { LazyMotion, MotionConfig } from "motion/react"

import "./index.css"
import { setupI18n } from "@/i18n"
import { App } from "@/app/app"
import { ThemeProvider } from "@/app/providers/theme-provider"
import { Toaster } from "@/components/ui/sonner"

// 两份必须先到的东西并行拉取：i18n 语言包（否则首屏闪一屏原始 key）和
// motion 的 feature 包（否则首屏入场动画被跳过）。
const motionFeatures = import("@/lib/motion-features").then((m) => m.default)

void Promise.all([setupI18n(), motionFeatures]).then(([, features]) => {
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      {/*
        LazyMotion + m：只加载用到的 feature，不把整个 motion 运行时打进主包。
        MotionConfig reducedMotion="user"：兜底接管所有漏写 useReducedMotion
        的动效组件——它只禁 transform / layout，opacity 仍然会动，正好是
        这里想要的行为（状态变化仍然看得见，只是不再位移）。
      */}
      <LazyMotion features={features}>
        <MotionConfig reducedMotion="user">
          <ThemeProvider>
            <App />
            <Toaster />
          </ThemeProvider>
        </MotionConfig>
      </LazyMotion>
    </StrictMode>
  )
})
