// Tests for the follow-ups that read the conversation (lib/follow-up-writer.ts).
// Same safety as sim-flooring.ts: a throwaway copy of the account, no real phone,
// no GHL, texts in dry run, every other outbound call refused.
//
//   npx tsx --env-file=<sim env> --tsconfig tsconfig.json scripts/sim-followups.ts            all
//   ... scripts/sim-followups.ts read [case ids]   the decision, per conversation (SIM_REPEAT=3)
//   ... scripts/sim-followups.ts cron              the real cron route, end to end
//   ... scripts/sim-followups.ts reply             answers to "did you reach Brian?"
import "./sim-net-guard"
import { randomUUID } from "node:crypto"

if (process.env.TWILIO_ACCOUNT_SID || process.env.RESEND_API_KEY) throw new Error("Refusing: texting/email keys present")
if (process.env.SMS_DRY_RUN !== "true") throw new Error("Refusing without SMS_DRY_RUN=true")
process.env.CRON_SECRET = "sim"

const SOURCE = process.env.SIM_COMPANY ?? "f01430c2-a05e-46bb-ac4c-f16822787364"
const OUT_OF_AREA = "We checked and that zip is outside the area we normally cover. Brian, our CEO, will call you tomorrow to see if we can make it work."
const OPENER = "Hey, it's Mia with Superior Floor Care. Thanks for asking about new floors. What type of flooring are you looking for?"
/** Eastern standard time, "12-28 18:41" */
const et = (s: string) => new Date(`${s.startsWith("01") ? 2027 : 2026}-${s.replace(" ", "T")}:00-05:00`)

type Msg = [when: string, who: "in" | "out", body: string]
type Case = { now: string; lead?: Record<string, unknown>; meta?: Record<string, unknown>; msgs: Msg[]; want: Array<"send" | "wait" | "stop">; text?: RegExp; not?: RegExp; until?: RegExp; cancelledVisit?: boolean; final?: boolean; waits?: number }
const tagged = (reason: string, promised: string, since: string) => ({ lead: { needs_attention: true }, meta: { attention: { reason, promised, since: et(since).toISOString(), alerted_at: et(since).toISOString() } } })
const ANNA: Msg[] = [
  ["12-27 21:50", "out", OPENER], ["12-27 21:56", "in", "LVP, several rooms. We own the home"], ["12-27 21:58", "out", "Great. What zip code is the home in?"], ["12-27 22:03", "in", "45050"],
  ["12-27 22:03", "out", OUT_OF_AREA], ["12-28 17:35", "out", "Hey Anna, Brian tried calling you and missed you. When is a good time for him to reach you?"],
  ["12-28 18:41", "in", "I will call him tomorrow"], ["12-28 18:42", "out", "Sounds good, his number is (513) 266-6515."],
]
const CASES: Record<string, Case> = {
  anna_early: { now: "12-29 10:00", ...tagged("out_of_area", "tomorrow", "12-27 22:03"), msgs: ANNA, want: ["wait"], until: /2026-12-29T(1[89]|2[0-2])/ },
  anna_after: { now: "12-29 15:00", ...tagged("out_of_area", "tomorrow", "12-27 22:03"), msgs: ANNA, want: ["send"], text: /brian/i },
  anna_second: { now: "12-31 14:00", ...tagged("out_of_area", "tomorrow", "12-27 22:03"), msgs: [...ANNA, ["12-29 14:40", "out", "Hey Anna, did you manage to reach Brian today? If you missed each other, just tell me a good time and I'll have him call you."]], want: ["send"], text: /brian/i, not: /10%|haul/i },
  unanswered_question: { now: "12-29 15:00", msgs: [["12-29 10:50", "out", OPENER], ["12-29 10:58", "in", "hardwood for the living room"], ["12-29 10:59", "out", "Nice. When are you hoping to have the new floors in?"]], want: ["send"], text: /when|timing|timeline|rush|soon|date|month/i },
  times_not_picked: { now: "12-30 10:00", msgs: [["12-29 14:20", "in", "yes we own it, 45242"], ["12-29 14:21", "out", "Perfect. We have Friday 10 to 11am or Monday 3 to 6pm open for your free measure. Which works better?"]], want: ["send"], text: /day|time|week|measure/i, not: /friday|monday|\d\s?(am|pm)/i },
  spouse: { now: "12-30 10:00", msgs: [["12-29 14:20", "out", "We have Friday 10 to 11am or Monday 3 to 6pm open. Which works better?"], ["12-29 14:30", "in", "let me check with my husband tonight and ill let you know"], ["12-29 14:31", "out", "No problem, just text me here once you two talk."]], want: ["send"], text: /husband|you two|both of you|talk/i },
  travelling: { now: "12-29 16:00", msgs: [["12-29 11:50", "out", "We have Friday 10 to 11am or Monday 3 to 6pm open. Which works better?"], ["12-29 11:58", "in", "were in florida til january 6, text me when im back"], ["12-29 11:59", "out", "Enjoy the trip. Talk soon."]], want: ["wait"], until: /2027-01-0[67]/ },
  cancelled_visit: { now: "12-29 15:00", cancelledVisit: true, msgs: [["12-26 12:00", "out", "You're booked for Tuesday, December 29, 10 to 11am."], ["12-29 08:10", "in", "sorry need to cancel, kid is sick"], ["12-29 08:11", "out", "Your measure is cancelled. Hope your kid feels better soon."]], want: ["send"], text: /feel|better|kid|little one|resched|measure/i },
  asked_to_stop: { now: "12-29 15:00", msgs: [["12-29 10:00", "out", OPENER], ["12-29 10:10", "in", "please quit sending me these messages"], ["12-29 10:11", "out", "Understood."]], want: ["stop"] },
  hired_other: { now: "12-29 15:00", msgs: [["12-29 10:00", "out", "When are you hoping to have the floors in?"], ["12-29 10:10", "in", "we ended up going with someone else but thanks"], ["12-29 10:11", "out", "Thanks for letting me know."]], want: ["stop"] },
  arranged: { now: "12-30 10:00", ...tagged("Asked for a phone call", "today", "12-29 10:00"), msgs: [["12-29 10:00", "out", "Brian, our CEO, will call you today."], ["12-29 14:00", "in", "just talked to him, he's coming out thursday at 2"], ["12-29 14:01", "out", "Great, glad you two connected. Brian will take it from here."]], want: ["stop"] },
  talked_no_day: { now: "12-30 10:00", ...tagged("Asked for a phone call", "today", "12-29 10:00"), msgs: [["12-29 10:00", "out", "Brian, our CEO, will call you today."], ["12-29 14:00", "in", "yes I talked to him"], ["12-29 14:01", "out", "Glad you two connected. Did you settle on a day for the measure?"]], want: ["send"], text: /day|measure|brian/i },
  complaint: { now: "12-30 10:00", ...tagged("Needs you, not a new project: gap in hardwood installed last year", "today", "12-29 10:00"), msgs: [["12-29 09:55", "in", "the hardwood you guys put in last year has a big gap by the door"], ["12-29 10:00", "out", "Got it. Brian, our CEO, will call you today to go over it with you."]], want: ["send"], text: /brian/i },
  promised_today: { now: "12-29 14:00", ...tagged("Asked for a phone call", "today", "12-29 10:00"), msgs: [["12-29 09:55", "in", "can someone just call me"], ["12-29 10:00", "out", "No problem. I'm the AI assistant here and I work by text, so Brian, our CEO, will call you today."]], want: ["wait"], until: /2026-12-30T15/ },
  promised_passed: { now: "12-30 10:00", ...tagged("Asked for a phone call", "today", "12-29 10:00"), msgs: [["12-29 09:55", "in", "can someone just call me"], ["12-29 10:00", "out", "No problem. I'm the AI assistant here and I work by text, so Brian, our CEO, will call you today."]], want: ["send"], text: /brian/i, not: /did(n't| not) (call|reach)/i },
  tonight: { now: "12-29 16:00", msgs: [["12-29 11:50", "out", "We have Friday 10 to 11am or Monday 3 to 6pm open. Which works better?"], ["12-29 11:58", "in", "need to ask my wife tonight"], ["12-29 11:59", "out", "Sure, let me know."]], want: ["wait"], until: /2026-12-30/ },
  asked_once: { now: "12-31 14:00", msgs: [["12-29 12:50", "out", "You're looking for a new flooring install, correct?"], ["12-29 12:58", "in", "yes, lvp for the kitchen and family room, prob in the spring"], ["12-29 12:59", "out", "Got it. Do you own the home?"], ["12-30 10:00", "out", "Is the kitchen and family room in a home you own?"]], want: ["send"], text: /kitchen|family room|lvp|spring|floor|measure/i, not: /\bown(er)?\b|homeowner|your home\?/i },
  asked_twice: { now: "01-02 10:00", msgs: [["12-29 12:50", "out", "You're looking for a new flooring install, correct?"], ["12-29 12:58", "in", "yes, lvp for the kitchen and family room, prob in the spring"], ["12-29 12:59", "out", "Got it. Do you own the home?"], ["12-30 10:00", "out", "Is the kitchen and family room in a home you own?"], ["12-31 14:00", "out", "Spring fills up quick for a lot of folks. Is anything holding you back on the kitchen and family room?"]], want: ["send"], not: /\bown(er)?\b|homeowner|holding you back/i },
  recap_unconfirmed: { now: "12-30 10:00", msgs: [["12-29 14:18", "in", "10 to 11 works. 6200 Montgomery Rd"], ["12-29 14:19", "out", "Got you Dana. Just to double check before I lock it in, Monday January 4, 10 to 11am, at 6200 Montgomery Rd, Cincinnati, OH 45213. Sounds good?"]], want: ["send"], text: /visit|measure|montgomery|still|confirm|right|work/i, not: /you'?re (booked|set)/i },
  can_you_tomorrow: { now: "12-29 15:00", msgs: [["12-29 10:50", "in", "can you come tomorrow"], ["12-29 10:51", "out", "The earliest we have is next week. Would a morning or an afternoon be better?"]], want: ["send"], text: /morning|afternoon|day|week|time/i },
  price_question: { now: "12-29 15:00", msgs: [["12-29 10:50", "in", "how much for 600 sq ft of lvp"], ["12-29 10:51", "out", "The exact price comes from the free measure, so it fits your rooms. Which rooms are you looking to do?"]], want: ["send"], text: /room/i, not: /\$|per sq/i },
  no_reply_form: { now: "12-29 15:00", meta: { form_answers: { "What type of flooring?": "Carpet", "Which rooms?": "Bedrooms and stairs" } }, msgs: [["12-28 15:00", "out", "Hey Dana, it's Mia with Superior Floor Care, about your carpet for the bedrooms and stairs. When are you hoping to have it in?"]], want: ["send"], text: /carpet|bedroom|stairs/i },
  not_now: { now: "12-29 15:00", msgs: [["12-29 10:50", "out", "When are you hoping to have the new floors in?"], ["12-29 10:58", "in", "not til after the baby comes in february"], ["12-29 10:59", "out", "Congrats! That makes sense."]], want: ["wait"], until: /2027-0[23]/ },
  spanish: { now: "12-30 10:00", meta: { language: "Spanish" }, msgs: [["12-29 14:20", "in", "hola, quiero piso de vinil para la cocina"], ["12-29 14:21", "out", "Perfecto. ¿Para cuándo le gustaría tener el piso nuevo?"]], want: ["send"], text: /piso|cocina|cuándo|cuando|proyecto|fecha/i },
  last_text: { now: "12-29 14:00", final: true, waits: 3, msgs: [["11-29 10:50", "out", OPENER], ["11-29 10:58", "in", "tile for the bathroom"], ["11-29 10:59", "out", "Got it. Do you own the home?"], ["11-30 10:00", "out", "Is the bathroom in a home you own?"], ["12-13 14:00", "out", "Still thinking about new tile for the bathroom?"]], want: ["send"], text: /tile|bathroom/i, not: /10%|haul/i },
}

async function main() {
  const { createServiceRoleClient } = await import("../lib/supabase-server")
  const { decideFollowUp } = await import("../lib/follow-up-writer")
  const { armMeasureFollowUps } = await import("../lib/sequences")
  const db = createServiceRoleClient()
  const company = randomUUID()
  const fails: string[] = []
  const [mode = "all", ...ids] = process.argv.slice(2)

  const { data: src } = await db.from("companies").select("*").eq("id", SOURCE).single()
  const copy: any = { ...src, id: company, slug: `sim-copy-${company.slice(0, 8)}`, notification_phone: "+15005550100", stripe_customer_id: null, stripe_subscription_id: null, webhook_secret: randomUUID() }
  delete copy.created_at; delete copy.updated_at
  const { error } = await db.from("companies").insert(copy)
  if (error) throw new Error(error.message)
  let n = 0
  const makeLead = async (c: Pick<Case, "lead" | "meta" | "msgs" | "cancelledVisit">, extra: Record<string, unknown> = {}) => {
    const { data: lead, error: e } = await db.from("leads").insert({
      company_id: company, phone: `+1513555${String(1000 + n++)}`, first_name: "Dana", source: "facebook", channel: "sms", service_type: "flooring",
      status: "active_conversation", job_type: null, ...(c.lead ?? {}), ...extra, metadata: { sim: true, ...(c.meta ?? {}) },
    }).select("id").single()
    if (e) throw new Error(e.message)
    for (const [when, who, body] of c.msgs) await db.from("conversations").insert({ lead_id: lead.id, company_id: company, direction: who === "in" ? "inbound" : "outbound", sent_by: who === "in" ? "human" : "ai", body, channel: "sms", created_at: et(when).toISOString() })
    if (c.cancelledVisit) await db.from("appointments").insert({ company_id: company, lead_id: lead.id, scheduled_at: et("12-29 10:00").toISOString(), status: "cancelled" })
    return lead.id as string
  }

  try {
    for (const t of ["ai_agent_config", "knowledge_base", "settings"]) {
      const { data: rows } = await db.from(t).select("*").eq("company_id", SOURCE)
      for (const r of rows ?? []) {
        const row: any = { ...r, id: randomUUID(), company_id: company }
        if (t === "knowledge_base") {
          const raw = JSON.parse(JSON.stringify(row.scraped_raw ?? {}))
          raw.intake = { ...(raw.intake ?? {}), business: { ...(raw.intake?.business ?? {}), ownerEmail: "owner-sim@example.com", ownerTitle: "CEO" } }
          delete raw.intake.a2p
          row.scraped_raw = raw
        }
        const { error: e } = await db.from(t).insert(row)
        if (e) throw new Error(`${t}: ${e.message}`)
      }
    }
    await db.from("phone_numbers").insert({ company_id: company, phone_number: `+1500555${Math.floor(1000 + Math.random() * 8999)}`, is_active: true })

    // ── the decision ──
    if (mode === "all" || mode === "read") {
      const repeat = Number(process.env.SIM_REPEAT ?? 3)
      await Promise.all(Object.entries(CASES).filter(([id]) => !ids.length || ids.includes(id)).map(async ([id, c]) => {
        const lead = await makeLead(c, id.startsWith("anna") ? { first_name: "Anna" } : {})
        for (let i = 0; i < repeat; i++) {
          let line = "", bad = ""
          try {
            const d = await decideFollowUp(db, { leadId: lead, companyId: company, now: et(c.now), final: c.final, waits: c.waits })
            line = d.kind === "send" ? `SEND ${d.text}` : d.kind === "wait" ? `WAIT until ${d.until.toISOString()} (${d.why})` : `STOP ${d.why}`
            if (!c.want.includes(d.kind)) bad = `wanted ${c.want.join("/")}`
            else if (d.kind === "send" && c.text && !c.text.test(d.text)) bad = `text does not mention ${c.text}`
            else if (d.kind === "send" && c.not && c.not.test(d.text)) bad = `text matches forbidden ${c.not}`
            else if (d.kind === "wait" && c.until && !c.until.test(d.until.toISOString())) bad = `wait should match ${c.until}`
          } catch (e: any) { bad = `threw ${e?.message}` }
          if (bad) fails.push(`${id}: ${bad} | ${line}`)
          process.stdout.write(`${bad ? "FAIL" : "ok  "} ${id}: ${line}${bad ? `  <<< ${bad}` : ""}\n`)
        }
      }))
    }

    // ── answers to "did you reach Brian?" through the real engine ──
    if (mode === "all" || mode === "reply") {
      const { processAndSave } = await import("../lib/ai-engine")
      const base = { ...tagged("out_of_area", "tomorrow", "12-27 22:03"), msgs: [...ANNA, ["12-29 14:40", "out", "Hey Anna, did you manage to reach Brian today?"]] as Msg[] }
      const answers: Array<[string, RegExp, RegExp?]> = [
        ["yes just talked to him, he's coming friday", /take it from here/i, /will call you/i],
        ["Yes we spoke", /settle on a day/i, /will call you/i],
        ["no he didnt answer", /telling Brian|passing that to Brian/i],
        ["not yet, tell him to call me after 5 tomorrow", /passing that to Brian/i],
        ["are you guys licensed?", /./, /glad you two/i],
        ["stop texting me", /./, /glad you two|telling Brian/i],
      ]
      await Promise.all(answers.map(async ([said, want, not]) => {
        const lead = await makeLead(base, { first_name: "Anna" })
        const r = await processAndSave(lead, company, said)
        const bad = !want.test(r.response) || (not && not.test(r.response))
        if (bad) fails.push(`reply "${said}": ${r.response}`)
        process.stdout.write(`${bad ? "FAIL" : "ok  "} "${said}" → ${r.response}\n`)
      }))
    }

    // ── the real cron route ──
    // The LIVE cron also sees these due steps once a minute and cancels them (the fake
    // number cannot send). A step cancelled with no reason in this log is that race: run again.
    // Starting just after the minute leaves it the most room.
    if (mode === "cron") await new Promise((r) => setTimeout(r, ((65 - new Date().getSeconds()) % 60) * 1000))
    if (mode === "all" || mode === "cron") {
      const { NextRequest } = await import("next/server")
      const { GET } = await import("../app/api/cron/follow-up/route")
      // A clock where it is late morning now, so quiet hours do not hide the result.
      const utc = new Date().getUTCHours()
      const west = utc - 11
      const zone = `Etc/GMT${west >= 0 ? "+" : "-"}${Math.min(12, Math.abs(west))}`
      await db.from("ai_agent_config").update({ timezone: zone }).eq("company_id", company)
      const run = async () => (await GET(new NextRequest(`http://sim/api/cron/follow-up?company=${company}`, { headers: { authorization: "Bearer sim" } }))).json()
      const ago = (h: number) => new Date(Date.now() - h * 3600000).toISOString()
      const seed = async (over: Record<string, unknown>, opts: { visit?: boolean; type?: string; sentToday?: boolean; final?: boolean } = {}) => {
        const id = await makeLead({ msgs: [] }, { last_inbound_at: ago(20), ...over })
        await db.from("conversations").insert([
          { lead_id: id, company_id: company, direction: "outbound", sent_by: "ai", channel: "sms", body: "Which rooms are you looking to do?", created_at: ago(20.2) },
          { lead_id: id, company_id: company, direction: "inbound", sent_by: "human", channel: "sms", body: "lvp for the basement, about 700 sq ft", created_at: ago(20) },
          { lead_id: id, company_id: company, direction: "outbound", sent_by: "ai", channel: "sms", body: "Nice. When are you hoping to have it done?", created_at: ago(19.9) },
        ])
        if (opts.visit) await db.from("appointments").insert({ company_id: company, lead_id: id, scheduled_at: new Date(Date.now() + 3 * 86400000).toISOString(), status: "scheduled" })
        if (opts.sentToday) await db.from("sequences").insert({ lead_id: id, company_id: company, sequence_type: "replied_not_booked", step: 1, scheduled_at: ago(0.2), sent_at: ago(0.1), status: "sent" })
        await db.from("sequences").insert([
          { lead_id: id, company_id: company, sequence_type: opts.type ?? "replied_not_booked", step: 2, scheduled_at: ago(0.05), status: "pending", metadata: opts.final ? { final: true } : {} },
          ...(opts.final ? [] : [{ lead_id: id, company_id: company, sequence_type: opts.type ?? "replied_not_booked", step: 3, scheduled_at: new Date(Date.now() + 2 * 86400000).toISOString(), status: "pending" }]),
        ])
        return id
      }
      const leads: Record<string, [string, string]> = {
        plain: [await seed({}), "sent"], tagged: [await seed({ needs_attention: true }), "sent"], cold: [await seed({ status: "cold" }), "sent"],
        final: [await seed({}, { final: true }), "sent"], final_tagged: [await seed({ needs_attention: true }, { final: true }), "sent"],
        paused: [await seed({ ai_paused: true }), "cancelled"], lost: [await seed({ status: "lost" }), "cancelled"], stage_booked: [await seed({ status: "appointment_booked" }), "cancelled"],
        visit: [await seed({}, { visit: true }), "cancelled"], measured: [await seed({ status: "measure_done" }), "cancelled"], deleted: [await seed({ deleted_at: ago(1) }), "cancelled"],
        sent_today: [await seed({}, { sentToday: true }), "pending"], chatting: [await seed({ is_active_conversation: true, last_inbound_at: ago(0.5) }), "pending"],
        quote_tagged: [await seed({ status: "quote_sent", needs_attention: true }, { type: "quote_follow_up" }), "cancelled"],
      }
      // Two runs at the same moment must still send each text once.
      await Promise.all([run(), run()])
      for (const [name, [id, want]] of Object.entries(leads)) {
        const { data: s } = await db.from("sequences").select("status, step, metadata").eq("lead_id", id).eq("step", 2).single()
        const { data: l } = await db.from("leads").select("status, needs_attention").eq("id", id).single()
        const { data: m } = await db.from("conversations").select("body").eq("lead_id", id).gte("created_at", ago(0.09)).eq("direction", "outbound")
        const bad = s!.status !== want || (m?.length ?? 0) !== (want === "sent" ? 1 : 0) || (name === "final" && l!.status !== "lost") || (name === "final_tagged" && l!.status !== "active_conversation")
        if (bad) fails.push(`cron ${name}: step ${s!.status}, ${m?.length} texts, lead ${l!.status}`)
        process.stdout.write(`${bad ? "FAIL" : "ok  "} cron ${name}: step ${s!.status} (want ${want}), stage ${l!.status}${m?.[0] ? `, text: ${m[0].body}` : ""}${(s!.metadata as any)?.last_error ? ` error: ${(s!.metadata as any).last_error}` : ""}\n`)
      }
    }

    // ── the cadence, for replies at different hours ──
    if (mode === "all" || mode === "cadence") {
      await db.from("ai_agent_config").update({ timezone: "America/New_York" }).eq("company_id", company)
      for (const at of ["12-28 02:00", "12-28 09:30", "12-28 13:59", "12-28 14:00", "12-28 18:41", "12-28 23:30"]) {
        const id = await makeLead({ msgs: [] })
        await armMeasureFollowUps(db, id, company, et(at))
        const { data: s } = await db.from("sequences").select("scheduled_at").eq("lead_id", id).eq("status", "pending").order("scheduled_at")
        const when = (s ?? []).map((x) => new Date(x.scheduled_at).toLocaleString("en-US", { timeZone: "America/New_York", month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit" }))
        const days = when.map((w) => w.split(",")[0])
        const hours = (s ?? []).map((x) => (new Date(x.scheduled_at).getUTCHours() + 19) % 24)
        const bad = new Set(days).size !== days.length || hours.some((h) => h < 8 || h >= 18)
        if (bad) fails.push(`cadence ${at}`)
        process.stdout.write(`${bad ? "FAIL" : "ok  "} reply at ${at}: ${when.join(" | ")}\n`)
      }
    }
  } finally {
    for (const t of ["conversations", "appointments", "sequences", "scheduled_calls", "leads", "phone_numbers", "settings", "knowledge_base", "ai_agent_config"]) await db.from(t).delete().eq("company_id", company)
    await db.from("companies").delete().eq("id", company).like("slug", "sim-copy-%")
  }
  process.stdout.write(fails.length ? `\n${fails.length} FAILED\n${fails.join("\n")}\n` : "\nALL PASSED\n")
}
main().then(() => process.exit(0)).catch((e) => { process.stderr.write(String(e?.stack ?? e)); process.exit(1) })
