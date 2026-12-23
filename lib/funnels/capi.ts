import { createHash } from "crypto"
import type { FunnelConfig } from "./types"

// The client's conversions, sent server-side through Meta's Conversions API, so
// they still count when a browser blocks the pixel:
//   Lead      the quiz was submitted (same event_id as the browser's Lead)
//   Schedule  a measure was booked: on the thank-you calendar (same event_id
//             as the browser's Schedule) or by the assistant over text or on a
//             call, where there is no browser at all.
// Needs the funnel's pixel id and an access token from the client's Events
// Manager (Settings → Conversions API → Generate access token), stored in the
// env var the config names. Missing either: skipped.

const GRAPH = "https://graph.facebook.com/v21.0"
const sha = (v: string) => createHash("sha256").update(v.trim().toLowerCase()).digest("hex")

/** What the browser told us when the quiz was submitted, kept on the lead
    (leads.metadata.meta_match) so a booking made later, away from the page,
    still matches the same person and ad click. */
export type MetaMatch = { fbp?: string; fbc?: string; ip?: string; ua?: string; url?: string }

type CapiEvent = {
  eventName: "Lead" | "Schedule"
  eventId: string
  /** "website" needs a user agent; without a browser it is "system_generated". */
  actionSource: "website" | "system_generated"
  phoneE164?: string | null
  email?: string | null
  firstName?: string | null
  lastName?: string | null
  zip?: string | null
  ip?: string | null
  userAgent?: string | null
  fbp?: string
  fbc?: string
  sourceUrl?: string
  testEventCode?: string
  /** When it really happened, if not now (Meta accepts up to 7 days back). */
  eventTime?: Date
}

function capiToken(funnel: FunnelConfig): string | undefined {
  const raw = funnel.metaCapiTokenEnv ? process.env[funnel.metaCapiTokenEnv]?.trim() : undefined
  // The Railway variable starts as the placeholder PASTE_TOKEN_HERE until the real token is pasted in.
  return raw && !/^PASTE/i.test(raw) ? raw : undefined
}

async function sendCapiEvent(funnel: FunnelConfig, ev: CapiEvent): Promise<boolean> {
  const token = capiToken(funnel)
  if (!funnel.metaPixelId || !token) return false
  const user_data: Record<string, unknown> = { country: [sha("us")] }
  const phone = (ev.phoneE164 ?? "").replace(/\D/g, "")
  if (phone) user_data.ph = [sha(phone)]
  if (ev.firstName?.trim()) user_data.fn = [sha(ev.firstName)]
  if (ev.lastName?.trim()) user_data.ln = [sha(ev.lastName)]
  if (ev.email?.trim()) user_data.em = [sha(ev.email)]
  const zip = (ev.zip ?? "").trim().slice(0, 5)
  if (zip) user_data.zp = [sha(zip)]
  if (ev.ip) user_data.client_ip_address = ev.ip
  if (ev.userAgent) user_data.client_user_agent = ev.userAgent
  if (ev.fbp) user_data.fbp = ev.fbp
  if (ev.fbc) user_data.fbc = ev.fbc
  const body: Record<string, unknown> = {
    ...(ev.testEventCode ? { test_event_code: ev.testEventCode } : {}),
    data: [
      {
        event_name: ev.eventName,
        event_time: Math.floor((ev.eventTime?.getTime() ?? Date.now()) / 1000),
        event_id: ev.eventId,
        action_source: ev.actionSource,
        ...(ev.sourceUrl ? { event_source_url: ev.sourceUrl } : {}),
        user_data,
      },
    ],
  }
  const tag = `[funnel ${funnel.slug}] CAPI ${ev.eventName}`
  try {
    const res = await fetch(`${GRAPH}/${funnel.metaPixelId}/events?access_token=${encodeURIComponent(token)}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
    })
    if (res.ok) {
      console.log(`${tag} sent${ev.testEventCode ? " (test)" : ""} ${ev.eventId}`)
      return true
    }
    console.error(`${tag} failed`, res.status, await res.text().catch(() => ""))
  } catch (e) {
    console.error(`${tag} unreachable`, e)
  }
  return false
}

export async function sendCapiLead(
  funnel: FunnelConfig,
  lead: {
    eventId: string
    phoneE164: string
    email?: string
    firstName: string
    zip?: string
    ip?: string | null
    userAgent?: string | null
    fbp?: string
    fbc?: string
    sourceUrl?: string
    /** Events Manager → Test events code (TEST12345): the server event then
        shows in that tab instead of counting. Only for testing. */
    testEventCode?: string
  },
): Promise<void> {
  await sendCapiEvent(funnel, { eventName: "Lead", actionSource: "website", ...lead })
}

/** One Schedule per appointment, whoever booked it: the page and the server
    both use this id, and Meta keeps one. */
export const scheduleEventId = (appointmentId: string) => `schedule_${appointmentId}`

/** A measure was booked for this lead: tell the client's pixel. Call it only
    for a NEW appointment (never a move, a repeat or an adopted booking).
    `browser` is the live request when the homeowner booked on the page; without
    it the match data saved with the lead is used. Does nothing for a company
    with no funnel pixel, and never throws. */
export async function sendScheduleForBooking(
  companyId: string,
  leadId: string,
  appointmentId: string,
  browser?: MetaMatch & { testEventCode?: string; eventTime?: Date },
): Promise<string | null> {
  try {
    const { funnelForCompany } = await import("./index")
    const funnel = funnelForCompany(companyId)
    if (!funnel?.metaPixelId || !capiToken(funnel)) return null
    const { createServiceRoleClient } = await import("@/lib/supabase-server")
    const { data: lead } = await createServiceRoleClient()
      .from("leads").select("phone, email, first_name, last_name, zip, metadata")
      .eq("id", leadId).eq("company_id", companyId).maybeSingle()
    if (!lead) return null
    const saved = ((lead.metadata as Record<string, unknown> | null)?.meta_match ?? {}) as MetaMatch
    const m: MetaMatch = {
      fbp: browser?.fbp || saved.fbp,
      fbc: browser?.fbc || saved.fbc,
      ip: browser?.ip || saved.ip,
      ua: browser?.ua || saved.ua,
      url: browser?.url || saved.url,
    }
    const eventId = scheduleEventId(appointmentId)
    const ok = await sendCapiEvent(funnel, {
      eventName: "Schedule",
      eventId,
      // The booking belongs to the visit that started on the client's page, so
      // it is reported there whenever we know that browser. A lead who never
      // touched the page (a call, a Meta form) has none.
      actionSource: m.ua ? "website" : "system_generated",
      phoneE164: lead.phone as string | null,
      email: lead.email as string | null,
      firstName: lead.first_name as string | null,
      lastName: lead.last_name as string | null,
      zip: lead.zip as string | null,
      ip: m.ip,
      userAgent: m.ua,
      fbp: m.fbp,
      fbc: m.fbc,
      sourceUrl: m.ua ? m.url || `https://${funnel.domains[0]}/` : undefined,
      testEventCode: browser?.testEventCode,
      eventTime: browser?.eventTime,
    })
    return ok ? eventId : null
  } catch (e) {
    console.error("[capi] Schedule for booking failed", e)
    return null
  }
}
