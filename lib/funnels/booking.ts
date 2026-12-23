import crypto from "crypto"
import { createServiceRoleClient } from "@/lib/supabase-server"
import { findSlotsForLead, techCanTakeBooking } from "@/lib/technician-booking"
import { zipToTimeZone } from "@/lib/timezones"

// Self-booking on the funnel thank-you page (Dec 14, 2026).
//
// The homeowner who just finished the quiz can pick a measure time right away
// instead of waiting for the assistant's text. The times are the SAME ones the
// assistant would offer (same source, same rules), and a booking goes through
// the same checks and side effects as the assistant's book_appointment:
//   • the slot must be one we just offered (re-checked fresh at booking time)
//   • the tech must still be free (techCanTakeBooking)
//   • one active appointment per lead (existing booking is never duplicated)
//   • appointments row → GHL calendar mirror → lead status → HCP push →
//     owner alert → confirmation SMS/email (sendConfirmations)
// Follow-up sequences stop on their own: they skip status appointment_booked.

const TOKEN_TTL_MS = 6 * 60 * 60 * 1000 // the page stays bookable for 6 hours

function secret(): string {
  const s = process.env.FUNNEL_BOOKING_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!s) throw new Error("FUNNEL_BOOKING_SECRET (or SUPABASE_SERVICE_ROLE_KEY) is not set")
  return s
}

/** A signed, expiring handle on the lead the quiz just created. The browser
    never gets a raw lead id it could swap for someone else's. */
export function signBookingToken(leadId: string, companyId: string): string {
  const exp = Date.now() + TOKEN_TTL_MS
  const body = `${leadId}.${companyId}.${exp}`
  const sig = crypto.createHmac("sha256", secret()).update(body).digest("base64url")
  return Buffer.from(`${body}.${sig}`).toString("base64url")
}

export function readBookingToken(token: string, companyId: string): string | null {
  try {
    const raw = Buffer.from(token, "base64url").toString("utf8")
    const [leadId, cid, expStr, sig] = raw.split(".")
    if (!leadId || cid !== companyId || !expStr || !sig) return null
    if (Date.now() > Number(expStr)) return null
    const want = crypto.createHmac("sha256", secret()).update(`${leadId}.${cid}.${expStr}`).digest("base64url")
    if (want.length !== sig.length || !crypto.timingSafeEqual(Buffer.from(want), Buffer.from(sig))) return null
    return leadId
  } catch {
    return null
  }
}

export type FunnelSlot = { isoStart: string; isoEnd: string; techId: string; techName: string }

type LeadRow = {
  id: string; company_id: string; first_name: string | null; last_name: string | null
  zip: string | null; address: string | null; job_type: string | null; timezone: string | null; status: string | null
}

async function loadLead(leadId: string, companyId: string): Promise<LeadRow | null> {
  const db = createServiceRoleClient()
  const { data } = await db
    .from("leads")
    .select("id, company_id, first_name, last_name, zip, address, job_type, timezone, status")
    .eq("id", leadId).eq("company_id", companyId).maybeSingle()
  return (data as LeadRow | null) ?? null
}

/** The lead's timezone, the way the assistant picks it: their own, else their zip's. */
function leadTz(lead: LeadRow): string {
  return lead.timezone || zipToTimeZone(lead.zip) || "America/New_York"
}

/** Arrival windows → bookable start times (Jonathan, Dec 14, 2026: "real
    time slots between hours, not 3-hour windows"). Each window is cut into
    job-length steps: 3–6 PM with 60-minute measures → 3, 4 and 5 PM. All of a
    window's times share that window's capacity (one job per window per tech,
    lib/technician-booking.ts), so booking 4 PM takes 3 and 5 PM off the list
    too, exactly as the assistant's window booking would. */
async function jobMinutes(companyId: string): Promise<number> {
  const { data } = await createServiceRoleClient()
    .from("ai_agent_config").select("job_duration_min").eq("company_id", companyId).maybeSingle()
  const m = Number(data?.job_duration_min)
  return Number.isFinite(m) && m >= 30 ? m : 60
}

function toHourly(slots: FunnelSlot[], minutes: number): FunnelSlot[] {
  const step = minutes * 60_000
  const out: FunnelSlot[] = []
  for (const s of slots) {
    const a = Date.parse(s.isoStart), z = Date.parse(s.isoEnd)
    const cut: FunnelSlot[] = []
    for (let t = a; t + step <= z; t += step) cut.push({ ...s, isoStart: new Date(t).toISOString(), isoEnd: new Date(t + step).toISOString() })
    out.push(...(cut.length ? cut : [s])) // a window shorter than one job stays as it is
  }
  return out
}

/** Same source the assistant uses: the company's GHL calendar when it has one,
    otherwise the technician router (cut into start times, see toHourly). */
async function openSlots(companyId: string, lead: LeadRow): Promise<FunnelSlot[]> {
  const tz = leadTz(lead)
  try {
    const { getGhlCalendar, getGhlFreeSlots } = await import("@/lib/ghl-calendar")
    const cal = await getGhlCalendar(companyId)
    if (cal) {
      const ghl = await getGhlFreeSlots(cal, tz, { daysAhead: 14, max: 60, all: true })
      return ghl.map((s) => ({ isoStart: s.isoStart, isoEnd: s.isoStart, techId: "", techName: "" }))
    }
  } catch (err) {
    console.error("[funnel-booking] GHL slot lookup failed, falling back to techs:", err)
  }
  const [r, minutes] = await Promise.all([
    findSlotsForLead(companyId, lead.job_type, lead.zip, lead.timezone, lead.id || null, 40),
    jobMinutes(companyId),
  ])
  if (!r.found) return []
  return toHourly(r.slots.map((s) => ({ isoStart: s.isoStart, isoEnd: s.isoEnd, techId: s.techId, techName: s.techName })), minutes)
}

export async function getFunnelSlots(companyId: string, leadId: string) {
  const lead = await loadLead(leadId, companyId)
  if (!lead) return { ok: false as const, error: "not_found" }
  const db = createServiceRoleClient()
  const { data: existing } = await db
    .from("appointments").select("scheduled_at")
    .eq("lead_id", leadId).eq("status", "scheduled")
    .gte("scheduled_at", new Date().toISOString())
    .order("scheduled_at").limit(1).maybeSingle()
  const slots = await openSlots(companyId, lead)
  // Persist what we offered, exactly as the assistant does, so its own
  // booking checks (and a later "can we move it?") see the same openings.
  if (slots.length) {
    const map: Record<string, { tech_id: string; tech_name: string; iso: string }> = {}
    for (const s of slots) map[s.isoStart.substring(0, 16)] = { tech_id: s.techId, tech_name: s.techName, iso: s.isoStart }
    await db.from("leads").update({ selected_slots: map }).eq("id", leadId)
  }
  return {
    ok: true as const,
    timezone: leadTz(lead),
    booked: existing?.scheduled_at ?? null,
    slots: slots.map((s) => ({ start: s.isoStart, end: s.isoEnd })),
  }
}

/** Open times for a visitor with no lead yet (they have not done the quiz):
    the same source and rules, read-only, for one served ZIP. */
export async function getPreviewSlots(companyId: string, zip: string) {
  const tz = zipToTimeZone(zip) || "America/New_York"
  const slots = await openSlots(companyId, {
    id: "", company_id: companyId, first_name: null, last_name: null,
    zip, address: null, job_type: null, timezone: tz, status: null,
  })
  return { ok: true as const, preview: true, timezone: tz, booked: null, slots: slots.map((s) => ({ start: s.isoStart, end: s.isoEnd })) }
}

export type BookResult =
  | { ok: true; scheduledAt: string; already?: boolean; /** set only for a NEW appointment */ appointmentId?: string }
  | { ok: false; error: "not_found" | "slot_taken" | "address" | "zip" | "area" | "server" }

export type HomeAddress = { street: string; city?: string | null; zip: string }

/** State from the ZIP's first digits (the regions our clients serve), so the
    saved address reads like a real one. Unknown → left out. */
function stateForZip(zip: string): string | null {
  const p = Number(zip.slice(0, 3))
  if (p >= 430 && p <= 459) return "OH"
  if (p >= 400 && p <= 427) return "KY"
  if (p >= 460 && p <= 479) return "IN"
  return null
}

const clean = (v: string | null | undefined, max: number) => (v ?? "").replace(/\s+/g, " ").trim().slice(0, max)

/** The homeowner's address onto their GHL contact (the same contact the quiz
    lead resolves to by phone), so GHL, our lead and the appointment all agree. */
async function syncGhlAddress(companyId: string, leadId: string, a: { street: string; city: string; state: string | null; zip: string }) {
  const { ensureLeadGhlContact } = await import("@/lib/ghl")
  const link = await ensureLeadGhlContact(companyId, leadId)
  if (!link) return
  const res = await fetch(`https://services.leadconnectorhq.com/contacts/${link.contactId}`, {
    method: "PUT",
    headers: { Authorization: `Bearer ${link.conn.api_key}`, Version: "2021-07-28", "Content-Type": "application/json" },
    body: JSON.stringify({ address1: a.street, ...(a.city ? { city: a.city } : {}), ...(a.state ? { state: a.state } : {}), postalCode: a.zip }),
  })
  if (!res.ok) console.error("[funnel-booking] GHL address update failed", res.status, (await res.text().catch(() => "")).slice(0, 200))
}

export async function bookFunnelSlot(companyId: string, leadId: string, isoStart: string, home: HomeAddress): Promise<BookResult> {
  const db = createServiceRoleClient()
  const found = await loadLead(leadId, companyId)
  if (!found) return { ok: false, error: "not_found" }

  const street = clean(home.street, 120)
  const city = clean(home.city, 60)
  const zip = clean(home.zip, 10).slice(0, 5)
  if (street.length < 5 || !/\d/.test(street)) return { ok: false, error: "address" }
  if (!/^\d{5}$/.test(zip)) return { ok: false, error: "zip" }
  // Only homes in the company's service area (the quiz no longer asks the ZIP).
  const { data: co } = await db.from("companies").select("service_area_zips").eq("id", companyId).maybeSingle()
  const area = (co?.service_area_zips as string[] | null) ?? []
  if (area.length && !area.includes(zip)) return { ok: false, error: "area" }
  const state = stateForZip(zip)
  const fullAddress = [street, city, [state, zip].filter(Boolean).join(" ")].filter(Boolean).join(", ")
  // Check the times for THIS home (its ZIP decides area and time zone).
  const lead: LeadRow = { ...found, zip }

  // Already booked (double tap, back button, or the assistant got there first):
  // never a second appointment.
  const { data: existing } = await db
    .from("appointments").select("id, scheduled_at")
    .eq("lead_id", leadId).eq("status", "scheduled")
    .gte("scheduled_at", new Date(Date.now() - 60 * 60 * 1000).toISOString())
    .order("created_at", { ascending: false }).limit(1).maybeSingle()
  if (existing) return { ok: true, scheduledAt: existing.scheduled_at as string, already: true }

  // Fresh re-check: the slot must still be open right now.
  const fresh = await openSlots(companyId, lead)
  const want = Date.parse(isoStart)
  const slot = fresh.find((s) => Math.abs(Date.parse(s.isoStart) - want) < 60_000)
  if (!slot) return { ok: false, error: "slot_taken" }
  // Record the time as offered to this lead (the assistant's selected_slots
  // map): a lead who picked before the quiz books without a slots call, and
  // the engine only books an open (unanchored) day at a time it offered.
  {
    const { data: cur } = await db.from("leads").select("selected_slots").eq("id", leadId).maybeSingle()
    const map = { ...((cur?.selected_slots as Record<string, unknown> | null) ?? {}) }
    map[slot.isoStart.substring(0, 16)] = { tech_id: slot.techId, tech_name: slot.techName, iso: slot.isoStart }
    await db.from("leads").update({ selected_slots: map }).eq("id", leadId)
  }
  if (slot.techId) {
    const free = await techCanTakeBooking(slot.techId, lead.job_type, lead.zip, slot.isoStart, leadId).catch(() => false)
    if (!free) return { ok: false, error: "slot_taken" }
  }

  const ins = await db.from("appointments").insert({
    lead_id: leadId,
    company_id: companyId,
    scheduled_at: slot.isoStart,
    address: fullAddress,
    notes: "Booked by the homeowner on the estimate page calendar.",
    status: "scheduled",
    confirmation_status: "pending_confirmation",
    technician_id: slot.techId || null,
    technician_name: slot.techName || null,
  }).select("id, scheduled_at").single()

  let apt = ins.data as { id: string; scheduled_at: string } | null
  if (!apt && (ins.error as { code?: string } | null)?.code === "23505") {
    // A concurrent writer (the assistant) won the race: adopt their booking.
    const { data: raced } = await db.from("appointments").select("id, scheduled_at")
      .eq("lead_id", leadId).eq("status", "scheduled").order("created_at", { ascending: false }).limit(1).maybeSingle()
    if (raced) return { ok: true, scheduledAt: raced.scheduled_at as string, already: true }
  }
  if (!apt) {
    console.error("[funnel-booking] insert failed:", ins.error)
    return { ok: false, error: "server" }
  }

  // GHL calendar mirror (only when the company books on a GHL calendar).
  try {
    const { getGhlCalendar, createGhlAppointment } = await import("@/lib/ghl-calendar")
    const cal = await getGhlCalendar(companyId)
    if (cal) {
      const { ensureLeadGhlContact } = await import("@/lib/ghl")
      const link = await ensureLeadGhlContact(companyId, leadId)
      if (link) {
        const name = `${lead.first_name ?? ""} ${lead.last_name ?? ""}`.trim()
        const ev = await createGhlAppointment(cal, {
          contactId: link.contactId,
          startTimeIso: slot.isoStart,
          title: name ? `In-home measure — ${name}` : "In-home measure",
          leadTimezone: lead.timezone ?? undefined,
        })
        if (ev) await db.from("appointments").update({ ghl_event_id: ev.id, ...(ev.meetingUrl ? { google_meet_link: ev.meetingUrl } : {}) }).eq("id", apt.id)
      }
    }
  } catch (err) {
    console.error("[funnel-booking] GHL mirror failed:", err)
  }

  // One contact: the quiz lead gets the home's address and ZIP (what the
  // homeowner just typed wins), and the same goes onto their GHL contact.
  await db.from("leads").update({
    status: "appointment_booked",
    address: fullAddress,
    zip,
    ...(found.timezone ? {} : { timezone: leadTz(lead) }),
    last_message_at: new Date().toISOString(),
  }).eq("id", leadId)
  await syncGhlAddress(companyId, leadId, { street, city, state, zip }).catch((e) => console.error("[funnel-booking] GHL address sync failed:", e))

  // The confirmation text below is logged in the thread (sent_by: reminder),
  // so the assistant sees the booking before the lead's next reply.

  import("@/lib/housecall-sync").then(({ pushBookingToHcp }) => pushBookingToHcp(apt!.id)).catch((e) => console.error("[funnel-booking] HCP push failed:", e))

  const name = `${lead.first_name ?? ""} ${lead.last_name ?? ""}`.trim() || "A homeowner"
  try {
    const { notifyAppointmentBooked } = await import("@/lib/notifications")
    await notifyAppointmentBooked(companyId, name, slot.isoStart, fullAddress, false, leadId)
  } catch (err) {
    console.error("[funnel-booking] owner alert failed:", err)
  }
  try {
    const { sendConfirmations } = await import("@/lib/appointment-reminders")
    await sendConfirmations(apt.id)
  } catch (err) {
    console.error("[funnel-booking] confirmation failed:", err)
  }

  return { ok: true, scheduledAt: slot.isoStart, appointmentId: apt.id }
}
