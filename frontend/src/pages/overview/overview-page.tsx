import { useTranslation } from "react-i18next"

import { PageContainer, PageHeader } from "@/components/common/page-header"
import { ActivityCard } from "@/components/overview/activity-card"
import { LiveTransferCard } from "@/components/overview/live-transfer-card"
import { Reveal } from "@/components/motion/reveal"
import { StatusFlowCard } from "@/components/overview/status-flow-card"
import { PulseSkeleton } from "@/components/common/skeletons"
import { useOverviewPulse } from "@/hooks/use-overview-pulse"
import { useRcloneStore } from "@/stores/rclone-store"
import { useSyncStore } from "@/stores/sync-store"

/**
 * 概览页：同步链路画布、实时吞吐与工作区脉搏。
 * rclone 的状态与连接详情已移到顶栏状态芯片（点开可启停与查看六项信息），
 * 二进制的扫描、下载与切换仍在 设置 → rclone 二进制。
 * 整页卡片按固定节奏错峰入场。
 */
export function OverviewPage() {
  const { t } = useTranslation()
  const status = useRcloneStore((state) => state.status)
  const pulse = useOverviewPulse()
  const stopJob = useSyncStore((state) => state.stopJob)

  return (
    <PageContainer className="overview-page-bg">
      <Reveal from="up" distance={8}>
        <PageHeader
          title={t("nav.overview")}
          description={t("nav.overviewHint")}
        />
      </Reveal>

      <Reveal from="up" distance={16} delay={0.06} className="min-w-0">
        <StatusFlowCard
          status={status}
          pulse={pulse}
          onStopJob={(jobId) => void stopJob(jobId).catch(() => undefined)}
        />
      </Reveal>

      <Reveal
        from="up"
        distance={16}
        delay={0.14}
        className="grid min-w-0 gap-3 lg:grid-cols-[minmax(0,1fr)_17.5rem]"
      >
        <LiveTransferCard jobs={pulse?.jobs ?? []} />
        {pulse ? (
          <ActivityCard pulse={pulse} />
        ) : (
          <PulseSkeleton label={t("overview.pulseLoading")} />
        )}
      </Reveal>
    </PageContainer>
  )
}
