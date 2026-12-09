import { createHash } from "crypto"
import type { FunnelConfig } from "./types"

// The client's Lead, sent server-side through Meta's Conversions API, so leads
// still count when a browser blocks the pixel. Same event_id as the browser's
// Lead, so Meta keeps one. Needs the funnel's pixel id and an access token from
// the client's Events Manager (Settings → Conversions API → Generate access
// token), stored in the env var the config names. Missing either: skipped.

const GRAPH = "https://graph.facebook.com/v21.0"
const sha = (v: string) => createHash("sha256").update(v.trim().toLowerCase()).digest("hex")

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
  const raw = funnel.metaCapiTokenEnv ? process.env[funnel.metaCapiTokenEnv]?.trim() : undefined
  // The Railway variable starts as the placeholder PASTE_TOKEN_HERE until the real token is pasted in.
  const token = raw && !/^PASTE/i.test(raw) ? raw : undefined
  if (!funnel.metaPixelId || !token) return
  const user_data: Record<string, unknown> = {
    ph: [sha(lead.phoneE164.replace(/\D/g, ""))],
    fn: [sha(lead.firstName)],
    country: [sha("us")],
  }
  if (lead.email) user_data.em = [sha(lead.email)]
  if (lead.zip) user_data.zp = [sha(lead.zip)]
  if (lead.ip) user_data.client_ip_address = lead.ip
  if (lead.userAgent) user_data.client_user_agent = lead.userAgent
  if (lead.fbp) user_data.fbp = lead.fbp
  if (lead.fbc) user_data.fbc = lead.fbc
  const body: Record<string, unknown> = {
    ...(lead.testEventCode ? { test_event_code: lead.testEventCode } : {}),
    data: [
      {
        event_name: "Lead",
        event_time: Math.floor(Date.now() / 1000),
        event_id: lead.eventId,
        action_source: "website",
        event_source_url: lead.sourceUrl,
        user_data,
      },
    ],
  }
  try {
    const res = await fetch(`${GRAPH}/${funnel.metaPixelId}/events?access_token=${encodeURIComponent(token)}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
    })
    if (res.ok) console.log(`[funnel ${funnel.slug}] CAPI Lead sent${lead.testEventCode ? " (test)" : ""}`)
    else console.error(`[funnel ${funnel.slug}] CAPI Lead failed`, res.status, await res.text().catch(() => ""))
  } catch (e) {
    console.error(`[funnel ${funnel.slug}] CAPI Lead unreachable`, e)
  }
}
