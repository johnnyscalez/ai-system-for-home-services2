"use client"

import { useEffect } from "react"
import { pixelPageView } from "@/lib/funnels/pixel"

// The client's own pixel PageView. Renders nothing; does nothing while the
// funnel has no metaPixelId.
export function FunnelPixel({ pixelId }: { pixelId: string | null }) {
  useEffect(() => {
    pixelPageView(pixelId)
  }, [pixelId])
  return null
}
