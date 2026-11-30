import type { ReactNode } from "react"

import { Card, CardContent } from "@/components/ui/card"

/** 存储等「一行一条」的列表表面：一张卡片，行与行之间用分隔线切开。 */
export function StackedList({ children }: { children: ReactNode }) {
  return (
    <Card className="py-0">
      <CardContent className="divide-y p-0">{children}</CardContent>
    </Card>
  )
}
