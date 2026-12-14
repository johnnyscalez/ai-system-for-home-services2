/**
 * Texts to the business owner about their own leads. Three kinds:
 *   "New lead"            a lead arrived and the assistant is texting them
 *   "New estimate booked" the assistant booked (or moved) a home visit
 *   "Needs attention"     a lead was handed to a person
 *
 * They go to companies.notification_phone (the owner's mobile, required in
 * onboarding and in Settings), sent from the company's own texting number.
 * Best effort: a failed owner text is logged and never breaks the lead's flow.
 * lib/attention.ts re-sends the needs-attention text from the cron for any
 * hand-off that did not text the owner here.
 */
import { createServiceRoleClient } from "@/lib/supabase-server"
import { sendSMS, formatPhone } from "@/lib/twilio"

async function getCompanyNotificationConfig(companyId: string) {
  const supabase = createServiceRoleClient()
  const [companyRes, phoneRes, agentRes] = await Promise.all([
    supabase.from("companies").select("notification_phone, name, service_type").eq("id", companyId).single(),
    supabase.from("phone_numbers").select("phone_number").eq("company_id", companyId).eq("is_active", true).limit(1).maybeSingle(),
    supabase.from("ai_agent_config").select("timezone").eq("company_id", companyId).maybeSingle(),
  ])
  const fromNumber = phoneRes.data?.phone_number ?? process.env.TWILIO_PHONE_NUMBER ?? null
  if (!fromNumber) console.error(`[notifications] No Twilio number for company ${companyId} and TWILIO_PHONE_NUMBER env var not set`)
  if (!companyRes.data?.notification_phone) console.error(`[notifications] Company ${companyId} has no owner mobile, so the owner gets no texts`)
  return {
    notificationPhone: (companyRes.data?.notification_phone as string | null) ?? null,
    companyName: (companyRes.data?.name as string | null) ?? "",
    serviceType: (companyRes.data?.service_type as string | null) ?? null,
    fromNumber: fromNumber ?? "",
    timezone: (agentRes.data?.timezone as string | null) ?? "America/New_York",
  }
}

/** +12145550161 → 214-555-0161 for US numbers; anything else as it came. */
function readablePhone(phone: string): string {
  const m = phone.match(/^\+1(\d{3})(\d{3})(\d{4})$/)
  return m ? `${m[1]}-${m[2]}-${m[3]}` : phone
}

/** A tappable link to the lead in the CRM, when we know which lead. */
function leadLink(leadId?: string | null): string {
  if (!leadId) return ""
  const base = (process.env.NEXT_PUBLIC_APP_URL ?? "https://fieldbuiltai.com").replace(/\/$/, "")
  return ` ${base}/leads/${leadId}`
}

/**
 * One alert to one phone. A client whose texting number lives in GoHighLevel
 * (a client tag on the connection: their number is in a GHL location, not in
 * FieldBuilt's Twilio) gets it from that number through GHL; everyone else
 * through Twilio as before. A GHL failure does NOT fall back to Twilio: the
 * sender would be a number Twilio does not own.
 */
async function deliver(companyId: string, to: string, message: string, fromNumber: string) {
  const { getGhlConnection, sendGhlSmsToPhone } = await import("@/lib/ghl")
  const conn = await getGhlConnection(companyId).catch(() => null)
  if (conn?.contact_tag && conn.sending_number) {
    const ok = await sendGhlSmsToPhone(conn, to, message)
    if (!ok) console.error(`[notifications] GHL alert to ${to} failed for company ${companyId}`)
    return
  }
  await sendSMS(to, message, fromNumber)
}

async function send(companyId: string, message: string) {
  const { notificationPhone, fromNumber } = await getCompanyNotificationConfig(companyId)
  // No sender = nothing to send from. Calling Twilio anyway produced a steady
  // stream of 21603 "From is required" failures (Oct 2026).
  if (!notificationPhone || !fromNumber) return

  try {
    await deliver(companyId, formatPhone(notificationPhone), message, fromNumber)
  } catch (err) {
    console.error("Contractor notification failed:", err)
  }
}

/** One plain text to the owner's notification phone. Best effort, never throws. */
export async function notifyOwner(companyId: string, message: string) {
  await send(companyId, message)
}

const SOURCE_LABEL: Record<string, string> = {
  facebook: "Facebook",
  messenger: "Messenger",
  webhook: "your website form",
  website: "your website form",
  sms: "a text to your number",
  missed_call: "a missed call",
  google: "Google",
}

export async function notifyNewLead(
  companyId: string,
  leadName: string,
  phone: string,
  source: string,
  leadId?: string | null
) {
  const name = leadName.trim()
  const who = name ? `${name}${phone ? ` (${readablePhone(phone)})` : ""}` : phone ? readablePhone(phone) : "Someone"
  const src = SOURCE_LABEL[source] ?? (source || "an inbound message")
  await send(companyId, `New lead: ${who} from ${src}. Your assistant is texting them now.${leadLink(leadId)}`)
}

export async function notifyAppointmentBooked(
  companyId: string,
  leadName: string,
  scheduledAt: string,
  address: string,
  moved = false,
  leadId?: string | null
) {
  const { notificationPhone, fromNumber, timezone, serviceType } = await getCompanyNotificationConfig(companyId)
  if (!fromNumber) return
  const supabase = createServiceRoleClient()

  // Whoever runs the measures gets the booking too, when onboarding named one.
  const recipients = new Set<string>()
  if (notificationPhone) recipients.add(formatPhone(notificationPhone))
  try {
    const { loadIntake } = await import("@/lib/intake")
    const estimator = (await loadIntake(supabase, companyId)).calendar?.estimatorPhone
    if (estimator?.trim()) recipients.add(formatPhone(estimator))
  } catch { /* the intake is optional */ }
  if (recipients.size === 0) return

  // The owner calls the home visit an estimate; HVAC books service calls.
  const visit = serviceType === "hvac" ? "appointment" : "estimate"
  const name = leadName.trim() || "A lead"
  const when = new Date(scheduledAt).toLocaleString("en-US", {
    weekday: "short", month: "short", day: "numeric",
    hour: "numeric", minute: "2-digit",
    timeZone: timezone,
  })
  const where = address || "address to be confirmed"
  const title = moved ? `${visit[0].toUpperCase()}${visit.slice(1)} moved` : `New ${visit} booked`
  for (const to of recipients) {
    try {
      await deliver(companyId, to, `${title}: ${name}, ${when}, ${where}.${leadLink(leadId) || " Details are in your CRM."}`, fromNumber)
    } catch (err) {
      console.error("[notifications] booked notification failed:", err)
    }
  }
}

/**
 * "Needs attention" text. With a leadId, the episode is stamped as alerted so
 * the cron sweep (lib/attention.ts) does not text the owner a second time, and
 * the owner also gets an email with everything needed to make the call: who,
 * why, what they were promised, their project and the conversation.
 */
export async function notifyNeedsAttention(
  companyId: string,
  leadName: string,
  phone: string,
  leadId?: string | null,
  opts: { skipStamp?: boolean; reason?: string } = {}
) {
  let why = opts.reason ?? ""
  let promised = ""
  if (leadId) {
    try {
      const db = createServiceRoleClient()
      // Two paths often flag the same lead in one turn (a call request and the
      // turn's own status). The owner needs one text per lead, not one per path.
      const { data: cur } = await db.from("leads").select("metadata").eq("id", leadId).maybeSingle()
      const attention = (cur?.metadata as { attention?: { alerted_at?: string; reason?: string; promised?: string } } | null)?.attention
      promised = attention?.promised ?? ""
      if (!opts.skipStamp) {
        const last = attention?.alerted_at ?? null
        if (attention?.reason) {
          const { REASON_TEXT } = await import("@/lib/attention")
          why = REASON_TEXT[attention.reason] ?? attention.reason
        }
        if (last && Date.now() - Date.parse(last) < 10 * 60 * 1000) {
          console.log(`[notifications] needs-attention text for lead ${leadId} skipped: the owner was texted about it at ${last}`)
          return
        }
        const { markAttention } = await import("@/lib/attention")
        await markAttention(db, leadId, { alerted_at: new Date().toISOString() })
      }
    } catch (err) {
      console.error("[notifications] could not stamp the needs-attention alert:", err)
    }
  }
  const name = leadName.trim() || "A lead"
  const cleanWhy = why.trim().replace(/[.\s]+$/, "")
  const reason = cleanWhy && !name.toLowerCase().includes(cleanWhy.toLowerCase())
    ? ` ${cleanWhy[0].toUpperCase()}${cleanWhy.slice(1)}.`
    : ""
  const told = promised ? ` They were told you will call ${promised}.` : ""
  await send(companyId, `Needs attention: ${name}${phone ? ` (${readablePhone(phone)})` : ""}.${reason}${told}${leadLink(leadId) || " Open the lead in your CRM."}`)
  if (leadId) {
    await emailOwnerAboutLead(companyId, leadId, {
      subject: `${promised ? `Call ${name} ${promised}` : `Needs attention: ${name}`}${cleanWhy ? `: ${cleanWhy}` : ""}`,
      why: `${cleanWhy || "Your assistant handed this lead to you"}.${told}`,
    }).catch((err) => console.error("[notifications] owner email failed:", err))
  }
}

/**
 * The lead was told the owner will call, and the lead stays where it is in the
 * pipeline (a booked lead with a question, a question only the owner can
 * verify). The owner gets a text and an email with the details. One alert per
 * reason: the same question asked twice in ten minutes does not text twice.
 */
export async function notifyOwnerCallNeeded(companyId: string, leadId: string, reason: string) {
  const db = createServiceRoleClient()
  const { data: lead } = await db.from("leads").select("first_name, last_name, phone, metadata").eq("id", leadId).maybeSingle()
  if (!lead) return
  const meta = { ...((lead.metadata as Record<string, unknown> | null) ?? {}) }
  const last = (meta.owner_alert ?? {}) as { at?: string; reason?: string }
  const clean = reason.trim().replace(/[.\s]+$/, "")
  if (last.at && Date.now() - Date.parse(last.at) < 10 * 60 * 1000 && last.reason === clean) {
    console.log(`[notifications] owner call alert for lead ${leadId} skipped: already sent at ${last.at}`)
    return
  }
  await db.from("leads").update({ metadata: { ...meta, owner_alert: { at: new Date().toISOString(), reason: clean } } }).eq("id", leadId)
  const name = `${lead.first_name ?? ""} ${lead.last_name ?? ""}`.trim() || "A lead"
  const phone = typeof lead.phone === "string" && /^\+\d{8,15}$/.test(lead.phone) ? lead.phone : ""
  await send(companyId, `Call needed: ${name}${phone ? ` (${readablePhone(phone)})` : ""}. ${clean}.${leadLink(leadId) || " Open the lead in your CRM."}`)
  await emailOwnerAboutLead(companyId, leadId, { subject: `Call needed: ${name}: ${clean}`.slice(0, 180), why: `${clean}.` })
    .catch((err) => console.error("[notifications] owner email failed:", err))
}

const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")

/**
 * The email behind an owner alert: everything on the lead file, so the owner
 * can call without opening the CRM first. Goes to the owner's email from
 * onboarding, else the account owner's login email. Best effort.
 */
async function emailOwnerAboutLead(companyId: string, leadId: string, input: { subject: string; why: string }) {
  const db = createServiceRoleClient()
  const [{ data: lead }, { data: company }, { data: agent }, { data: appts }, { data: thread }] = await Promise.all([
    db.from("leads").select("first_name, last_name, phone, email, address, zip, job_type, status, notes, source, metadata").eq("id", leadId).maybeSingle(),
    db.from("companies").select("name, owner_id").eq("id", companyId).maybeSingle(),
    db.from("ai_agent_config").select("timezone").eq("company_id", companyId).maybeSingle(),
    db.from("appointments").select("scheduled_at, status, address").eq("lead_id", leadId).order("scheduled_at", { ascending: false }).limit(3),
    db.from("conversations").select("direction, body, created_at").eq("lead_id", leadId).or("channel.is.null,channel.neq.voice").order("created_at", { ascending: false }).limit(10),
  ])
  if (!lead) return
  let to = ""
  try {
    const { loadIntake } = await import("@/lib/intake")
    to = ((await loadIntake(db, companyId)).business?.ownerEmail ?? "").trim()
  } catch { /* the intake is optional */ }
  if (!to && company?.owner_id) {
    const { data: owner } = await db.from("users").select("email").eq("id", company.owner_id).maybeSingle()
    to = ((owner?.email as string | null) ?? "").trim()
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(to)) {
    console.error(`[notifications] no owner email on file for company ${companyId}; the alert went by text only`)
    return
  }

  const tz = (agent?.timezone as string | null) ?? "America/New_York"
  const when = (iso: string) => new Date(iso).toLocaleString("en-US", { timeZone: tz, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })
  const { leadStatusLabel } = await import("@/lib/lead-status")
  const { leadAnswers } = await import("@/lib/qualification")
  const name = `${lead.first_name ?? ""} ${lead.last_name ?? ""}`.trim() || "A lead"
  const phone = typeof lead.phone === "string" && /^\+\d{8,15}$/.test(lead.phone) ? readablePhone(lead.phone) : ""
  const answers = Object.entries(leadAnswers(lead.metadata) as Record<string, string>)
  const visit = ((appts ?? []) as Array<{ scheduled_at: string; status: string; address: string | null }>)[0]
  const rows: Array<[string, string]> = [
    ["Lead", name],
    ["Phone", phone],
    ["Email", (lead.email as string | null) ?? ""],
    ["Pipeline stage", leadStatusLabel(lead.status as string)],
    ["Measure", visit ? `${when(visit.scheduled_at)} (${visit.status})${visit.address ? `, ${visit.address}` : ""}` : "None booked"],
    ["Address", (lead.address as string | null) ?? ((lead.zip as string | null) ? `Zip ${lead.zip}` : "")],
    ["Project", (lead.job_type as string | null)?.replace(/_/g, " ") ?? ""],
    ...answers.map(([k, v]) => [k.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase()), v] as [string, string]),
    ["Notes", (lead.notes as string | null) ?? ""],
    ["Came from", (lead.source as string | null) ?? ""],
  ].filter(([, v]) => v && v.trim()) as Array<[string, string]>
  const messages = ((thread ?? []) as Array<{ direction: string; body: string }>).slice().reverse()
    .map((m) => `${m.direction === "inbound" ? name.split(" ")[0] : "Assistant"}: ${m.body}`)
  const link = leadLink(leadId).trim()

  const text = [
    input.why, "",
    ...rows.map(([k, v]) => `${k}: ${v}`), "",
    "Last messages:", ...messages, "",
    link ? `Open the lead: ${link}` : "",
  ].join("\n")
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;color:#1A1614;line-height:1.5;max-width:560px">
<p style="font-size:17px;font-weight:bold;margin:0 0 12px">${esc(input.why)}</p>
<table style="border-collapse:collapse;margin:0 0 16px">${rows.map(([k, v]) => `<tr><td style="padding:3px 14px 3px 0;color:#6b6460;vertical-align:top;white-space:nowrap">${esc(k)}</td><td style="padding:3px 0">${esc(v)}</td></tr>`).join("")}</table>
<p style="margin:0 0 6px;color:#6b6460">Last messages</p>
${messages.map((m) => `<p style="margin:0 0 6px">${esc(m)}</p>`).join("")}
${link ? `<p style="margin:16px 0 0"><a href="${link}" style="color:#EA580C">Open the lead</a></p>` : ""}
</div>`

  // Local simulation: nothing is sent, the email is logged (same switch as lib/twilio.ts).
  if (process.env.SMS_DRY_RUN === "true") {
    console.log(`[email dry run] to ${to} | subject: ${input.subject} | ${text.replace(/\n+/g, " / ").slice(0, 900)}`)
    return
  }
  if (!process.env.RESEND_API_KEY) {
    console.error("[notifications] RESEND_API_KEY is not set; the owner alert went by text only")
    return
  }
  const { Resend } = await import("resend")
  const fromEmail = process.env.RESEND_FROM_EMAIL || "onboarding@resend.dev"
  const { error } = await new Resend(process.env.RESEND_API_KEY).emails.send({
    from: `${(company?.name as string | null) ?? "Your"} assistant <${fromEmail}>`,
    to, subject: input.subject, html, text,
  })
  if (error) throw new Error(`Resend: ${error.message}`)
}
