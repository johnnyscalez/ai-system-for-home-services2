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

/** Same source the assistant uses: the company's GHL calendar when it has one,
    otherwise the technician router. */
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
  const r = await findSlotsForLead(companyId, lead.job_type, lead.zip, lead.timezone, lead.id || null, 40)
  return r.found ? r.slots.map((s) => ({ isoStart: s.isoStart, isoEnd: s.isoEnd, techId: s.techId, techName: s.techName })) : []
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
  | { ok: true; scheduledAt: string; already?: boolean }
  | { ok: false; error: "not_found" | "slot_taken" | "address" | "server" }

export async function bookFunnelSlot(companyId: string, leadId: string, isoStart: string, street: string): Promise<BookResult> {
  const db = createServiceRoleClient()
  const lead = await loadLead(leadId, companyId)
  if (!lead) return { ok: false, error: "not_found" }

  const addr = street.replace(/\s+/g, " ").trim().slice(0, 160)
  if (addr.length < 5 || !/\d/.test(addr)) return { ok: false, error: "address" }
  const fullAddress = lead.zip && !addr.includes(lead.zip) ? `${addr} ${lead.zip}` : addr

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

  await db.from("leads").update({ status: "appointment_booked", last_message_at: new Date().toISOString() }).eq("id", leadId)
  await db.from("leads").update({ address: fullAddress }).eq("id", leadId).is("address", null)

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

  return { ok: true, scheduledAt: slot.isoStart }
}
