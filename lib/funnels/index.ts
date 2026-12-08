import type { FunnelConfig } from "./types"
import { superiorFloorCare } from "./superior-floor-care"

const FUNNELS: Record<string, FunnelConfig> = {
  [superiorFloorCare.slug]: superiorFloorCare,
}

export function getFunnel(slug: string): FunnelConfig | null {
  return FUNNELS[slug] ?? null
}

/** The funnel whose client domain is `host` (e.g. "floors.theirdomain.com"), if any. */
export function funnelForHost(host: string): FunnelConfig | null {
  const h = host.toLowerCase().replace(/:\d+$/, "")
  return Object.values(FUNNELS).find((f) => f.domains.includes(h)) ?? null
}

export function funnelSlugs(): string[] {
  return Object.keys(FUNNELS)
}

export type { FunnelConfig, QuizStep, QuizOption } from "./types"
