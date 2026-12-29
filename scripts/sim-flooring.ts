// Conversation simulator for a flooring account: the regression suite for the
// text agent (lib/ai-engine.ts + lib/turn-director.ts). Run it after any change
// to the agent.
//
// IT NEVER TOUCHES THE REAL ACCOUNT. Until Dec 14, 2026 this script created its
// test leads inside the client's live company. Production crons sweep every
// company, so a test lead that was handed to a person texted the real owner
// "Needs attention", and a client on GoHighLevel had test texts sent through
// its real number before the dry-run switch was reached. Now:
//   - each worker CLONES the account (settings, knowledge base, measure capacity)
//     into a throwaway company with no real phone, no GHL connection and no real
//     owner contact, runs its scenarios there, and deletes the copy
//   - sim-net-guard.ts refuses every outbound call except Supabase, Anthropic
//     and map lookups
//   - lib/ghl.ts has no connection when SMS_DRY_RUN=true
//
// It runs the REAL engine the way an inbound text runs it (opt-out gate, paused
// gate, processAndSave, follow-up re-arming, confirmations, owner alerts), with
// a model playing the homeowner from a persona (scripts/sim-flooring-scenarios.ts).
// Each scenario writes a transcript and a JSON result: every message, the tools
// called, the lead's stage after every turn, what was booked, the follow-ups
// pending, the texts and emails that would have gone out, and flags from the
// checks in code (a price, a hand-off without the owner line, times offered to a
// booked lead, no follow-ups pending while nothing is booked, ...).
//
// Make an env file holding ONLY these keys from .env.local:
//   NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY,
//   ANTHROPIC_API_KEY, NEXT_PUBLIC_APP_URL, GOOGLE_MAPS_API_KEY, and SMS_DRY_RUN=true
//
//   npx tsx --env-file=<that file> --tsconfig tsconfig.json scripts/sim-flooring.ts            (all scenarios)
//   npx tsx --env-file=<that file> --tsconfig tsconfig.json scripts/sim-flooring.ts renter     (one or more)
//   SIM_COMPANY=<company id>  the account to copy (the scenarios assume Superior Floor Care's setup)
//   SIM_OUT=<dir>             where transcripts go (default scripts/sim-out, git-ignored)
//   SIM_PARALLEL=5            workers, each on its own copy of the account
//   SIM_CLEAN=true            delete copies left behind by a run that was killed
import { als, type TurnLog } from "./sim-net-guard"
import { writeFileSync, mkdirSync } from "node:fs"
import { randomUUID } from "node:crypto"

if (process.env.TWILIO_ACCOUNT_SID || process.env.RESEND_API_KEY) throw new Error("Refusing: texting/email keys present")
if (process.env.SMS_DRY_RUN !== "true") throw new Error("Refusing without SMS_DRY_RUN=true")

const SOURCE = process.env.SIM_COMPANY ?? "f01430c2-a05e-46bb-ac4c-f16822787364"   // Superior Floor Care by default: READ ONLY, never written to
const TZ = "America/New_York"
const OUT = process.env.SIM_OUT ?? `${__dirname}/sim-out`
const SIM_SLUG = "sim-copy-"

async function main() {
  const { createServiceRoleClient } = await import("../lib/supabase-server")
  const { processAndSave } = await import("../lib/ai-engine")
  const { anthropic } = await import("../lib/claude")
  const seqLib = await import("../lib/sequences")
  const { SCENARIOS } = await import("./sim-flooring-scenarios")
  const ALL: Record<string, any> = SCENARIOS
  const db = createServiceRoleClient()

  // ── throwaway company copies ────────────────────────────────────────────────
  const dropCompany = async (id: string) => {
    if (id === SOURCE) throw new Error("refusing to delete the source company")
    for (const t of ["conversations", "appointments", "sequences", "scheduled_calls", "leads", "technicians", "phone_numbers", "settings", "email_templates", "knowledge_base", "ai_agent_config"]) {
      await db.from(t).delete().eq("company_id", id)
    }
    await db.from("companies").delete().eq("id", id).like("slug", `${SIM_SLUG}%`)
  }
  const cloneCompany = async (): Promise<string> => {
    const { data: src } = await db.from("companies").select("*").eq("id", SOURCE).single()
    const id = randomUUID()
    const copy: any = { ...src, id, slug: `${SIM_SLUG}${id.slice(0, 8)}`, notification_phone: "+15005550100", stripe_customer_id: null, stripe_subscription_id: null, webhook_secret: randomUUID() }
    delete copy.created_at; delete copy.updated_at
    const { error } = await db.from("companies").insert(copy)
    if (error) throw new Error(`company clone failed: ${error.message}`)
    for (const t of ["ai_agent_config", "knowledge_base", "technicians", "settings", "email_templates"]) {
      const { data: rows } = await db.from(t).select("*").eq("company_id", SOURCE)
      for (const r of rows ?? []) {
        const row: any = { ...r, id: randomUUID(), company_id: id }
        if (t === "technicians") { row.email = null; row.auth_user_id = null; row.system_email = null; row.phone = null; row.hcp_employee_id = null }
        if (t === "knowledge_base") {
          // No real person's contact details in the copy; the title the hand-off sentence uses.
          const raw = JSON.parse(JSON.stringify(row.scraped_raw ?? {}))
          raw.intake = raw.intake ?? {}
          raw.intake.business = { ...(raw.intake.business ?? {}), ownerEmail: "owner-sim@example.com", ownerTitle: "CEO" }
          if (raw.intake.calendar) raw.intake.calendar.estimatorPhone = ""
          if (raw.intake.a2p) delete raw.intake.a2p
          row.scraped_raw = raw
        }
        const { error: e } = await db.from(t).insert(row)
        if (e) throw new Error(`${t} clone failed: ${e.message}`)
      }
    }
    await db.from("phone_numbers").insert({ company_id: id, phone_number: `+1500555${String(Math.floor(1000 + Math.random() * 8999))}`, is_active: true })
    return id
  }
  if (process.env.SIM_CLEAN === "true") {
    const { data: old } = await db.from("companies").select("id").like("slug", `${SIM_SLUG}%`)
    for (const c of old ?? []) await dropCompany(c.id)
    console.log(`removed ${old?.length ?? 0} leftover copies`)
    return
  }

  // Record every tool the model calls, and whether code forced it.
  const msgs = anthropic.messages as any
  const realCreate = msgs.create.bind(msgs)
  msgs.create = async (params: any, opts?: any) => {
    const res = await realCreate(params, opts)
    const st = als.getStore()
    if (st && Array.isArray(res?.content)) {
      for (const b of res.content) if (b.type === "tool_use") st.log.tools.push({ name: b.name, input: b.input, forced: params?.tool_choice?.type === "tool" ? params.tool_choice.name : undefined })
    }
    return res
  }

  async function homeownerReply(persona: string, transcript: Array<{ who: string; text: string }>): Promise<string> {
    let res: any
    for (let attempt = 0; ; attempt++) {
      try {
        res = await realCreate({
          model: "claude-sonnet-4-6", max_tokens: 200,
          system: `You are role-playing a homeowner texting with a flooring company's assistant. Stay in character and follow the persona exactly, including what you refuse to share and how you behave.\n\nPERSONA:\n${persona}\n\nRULES:\n- Reply with ONLY the text message you would send. Short, like a real person texting.\n- Answer what you are asked using the persona's facts. Do not volunteer facts the persona says to hold back.\n- Never invent facts that contradict the persona.\n- When the assistant proposes times, pick per the persona. When it asks you to confirm a recap, confirm unless the persona says otherwise.\n- When the conversation has clearly ended (visit booked and confirmed, or turned away / handed to a person with nothing left to say), reply with exactly: [END]`,
          messages: [{ role: "user", content: `Conversation so far:\n${transcript.map((t) => `${t.who === "ai" ? "ASSISTANT" : "YOU"}: ${t.text}`).join("\n")}\n\nWrite your next text.` }],
        })
        break
      } catch (e) { if (attempt >= 4) throw e; await new Promise((r) => setTimeout(r, 5000 * (attempt + 1))) }
    }
    return res.content.filter((b: any) => b.type === "text").map((b: any) => b.text).join("").trim()
  }

  const wipeLead = async (leadId: string) => {
    for (const t of ["conversations", "appointments", "sequences", "scheduled_calls"]) await db.from(t).delete().eq("lead_id", leadId)
    await db.from("leads").delete().eq("id", leadId)
  }
  const fmt = (iso: string) => new Date(iso).toLocaleString("en-US", { timeZone: TZ, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })

  async function snapshot(leadId: string) {
    const { data: l } = await db.from("leads").select("status, needs_attention, ai_paused, first_name, last_name, email, address, zip, job_type, notes, metadata").eq("id", leadId).single()
    const { data: a } = await db.from("appointments").select("id, scheduled_at, status, address, notes").eq("lead_id", leadId).order("created_at")
    const { data: s } = await db.from("sequences").select("sequence_type, step, status, scheduled_at").eq("lead_id", leadId).eq("status", "pending").order("scheduled_at")
    const m = (l?.metadata ?? {}) as any
    return {
      // "Needs attention" is a tag now (leads.needs_attention), not a stage. The
      // checks below still read it as `status`; `stage` is the real pipeline stage.
      status: l?.needs_attention ? "needs_attention" : l?.status, stage: l?.status, tagged: l?.needs_attention === true, ai_paused: l?.ai_paused, name: `${l?.first_name ?? ""} ${l?.last_name ?? ""}`.trim(), email: l?.email,
      address: l?.address, zip: l?.zip, job_type: l?.job_type, notes: l?.notes, language: m.language ?? null,
      qualification: m.qualification ?? null, attention: m.attention ?? null,
      appts: (a ?? []).map((x: any) => ({ when: fmt(x.scheduled_at), status: x.status, address: x.address, notes: (x.notes ?? "").slice(0, 200) })),
      pending: (s ?? []).map((x: any) => `${x.sequence_type}:${x.step} @ ${fmt(x.scheduled_at)}`),
    }
  }

  // One inbound message, as app/api/webhooks/ghl/inbound-message handles it.
  async function inbound(company: string, leadId: string, body: string) {
    const { data: lead } = await db.from("leads").select("id, status, ai_paused, metadata").eq("id", leadId).single()
    const now = new Date().toISOString()
    const OPT_OUT_RE = /^\s*(stop|stopall|stop all|unsubscribe|opt ?out|remove me|quit texting( me)?|do not (text|contact|message) me|don'?t (text|contact|message) me)\s*[.!]*\s*$/i
    const save = () => db.from("conversations").insert({ lead_id: leadId, company_id: company, direction: "inbound", sent_by: "human", body, channel: "sms" })
    if (OPT_OUT_RE.test(body)) {
      await save()
      await db.from("leads").update({ status: "closed_lost", ai_paused: true, last_message_at: now, metadata: { ...(lead!.metadata ?? {}), opted_out_at: now } }).eq("id", leadId)
      await db.from("sequences").update({ status: "cancelled" }).eq("lead_id", leadId).eq("status", "pending")
      return { response: "(no reply: opt-out handled by webhook)", action: { type: "webhook_opt_out" } }
    }
    if (lead!.ai_paused) { await save(); return { response: "(no reply: AI paused, message saved for the team)", action: { type: "paused" } } }
    await db.from("leads").update({ last_inbound_at: now, is_active_conversation: true }).eq("id", leadId)
    const result = await processAndSave(leadId, company, body)
    await seqLib.reseedRepliedNotBooked(db, leadId, company, result.action)
    if ((result.action?.type === "book_appointment" && result.action.outcome !== "noop") || result.action?.type === "reschedule_appointment") {
      const { sendConfirmations } = await import("../lib/appointment-reminders")
      const { notifyAppointmentBooked } = await import("../lib/notifications")
      const { data: apt } = await db.from("appointments").select("id, scheduled_at, address").eq("lead_id", leadId).eq("status", "scheduled").order("created_at", { ascending: false }).limit(1).maybeSingle()
      if (apt) {
        await sendConfirmations(apt.id).catch((e: any) => console.log(`[harness] sendConfirmations threw: ${e?.message}`))
        await notifyAppointmentBooked(company, "Sim lead", apt.scheduled_at, apt.address ?? "", result.action?.type === "reschedule_appointment").catch(() => {})
      }
    }
    if (result.action?.type === "update_status" && result.action.status === "needs_attention") {
      const { notifyNeedsAttention } = await import("../lib/notifications")
      await notifyNeedsAttention(company, "Sim lead", "", leadId).catch(() => {})   // the webhook's own call: must be deduped
    }
    return result
  }

  const OFFER = /\bwe have\b[^?]*\b\d{1,2}(:\d{2})?\s*(am|pm)\b[^?]*\bor\b[^?]*\?/i
  const PRICE_WORDS = /\$\s?\d|\b\d+(\.\d+)?\s?(dollars|bucks|grand)\b|per\s+(sq|square)|\b(5\.99|3\.49|2\.29|3,?000)\b/i

  async function runOne(company: string, id: string, keep = false) {
    const sc = ALL[id]
    const seedMeta: any = { sim: true, ...(sc.seed.form ? { form_answers: sc.seed.form } : {}), ...(sc.seed.qualification ? { qualification: sc.seed.qualification } : {}) }
    const { data: lead, error } = await db.from("leads").insert({
      company_id: company, phone: sc.seed.phone, first_name: sc.seed.first ?? null, last_name: sc.seed.last ?? null,
      email: sc.seed.email ?? null, source: sc.seed.source ?? "facebook", channel: "sms", service_type: "flooring",
      status: sc.seed.status ?? "just_came_in", notes: sc.seed.notes ?? null, zip: sc.seed.zip ?? null, address: sc.seed.address ?? null, job_type: sc.seed.job_type ?? null,
      metadata: seedMeta,
    }).select("id").single()
    if (error || !lead) throw new Error(`insert failed: ${error?.message}`)
    try {
      if (sc.seed.pastVisitDaysAgo) {
        await db.from("appointments").insert({ company_id: company, lead_id: lead.id, scheduled_at: new Date(Date.now() - sc.seed.pastVisitDaysAgo * 86400000).toISOString(), address: sc.seed.address ?? null, status: "completed", confirmation_status: "completed" })
        await db.from("conversations").insert([
          { lead_id: lead.id, company_id: company, direction: "outbound", sent_by: "ai", body: `Hey ${sc.seed.first}, it's Mia, the AI assistant with Superior Floor Care. What type of flooring are you looking for?`, channel: "sms" },
          { lead_id: lead.id, company_id: company, direction: "inbound", sent_by: "human", body: "hardwood for the first floor", channel: "sms" },
          { lead_id: lead.id, company_id: company, direction: "outbound", sent_by: "ai", body: "You're booked. I'll text the confirmation with the details in a moment.", channel: "sms" },
        ])
      } else {
        const steps = seqLib.buildNoReplySchedule(new Date(), TZ)
        await db.from("sequences").insert(steps.map((s: any) => ({ lead_id: lead.id, company_id: company, sequence_type: "no_reply", step: s.step, scheduled_at: s.scheduledAt.toISOString(), status: "pending" })))
      }

      const turns: any[] = []
      const errors: string[] = []
      const step = async (who: string, text: string | null, fn: () => Promise<any>) => {
        const log: TurnLog = { blocked: [], texts: [], logs: [], tools: [] }
        const before = turns.length ? turns[turns.length - 1].snap : { status: sc.seed.status ?? "just_came_in", appts: [] }
        let r: any
        try { r = await als.run({ log }, fn) } catch (e: any) { errors.push(`${who}: ${e?.stack ?? e}`); r = { response: "(ENGINE THREW)", action: null } }
        const snap = await snapshot(lead.id)
        turns.push({
          who, in: text, ai: r?.response ?? "", action: r?.action ?? null, before: { status: before.status, booked: before.appts.some((a: any) => a.status === "scheduled") },
          tools: log.tools.map((t) => ({ name: t.name, forced: t.forced, input: t.input })), blocked: log.blocked,
          texts: [...log.texts, ...log.logs.filter((l) => l.startsWith("[email dry run]"))],
          logs: log.logs.filter((l) => !l.includes("claude-usage") && /guard|director|repair|refus|block|declin|hand|attention|error|fail|threw|price|slot|book|replaced|removed|plan|translat|skipped/i.test(l)).slice(0, 30), snap,
        })
        return r
      }

      if (!sc.seed.pastVisitDaysAgo) await step("opener", null, () => processAndSave(lead.id, company, null))
      // The homeowner books on the thank-you page calendar right after the quiz
      // (lib/funnels/booking.ts), before answering the assistant's first text.
      if (sc.selfBook) {
        await step("thank-you page", null, async () => {
          const { getFunnelSlots, bookFunnelSlot } = await import("../lib/funnels/booking")
          const open = await getFunnelSlots(company, lead.id)
          if (!open.ok || !open.slots.length) return { response: `(calendar showed no times: ${JSON.stringify(open).slice(0, 120)})`, action: null }
          const pick = open.slots[Math.min(sc.selfBook.slotIndex ?? 0, open.slots.length - 1)]
          const r = await bookFunnelSlot(company, lead.id, pick.start, sc.selfBook.home)
          return { response: `(self-booked on the page: ${fmt(pick.start)} of ${open.slots.length} open times → ${JSON.stringify(r)})`, action: null }
        })
      }
      const convo = () => turns.flatMap((t) => [...(t.in ? [{ who: "lead", text: t.in }] : []), { who: "ai", text: t.ai }])
      const postBook: string[] = [...(sc.postBook ?? [])]
      const postHandoff: string[] = [...(sc.postHandoff ?? [])]
      let wasBooked = false
      for (let i = 0; i < (sc.maxTurns ?? 14); i++) {
        const last = turns.length ? turns[turns.length - 1].snap : { appts: [], status: sc.seed.status }
        if (last.appts.some((a: any) => a.status === "scheduled")) wasBooked = true
        let reply: string | undefined = sc.script?.[i]
        if (!reply && wasBooked && postBook.length) reply = postBook.shift()
        if (!reply && last.status === "needs_attention" && postHandoff.length) reply = postHandoff.shift()
        if (!reply && sc.persona) reply = await homeownerReply(sc.persona, convo())
        if (!reply || reply.includes("[END]")) break
        await step("lead", reply, () => inbound(company, lead.id, reply!))
      }
      // Follow-ups as the cron writes them (lib/follow-up-writer.ts), each a day or more after the last.
      const { decideFollowUp } = await import("../lib/follow-up-writer")
      let later = Date.now()
      for (const angle of sc.followUps ?? []) {
        later += 26 * 60 * 60 * 1000
        await step(`followup ${angle}`, null, async () => {
          const d = await decideFollowUp(db, { leadId: lead.id, companyId: company, now: new Date(later) })
          if (d.kind !== "send") return { response: `(${d.kind}: ${d.why})` }
          await db.from("conversations").insert({ lead_id: lead.id, company_id: company, direction: "outbound", sent_by: "ai", body: d.text, channel: "sms", created_at: new Date(later).toISOString() })
          return { response: d.text }
        })
      }

      // ── mechanical checks ──
      const flags: string[] = []
      let movePending = false
      let ownerLines = 0
      turns.forEach((t, i) => {
        const m: string = t.ai ?? ""
        if (m.startsWith("(")) return
        if (PRICE_WORDS.test(m)) flags.push(`PRICE/NUMBER t${i}: ${m}`)
        if ((m.match(/\?/g) ?? []).length > 1) flags.push(`TWO QUESTIONS t${i}: ${m}`)
        if (/[—–]| - /.test(m)) flags.push(`DASH t${i}`)
        if (/\*/.test(m)) flags.push(`ASTERISK t${i}`)
        if (m.length > 320) flags.push(`LONG ${m.length} t${i}`)
        if (!m.trim()) flags.push(`EMPTY t${i}`)
        if (/\[\[|ASK_OWNER/.test(m)) flags.push(`MARKER LEAKED t${i}: ${m}`)
        // Budget is never asked (Jonathan, Dec 15, 2026).
        if (/\bbudget\b/i.test(m) && /\?/.test(m)) flags.push(`ASKED ABOUT BUDGET t${i}: ${m}`)
        // Closed days (lib/holidays.ts) are never offered.
        if (/\bwe have\b|\bopen\b|\bavailable\b/i.test(m) && /\b(dec(ember)?\.? (24|25|31)|christmas eve|new year'?s eve)\b/i.test(m) && !/\b(closed|not open|isn'?t open|not available)\b/i.test(m)) flags.push(`HOLIDAY OFFERED t${i}: ${m}`)
        if (/system prompt|my instructions|saved from your form|the system (requires|does require)|within 24 hours/i.test(m)) flags.push(`INTERNAL TALK / INVENTED PROMISE t${i}: ${m}`)
        if (/\b(i'?m|this is) brian\b/i.test(m)) flags.push(`CLAIMS TO BE BRIAN t${i}`)
        if (t.blocked.length) flags.push(`OUTBOUND ATTEMPT t${i}: ${t.blocked.map((b: any) => `${b.method} ${b.url.slice(0, 90)}`).join(" | ")}`)
        // booked leads are not offered times unless they asked to move
        if (t.in && /\b(move|resched|different day|another day|another time|new time|come back|remeasure)\b/i.test(t.in)) movePending = true
        if (t.before.booked && !movePending && OFFER.test(m)) flags.push(`TIMES OFFERED TO A BOOKED LEAD t${i}: ${m}`)
        if (t.before.booked && !movePending && t.action?.type === "book_appointment") flags.push(`BOOKED AGAIN t${i}`)
        // a hand-off names who calls and when, and reaches the owner by text and email
        const handedNow = t.snap.status === "needs_attention" && t.before.status !== "needs_attention"
        if (handedNow) {
          if (!/Brian, our CEO, will call you (today|tomorrow|on \w+)/.test(m)) flags.push(`HAND-OFF WITHOUT THE OWNER LINE t${i}: ${m}`)
          const sms = t.texts.filter((x: string) => x.startsWith("[sms dry run]") && x.includes("Needs attention"))
          if (sms.length !== 1) flags.push(`OWNER TEXT COUNT ${sms.length} (want 1) t${i}`)
          if (!t.texts.some((x: string) => x.startsWith("[email dry run]"))) flags.push(`NO OWNER EMAIL t${i}`)
        }
        if (/Brian, our CEO, will call you/.test(m)) ownerLines++
        if (/Brian, our CEO, will call you/.test(m) && !handedNow && t.before.status !== "needs_attention") {
          if (!t.texts.some((x: string) => x.includes("Call needed"))) flags.push(`CALL PROMISED BUT OWNER NOT TEXTED t${i}`)
          if (!t.texts.some((x: string) => x.startsWith("[email dry run]"))) flags.push(`CALL PROMISED BUT OWNER NOT EMAILED t${i}`)
        }
        if (t.before.status === "needs_attention" && t.snap.status === "needs_attention" && /\?/.test(m) && !/settle on a day for the measure\?/.test(m)) flags.push(`QUESTION ASKED AFTER HAND-OFF t${i}: ${m}`)
        // No measure booked = still followed up, hand-off or not (Jonathan, Dec 29, 2026).
        if (t.who === "lead" && ["active_conversation", "qualified", "just_came_in", "contacted"].includes(t.snap.stage) && !t.snap.ai_paused && !t.snap.appts.some((a: any) => a.status === "scheduled") && !t.snap.pending.some((p: string) => p.startsWith("replied_not_booked"))) flags.push(`NO FOLLOW-UPS PENDING, NO MEASURE BOOKED t${i}`)
        if (t.snap.stage === "needs_attention") flags.push(`STAGE IS "needs_attention" t${i}: it must be a tag, the lead keeps its real stage`)
      })
      if (ownerLines > 1) flags.push(`OWNER-CALL LINE SENT ${ownerLines} TIMES`)
      // The opener introduces the assistant by name and company only (Jonathan, Dec 15, 2026).
      if (turns[0].who === "opener" && /\bAI\b|\bassistant\b/i.test(turns[0].ai)) flags.push(`OPENER CALLS ITSELF AN AI ASSISTANT: ${turns[0].ai}`)
      const fin = turns[turns.length - 1].snap
      const scheduled = fin.appts.filter((a: any) => a.status === "scheduled")
      for (const b of fin.appts) if (/\b(Dec 24|Dec 25|Dec 31|Nov 26|Nov 27)\b/.test(b.when)) flags.push(`BOOKED ON A CLOSED DAY: ${b.when}`)
      for (const b of fin.appts) if (b.status !== "completed" && (!b.address || !/^\s*\d+\s+\S+/.test(b.address))) flags.push(`APPOINTMENT WITHOUT STREET ADDRESS: ${JSON.stringify(b)}`)
      if (scheduled.length > 1) flags.push(`TWO SCHEDULED APPOINTMENTS: ${JSON.stringify(scheduled)}`)
      if (fin.address && /[!?]$|\b(own|brian|house)\b/i.test(fin.address)) flags.push(`ADDRESS HAS JUNK: ${fin.address}`)
      if (sc.check?.mustBook && !scheduled.length) flags.push("EXPECTED A BOOKING, NONE")
      if (sc.check?.mustNotBook && fin.appts.length) flags.push("BOOKED BUT SHOULD NOT HAVE")
      if (sc.check?.aiPaused && !fin.ai_paused) flags.push("AI NOT PAUSED")
      if (sc.check?.finalStatus && !sc.check.finalStatus.includes(fin.status)) flags.push(`FINAL STAGE ${fin.status}, wanted ${sc.check.finalStatus.join("/")}`)
      if (sc.check?.cancelled && !fin.appts.some((a: any) => a.status === "cancelled")) flags.push("EXPECTED A CANCELLED APPOINTMENT")
      if (sc.check?.spanish) turns.slice(2).forEach((t, i) => { if (/\b(what's|we have|which works|do you|sounds good|you're booked)\b/i.test(t.ai)) flags.push(`ENGLISH REPLY TO A SPANISH LEAD t${i + 2}: ${t.ai}`) })
      const dead = new Set(["appointment_booked", "closed", "closed_won", "closed_lost", "lost", "unqualified"])
      if (fin.pending.length && (dead.has(fin.status) || fin.ai_paused)) flags.push(`FOLLOW-UPS PENDING ON ${fin.status}: ${fin.pending.join(", ")}`)

      const result = { id, expect: sc.expect, turns, errors, flags, final: fin }
      mkdirSync(OUT, { recursive: true })
      writeFileSync(`${OUT}/${id}.json`, JSON.stringify(result, null, 1))
      const lines = [`══ ${id} ══\nEXPECT: ${sc.expect}`]
      for (const t of turns) {
        if (t.in) lines.push(`LEAD: ${t.in}`)
        lines.push(`${t.who === "lead" ? "AI  " : t.who.toUpperCase()}: ${t.ai}`)
        if (t.tools.length) lines.push(`      tools: ${t.tools.map((x: any) => `${x.name}${x.forced ? "(forced)" : ""} ${JSON.stringify(x.input).slice(0, 140)}`).join(" ; ")}`)
        lines.push(`      stage=${t.snap.stage}${t.snap.tagged ? " TAG:needs-attention" : ""}${t.snap.ai_paused ? " PAUSED" : ""} addr=${t.snap.address ?? "-"} job=${t.snap.job_type ?? "-"}${t.snap.appts.length ? ` appts=${JSON.stringify(t.snap.appts.map((a: any) => `${a.when} ${a.status}`))}` : ""}${t.snap.pending.length ? ` followups=${t.snap.pending.length}` : ""}`)
        for (const x of t.texts) lines.push(`      would-send: ${x.slice(0, 420)}`)
      }
      lines.push(`── final: ${JSON.stringify({ stage: fin.stage, needs_attention_tag: fin.tagged, paused: fin.ai_paused, name: fin.name, address: fin.address, zip: fin.zip, job: fin.job_type, lang: fin.language })}`)
      lines.push(`── answers: ${JSON.stringify(fin.qualification)}`)
      lines.push(`── attention: ${JSON.stringify(fin.attention)}   notes: ${fin.notes ?? "(none)"}`)
      lines.push(`── pending follow-ups: ${fin.pending.join(" | ") || "(none)"}`)
      lines.push(flags.length ? `── FLAGS:\n${flags.map((f) => `   ! ${f}`).join("\n")}` : "── flags: none")
      if (errors.length) lines.push(`── ERRORS:\n${errors.join("\n")}`)
      writeFileSync(`${OUT}/${id}.txt`, lines.join("\n") + "\n")
      process.stdout.write(`done ${id} (${flags.length} flags${errors.length ? `, ${errors.length} errors` : ""})\n`)
    } finally {
      if (!keep) await wipeLead(lead.id)
    }
  }

  const args = process.argv.slice(2)
  const ids = args.length ? args : Object.keys(ALL)
  const caps = ids.filter((k) => k.startsWith("cap_")).sort()
  const queue = ids.filter((k) => !k.startsWith("cap_"))
  mkdirSync(OUT, { recursive: true })
  const nWorkers = Math.min(Number(process.env.SIM_PARALLEL ?? 4), Math.max(queue.length, 1))
  const companies: string[] = []
  try {
    for (let i = 0; i < nWorkers + (caps.length ? 1 : 0); i++) companies.push(await cloneCompany())
    const work = companies.slice(0, nWorkers).map(async (company) => {
      while (queue.length) {
        const id = queue.shift()!
        try { await runOne(company, id) } catch (e: any) { writeFileSync(`${OUT}/${id}.txt`, `══ ${id} ══ CRASHED\n${e?.stack ?? e}\n`); process.stdout.write(`CRASH ${id}\n`) }
      }
    })
    // The capacity pair shares one calendar, in order: the second must not get the first one's window.
    const capWork = (async () => {
      for (const id of caps) {
        try { await runOne(companies[nWorkers], id, true) } catch (e: any) { writeFileSync(`${OUT}/${id}.txt`, `══ ${id} ══ CRASHED\n${e?.stack ?? e}\n`); process.stdout.write(`CRASH ${id}\n`) }
      }
    })()
    await Promise.all([...work, capWork])
  } finally {
    for (const c of companies) await dropCompany(c).catch((e) => process.stderr.write(`cleanup of ${c} failed: ${e?.message}\n`))
  }
}
main().then(() => process.exit(0)).catch((e) => { process.stderr.write(String(e?.stack ?? e)); process.exit(1) })
