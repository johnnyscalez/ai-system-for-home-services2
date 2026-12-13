import { FUNNEL_ROOT_DOMAIN, type FunnelConfig } from "./types"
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

/** True for inhomeestimate.com and any of its subdomains. */
export function isFunnelRootHost(host: string): boolean {
  const h = host.toLowerCase().replace(/:\d+$/, "")
  return h === FUNNEL_ROOT_DOMAIN || h.endsWith(`.${FUNNEL_ROOT_DOMAIN}`)
}

/** The funnel built for this company, if it has one. */
export function funnelForCompany(companyId: string): FunnelConfig | null {
  return Object.values(FUNNELS).find((f) => f.companyId === companyId) ?? null
}

export function funnelSlugs(): string[] {
  return Object.keys(FUNNELS)
}

export type { FunnelConfig, QuizStep, QuizOption } from "./types"
export { FUNNEL_ROOT_DOMAIN } from "./types"
