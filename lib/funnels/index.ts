import type { FunnelConfig } from "./types"
import { superiorFloorCare } from "./superior-floor-care"

const FUNNELS: Record<string, FunnelConfig> = {
  [superiorFloorCare.slug]: superiorFloorCare,
}

export function getFunnel(slug: string): FunnelConfig | null {
  return FUNNELS[slug] ?? null
}

export function funnelSlugs(): string[] {
  return Object.keys(FUNNELS)
}

export type { FunnelConfig, QuizStep, QuizOption } from "./types"
