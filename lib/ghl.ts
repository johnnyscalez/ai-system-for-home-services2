import { createServiceRoleClient } from "@/lib/supabase-server"

// ─────────────────────────────────────────────────────────────────────────────
// GoHighLevel as an SMS transport.
//
// Why this exists: a contractor who already runs GHL has an A2P-10DLC or
// toll-free-verified number with established carrier reputation. Sending their
// AI conversations from a brand-new Twilio number would throw that away and
// start fresh with the carriers. So when a company has a GHL connection, the
// agent talks through their number, and every message lands in the same GHL
// conversation thread their team already watches.
//
// GHL chooses the sending number itself from the location's default — the API
// takes no "from" parameter. Verified live against the Conversations API.
//
// UPDATE 2026-12-10: SHARED LOCATION. A client can run on FieldBuilt's own
// A2P-registered GHL location (temporary, until their own registration is
// approved), with its own number bought in that location. The location's
// DEFAULT number belongs to FieldBuilt's sales agent, so a client's texts
// must name their number explicitly: `fromNumber` = the connection's
// sending_number. Every contact created for a client is tagged
// `client-<company name>` so the GHL reply workflow can be scoped to that
// client, and FieldBuilt's own sales agent (scoped to its funnel tag) never
// touches those contacts.
// ─────────────────────────────────────────────────────────────────────────────

const GHL_BASE = "https://services.leadconnectorhq.com"

export type GhlConnection = {
  company_id: string
  api_key: string
  location_id: string
  sending_number: string | null
  /** Tag put on every GHL contact this company's leads create; null for FieldBuilt's own sales tenant. */
  contact_tag: string | null
}

/** "Superior floor care" → "client-superior-floor-care". */
export function clientContactTag(companyName: string): string {
  const slug = companyName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
  return `client-${slug || "unnamed"}`
}

export async function getGhlConnection(companyId: string): Promise<GhlConnection | null> {
  // Local simulation (same switch as lib/twilio.ts): a company on GoHighLevel
  // sends through GHL BEFORE the Twilio dry run is ever reached, so a simulated
  // conversation texted from the client's real number. With the switch on there
  // is no GHL connection; every send falls to the Twilio path, which only logs.
  if (process.env.SMS_DRY_RUN === "true") return null
  const db = createServiceRoleClient()
  const { data } = await db
    .from("ghl_connections")
    .select("company_id, api_key, location_id, sending_number")
    .eq("company_id", companyId)
    .eq("is_active", true)
    .maybeSingle()
  if (!data) return null
  const { data: company } = await db
    .from("companies").select("name, service_type").eq("id", companyId).maybeSingle()
  const contact_tag =
    company && company.service_type !== "fieldbuilt_sales" && company.name
      ? clientContactTag(company.name as string)
      : null
  return { ...(data as Omit<GhlConnection, "contact_tag">), contact_tag }
}

/** Add tags to an existing GHL contact. Best-effort. */
async function addGhlContactTags(conn: GhlConnection, contactId: string, tags: string[]): Promise<void> {
  try {
    const res = await fetch(`${GHL_BASE}/contacts/${contactId}/tags`, {
      method: "POST",
      headers: headers(conn, "2021-07-28"),
      body: JSON.stringify({ tags }),
    })
    if (!res.ok) console.error("[ghl] add tags failed", res.status, (await res.text()).slice(0, 200))
  } catch (err) {
    console.error("[ghl] add tags failed:", err)
  }
}

/** Resolve a company from the shared secret a GHL workflow sends. */
export async function companyFromWebhookSecret(secret: string | null): Promise<string | null> {
  if (!secret) return null
  const db = createServiceRoleClient()
  const { data } = await db
    .from("companies")
    .select("id")
    .eq("webhook_secret", secret)
    .maybeSingle()
  return data?.id ?? null
}

function headers(conn: GhlConnection, version = "2021-04-15") {
  return {
    Authorization: `Bearer ${conn.api_key}`,
    Version: version,
    "Content-Type": "application/json",
  }
}

const last10 = (p: string) => p.replace(/\D/g, "").slice(-10)

/** Find a GHL contact by phone, or create one. Returns the contact id. */
export async function resolveGhlContact(
  conn: GhlConnection,
  lead: { first_name: string | null; last_name: string | null; phone: string; email: string | null }
): Promise<string | null> {
  const digits = last10(lead.phone)
  if (digits) {
    try {
      const res = await fetch(`${GHL_BASE}/contacts/search`, {
        method: "POST",
        headers: headers(conn, "2021-07-28"),
        body: JSON.stringify({
          locationId: conn.location_id,
          pageLimit: 10,
          filters: [{ field: "phone", operator: "contains", value: digits }],
        }),
      })
      const json = await res.json().catch(() => ({}))
      const hit = (json.contacts ?? []).find(
        (c: { phone?: string }) => last10(c.phone ?? "") === digits
      )
      if (hit?.id) {
        if (conn.contact_tag) await addGhlContactTags(conn, hit.id, [conn.contact_tag])
        return hit.id
      }
    } catch { /* fall through to create */ }
  }

  // Create. A location that does not allow duplicate contacts refuses a new
  // contact whose phone OR email already exists (400, meta.contactId,
  // meta.matchingField). That refusal used to be swallowed: the lead got no
  // contact, GHL never sent, and the homeowner never got a first text
  // (Dec 15, 2026, a test lead whose email was on an older test contact).
  //   - same phone: that contact IS this person, so it is used
  //   - same email only: never borrowed, because texts to it would go to
  //     that contact's phone. The contact is created without the email.
  const create = async (withEmail: boolean) => {
    const res = await fetch(`${GHL_BASE}/contacts/`, {
      method: "POST",
      headers: headers(conn, "2021-07-28"),
      body: JSON.stringify({
        locationId: conn.location_id,
        firstName: lead.first_name ?? undefined,
        lastName: lead.last_name ?? undefined,
        phone: lead.phone,
        email: withEmail ? lead.email ?? undefined : undefined,
        tags: conn.contact_tag ? [conn.contact_tag] : undefined,
      }),
    })
    const json = await res.json().catch(() => ({}))
    return { ok: res.ok, status: res.status, json }
  }
  try {
    let r = await create(!!lead.email)
    for (let attempt = 0; attempt < 2 && !r.ok; attempt++) {
      const dup = r.json?.meta as { contactId?: string; matchingField?: string } | undefined
      if (dup?.contactId && dup.matchingField === "phone") {
        if (conn.contact_tag) await addGhlContactTags(conn, dup.contactId, [conn.contact_tag])
        return dup.contactId
      }
      if (dup?.contactId && dup.matchingField === "email") {
        console.warn("[ghl] a contact with this email already exists; creating this lead's contact without the email")
        r = await create(false)
        continue
      }
      break
    }
    if (!r.ok || !r.json?.contact?.id) {
      console.error("[ghl] contact create failed", r.status, JSON.stringify(r.json).slice(0, 300))
      return null
    }
    return r.json.contact.id as string
  } catch (err) {
    console.error("[ghl] contact create failed:", err)
    return null
  }
}

/**
 * Send an SMS through the company's GHL number.
 * Returns GHL's message id, or null if the send failed (caller falls back).
 */
export async function sendGhlSms(
  conn: GhlConnection,
  contactId: string,
  message: string
): Promise<string | null> {
  const res = await fetch(`${GHL_BASE}/conversations/messages`, {
    method: "POST",
    headers: headers(conn),
    // fromNumber only for a client on a shared location: there the default
    // number is FieldBuilt's, so the client's own number must be named.
    // FieldBuilt's sales tenant keeps the location default, exactly as before.
    body: JSON.stringify({
      type: "SMS",
      contactId,
      message,
      ...(conn.contact_tag && conn.sending_number ? { fromNumber: conn.sending_number } : {}),
    }),
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) {
    console.error("[ghl] sendSms failed", res.status, JSON.stringify(json).slice(0, 300))
    const db = createServiceRoleClient()
    await db.from("ghl_connections")
      .update({ last_error: `${res.status}: ${JSON.stringify(json).slice(0, 200)}`, updated_at: new Date().toISOString() })
      .eq("company_id", conn.company_id)
    return null
  }
  return json?.messageId ?? json?.conversationId ?? "sent"
}

/**
 * Ensure the lead is linked to a GHL contact, creating one if needed, and
 * cache the id so later turns skip the lookup.
 */
export async function ensureLeadGhlContact(
  companyId: string,
  leadId: string
): Promise<{ conn: GhlConnection; contactId: string } | null> {
  const conn = await getGhlConnection(companyId)
  if (!conn) return null

  const db = createServiceRoleClient()
  const { data: lead } = await db
    .from("leads")
    .select("id, first_name, last_name, phone, email, ghl_contact_id")
    .eq("id", leadId)
    .maybeSingle()
  if (!lead) return null

  if (lead.ghl_contact_id) return { conn, contactId: lead.ghl_contact_id }

  const contactId = await resolveGhlContact(conn, lead)
  if (!contactId) return null
  await db.from("leads").update({ ghl_contact_id: contactId }).eq("id", leadId)
  return { conn, contactId }
}

/**
 * Texts in this lead's GHL thread that our records do not have: something a
 * person typed straight into GHL, or a reply whose webhook never arrived. Only
 * since the lead came in (a contact on a shared location can have older, unrelated
 * history). Empty when the company is not on GHL or the lookup fails.
 */
export async function textsOutsideOurRecords(
  companyId: string,
  leadId: string
): Promise<Array<{ direction: string; body: string; created_at: string; sent_by: string }>> {
  try {
    const db = createServiceRoleClient()
    const [link, { data: lead }, { data: ours }] = await Promise.all([
      ensureLeadGhlContact(companyId, leadId),
      db.from("leads").select("created_at").eq("id", leadId).maybeSingle(),
      db.from("conversations").select("body, twilio_sid").eq("lead_id", leadId).order("created_at", { ascending: false }).limit(500),
    ])
    if (!link || !lead) return []
    const get = async (path: string) => {
      const res = await fetch(`${GHL_BASE}${path}`, { headers: headers(link.conn), signal: AbortSignal.timeout(10_000) })
      if (!res.ok) throw new Error(`${path.split("?")[0]} answered ${res.status}`)
      return res.json()
    }
    const found = await get(`/conversations/search?locationId=${link.conn.location_id}&contactId=${link.contactId}`)
    const plain = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "")
    const ids = new Set((ours ?? []).map((m) => m.twilio_sid).filter(Boolean))
    const bodies = new Set((ours ?? []).map((m) => plain(m.body ?? "")))
    const out: Array<{ direction: string; body: string; created_at: string; sent_by: string }> = []
    for (const c of (found?.conversations ?? []) as Array<{ id: string }>) {
      const page = await get(`/conversations/${c.id}/messages?limit=100`)
      for (const m of (page?.messages?.messages ?? []) as Array<{ id: string; body?: string; direction?: string; messageType?: string; dateAdded?: string }>) {
        if (m.messageType !== "TYPE_SMS" || !m.body?.trim() || !m.dateAdded) continue
        if (Date.parse(m.dateAdded) < Date.parse(lead.created_at)) continue
        if (ids.has(m.id) || bodies.has(plain(m.body))) continue
        out.push({ direction: m.direction === "inbound" ? "inbound" : "outbound", body: m.body, created_at: m.dateAdded, sent_by: "person" })
      }
    }
    return out
  } catch (err) {
    console.error(`[ghl] could not read the thread of lead ${leadId}:`, err)
    return []
  }
}

/**
 * Text a phone that is not a lead (the owner's alerts: new lead, booked,
 * needs attention) through the company's GHL number. Used for a client whose
 * number lives in GHL, where FieldBuilt has no Twilio access to it. The
 * contact carries the client tag, so the shared location's own workflows
 * (filtered on "tag does not include") leave it alone, and a reply from the
 * owner reaches the bridge webhook, finds no lead, and is skipped.
 * Returns true when GHL accepted the message.
 */
export async function sendGhlSmsToPhone(
  conn: GhlConnection,
  phone: string,
  message: string,
  label = "FieldBuilt alerts"
): Promise<boolean> {
  const contactId = await resolveGhlContact(conn, { first_name: label, last_name: null, phone, email: null })
  if (!contactId) return false
  return !!(await sendGhlSms(conn, contactId, message))
}

