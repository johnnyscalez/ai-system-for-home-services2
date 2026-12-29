// Follow-ups that pick up the actual conversation.
//
// Rule (Jonathan, 2026-12-29): as long as the measure is not booked, a lead gets
// follow-ups, including a lead that was handed to the owner. They stop only when
// the lead asked us to stop or said no, when a person took over the thread, or
// when the measure is booked. And a follow-up is never generic: it relates to
// the last message and to the conversation. Someone who wrote "I'll call him
// tomorrow" is asked, tomorrow afternoon, whether they reached him.
//
// How it works: when a step comes due, one plain model call READS the thread and
// answers with one of three things:
//   send   the text to send now
//   wait   the thread names a moment that has not come yet ("I'll call him
//          tomorrow", "back Monday"): hold the step until just after it
//   stop   the lead asked to stop, said no, or already arranged the visit
// It has NO tools and does not go through the assistant's turn engine, so it can
// never book, move, cancel, tag or change a lead. Everything it returns is
// checked in code below: a wait or a stop must quote the message it is based on,
// and a text that breaks a rule is rewritten once, then not sent at all.
//
// Contractor accounts only. FieldBuilt's own sales tenant keeps its own flow.

import { anthropic } from "@/lib/claude"
import { logUsage } from "@/lib/usage-log"
import { sanitizeAgentText } from "@/lib/agent-text"
import { ownerFrom } from "@/lib/owner-call"
import { leadAnswers, parseRuntimeQuestions } from "@/lib/qualification"
import { localDayTime } from "@/lib/sequences"

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- accepts any Supabase client flavour
type Db = { from: (table: string) => any }

const MODEL = "claude-sonnet-4-6"
const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR
const MAX_CHARS = 280
/** The furthest a follow-up can be held for something the lead said. */
const MAX_WAIT_DAYS = 60
/** After this many holds the step is dropped and the next one takes over. */
export const MAX_WAITS = 3

export type FollowUpDecision =
  | { kind: "send"; text: string; why: string }
  | { kind: "wait"; until: Date; why: string }
  | { kind: "stop"; why: string }

export type ThreadMessage = { direction: string; body: string; created_at: string; sent_by?: string | null }

const norm = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()

const localDate = (d: Date, tz: string) => d.toLocaleDateString("en-CA", { timeZone: tz })
const localHour = (d: Date, tz: string) =>
  Number(new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", hour12: false }).format(d)) % 24
const stamp = (d: Date, tz: string) =>
  d.toLocaleString("en-US", { timeZone: tz, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })

// ── Checks in code ───────────────────────────────────────────────────────────

const GENERIC = /\b(just )?(want(ed)? to make sure|checking in|check in with you|following up|follow(ing)? up on|touching base|circl(e|ing) back|reaching out again)\b/i
const MONEY = /\$\s?\d[\d,.]*|\b\d[\d,.]*\s?(dollars|bucks)\b|\bper (sq|square)\b/gi
const CLOCK = /\b\d{1,2}(:\d{2})?\s*(am|pm)\b|\bnoon\b/gi
const OWNER_PROMISE = /\b(will|is going to|'ll) (call|reach out|contact|text|get back to)( to)? you\b/i
const AVAILABILITY = /\b(open|available) (spots?|slots?|times?|days?|windows?)\b|\b(spots?|slots?) (open|left|available)\b|\bavailability\b/i
const WEEKDAY = /\b(mon|tues|wednes|thurs|fri|satur|sun)days?\b/gi
const BOOKED_CLAIM = /\b(you'?re (all )?(booked|scheduled|set for)|your (measure|visit|appointment) is (booked|set|scheduled|confirmed))\b/i

/** Word overlap between two texts, 0 to 1. */
function similarity(a: string, b: string, ignore: string[] = []): number {
  const words = (t: string) => new Set(norm(t).split(" ").filter((w) => w.length > 2 && !ignore.includes(w)))
  const A = words(a), B = words(b)
  if (!A.size || !B.size) return 0
  let hit = 0
  for (const w of A) if (B.has(w)) hit++
  return hit / Math.min(A.size, B.size)
}

/** Why this text may not be sent, or "" when it may. Exported for the test script. */
export function followUpProblem(text: string, thread: ThreadMessage[], offer: string, chased: ThreadMessage[] = [], anchors: string[] = []): string {
  if (!text) return "the message is empty"
  if (text.length > MAX_CHARS) return `it is ${text.length} characters; keep it under 200`
  if ((text.match(/\?/g) ?? []).length > 1) return "it asks more than one question"
  if (GENERIC.test(text)) return "it uses a generic follow-up phrase (checking in, following up, touching base)"
  const offerText = norm(offer)
  for (const m of text.match(MONEY) ?? []) if (!offerText.includes(norm(m))) return "it mentions money that is not in the company's offer"
  // An hour is fine only when the lead named it; a visit time is never offered here.
  let said = thread.filter((m) => m.direction === "inbound").map((m) => m.body.toLowerCase().replace(/\s+/g, "")).join(" ")
  for (const m of text.match(CLOCK) ?? []) if (!said.includes(m.toLowerCase().replace(/\s+/g, ""))) return "it names a clock time; never offer or repeat visit times"
  // A visit read back to them that they never confirmed ("before I lock it in ... Sounds good?") may be named again.
  const lastOut = [...thread].reverse().find((m) => m.direction === "outbound")?.body ?? ""
  if (/lock it in|sounds? good\?\s*$/i.test(lastOut)) said += ` ${lastOut.toLowerCase().replace(/\s+/g, "")}`
  for (const d of text.match(WEEKDAY) ?? []) if (!said.includes(d.toLowerCase().replace(/s$/, ""))) return `it names ${d}, a day the homeowner did not bring up; never repeat or offer days for the visit`
  const everything = norm(thread.map((m) => m.body).join(" "))
  for (const m of text.match(/\b(\d+|an|one|a couple( of)?|a few|half an)\s?(minutes?|mins?|hours?)\b/gi) ?? []) if (!everything.includes(norm(m))) return `it states "${m}", which nobody said`
  if (/\b(usually|always|normally|typically) (likes?|wants?|has|does|prefers?)\b|\bwould love to\b/i.test(text)) return "it invents what somebody likes or usually does"
  if (AVAILABILITY.test(text)) return "it talks about open times; you do not know the calendar"
  if (OWNER_PROMISE.test(text) && !/\b(if|tell me|let me know|when|good time|want|happy to)\b/i.test(text)) return "it promises that someone will call; ask instead"
  if (BOOKED_CLAIM.test(text)) return "it says a visit is booked, and none is"
  if (/\[\[|\bsystem\b|\binstructions?\b/i.test(text)) return "it contains internal wording"
  if (/\b(lock(s|ed|ing)? in|great (deal|offer)|promo(tion)?|running a|deal going|fill(s|ing)? up|limited)\b/i.test(text)) return "it sounds like an ad; write like a person who remembers their project"
  // A later follow-up still has to be about THEM: their floor, their room, what they said, the person they are waiting on.
  if (chased.length && anchors.length && !anchors.some((a) => ` ${norm(text)} `.includes(` ${a}`))) return `it could be sent to anybody; mention something from their own conversation (${anchors.slice(0, 12).join(", ")})`
  // Follow-ups they left unanswered: the next one has to be a different thought.
  for (const m of chased) if (similarity(text, m.body, anchors) >= 0.6) return `it is the same thought as a follow-up they did not answer ("${m.body.slice(0, 80)}"); say something different`
  for (const m of thread.filter((x) => x.direction === "outbound").slice(-12)) {
    if (similarity(text, m.body) >= 0.8) return `it repeats an earlier message ("${m.body.slice(0, 80)}")`
  }
  return ""
}

/** The quote behind a wait or a stop must really be in the thread. */
function quoted(evidence: unknown, messages: ThreadMessage[]): boolean {
  // Sometimes copied with its label: "[Mon, Dec 28, 3:00 PM] HOMEOWNER: ..."
  const q = typeof evidence === "string" ? norm(evidence.replace(/^\s*\[[^\]]*\]\s*/, "").replace(/^(HOMEOWNER|YOU|COMPANY, A PERSON):\s*/, "")) : ""
  return q.length >= 2 && messages.some((m) => ` ${norm(m.body)} `.includes(` ${q} `))
}

const STOP_REASONS = ["asked_to_stop", "said_no", "chose_someone_else", "visit_already_arranged"] as const

function parseWait(value: unknown, tz: string, now: Date): Date | null {
  const m = typeof value === "string" ? value.match(/^(\d{4}-\d{2}-\d{2})[T ](\d{1,2})/) : null
  if (!m) return null
  const noon = new Date(`${m[1]}T17:00:00Z`)
  if (Number.isNaN(noon.getTime())) return null
  // "January 6" said in December, written with this year's number.
  if (now.getTime() - noon.getTime() > 200 * DAY) noon.setUTCFullYear(noon.getUTCFullYear() + 1)
  // Inside the hours a follow-up may go out (8 to 6), whatever the model wrote.
  return localDayTime(noon, 0, Math.min(17, Math.max(9, Number(m[2]))), tz)
}

/** One model answer, checked. Returns the decision, or what is wrong with it. */
function readDecision(raw: string, ctx: { thread: ThreadMessage[]; chased: ThreadMessage[]; anchors: string[]; offer: string; tz: string; now: Date; mayWait: boolean }): FollowUpDecision | string {
  // The last object is the answer (a second thought comes after the first).
  let p: Record<string, unknown> | null = null
  for (const json of raw.match(/\{[^{}]*\}/g) ?? []) { try { p = JSON.parse(json) } catch { /* not this one */ } }
  if (!p) return "the answer was not a JSON object"
  const why = String(p.why ?? "").slice(0, 200)
  if (p.decision === "stop") {
    if (!(STOP_REASONS as readonly string[]).includes(String(p.stop_reason))) return `stop_reason must be one of ${STOP_REASONS.join(", ")}`
    if (!quoted(p.evidence, ctx.thread.filter((m) => m.direction === "inbound"))) return "a stop needs evidence copied word for word from a homeowner message; without one, send or wait"
    return { kind: "stop", why: `${p.stop_reason}: "${String(p.evidence).slice(0, 120)}"` }
  }
  if (p.decision === "wait") {
    if (!ctx.mayWait) return "waiting is not possible any more: send a message or stop"
    if (!quoted(p.evidence, ctx.thread)) return "a wait needs evidence copied word for word from the conversation; without one, send"
    const until = parseWait(p.wait_until, ctx.tz, ctx.now)
    if (!until) return "wait_until must look like 2026-01-31T15:00"
    if (until.getTime() < ctx.now.getTime() + HOUR) return "wait_until is not in the future: that moment has passed, so send a message about it now"
    if (until.getTime() > ctx.now.getTime() + MAX_WAIT_DAYS * DAY) return { kind: "wait", until: new Date(ctx.now.getTime() + MAX_WAIT_DAYS * DAY), why }
    return { kind: "wait", until, why }
  }
  if (p.decision !== "send") return 'decision must be "send", "wait" or "stop"'
  const text = sanitizeAgentText(String(p.message ?? "").trim())
  const problem = followUpProblem(text, ctx.thread, ctx.offer, ctx.chased, ctx.anchors)
  return problem || { kind: "send", text, why }
}

/**
 * The day the owner's call was promised for, as "YYYY-MM-DD" local.
 * promised is what the lead was told: "today", "tomorrow", "on Monday".
 */
export function promisedDay(promised: string | undefined, since: string | undefined, tz: string): string | null {
  const from = since ? new Date(since) : null
  if (!promised || !from || Number.isNaN(from.getTime())) return null
  const day = (n: number) => new Date(from.getTime() + n * DAY)
  if (promised === "today") return localDate(day(0), tz)
  if (promised === "tomorrow") return localDate(day(1), tz)
  const name = promised.replace(/^on /, "").toLowerCase()
  for (let i = 1; i <= 10; i++) {
    if (day(i).toLocaleDateString("en-US", { timeZone: tz, weekday: "long" }).toLowerCase() === name) return localDate(day(i), tz)
  }
  return null
}

// ── The read ─────────────────────────────────────────────────────────────────

/**
 * Reads the conversation and decides this follow-up. Never writes to the
 * database and never sends. Throws when no acceptable answer came back: the
 * caller retries the step later, and nothing generic goes out in its place.
 */
export async function decideFollowUp(
  db: Db,
  input: {
    leadId: string
    companyId: string
    now?: Date
    /** How many times this step was already held */
    waits?: number
    /** The last text of the cadence */
    final?: boolean
    /** Messages found on the phone line that are not in our records */
    extra?: ThreadMessage[]
  }
): Promise<FollowUpDecision> {
  const now = input.now ?? new Date()
  const [{ data: lead }, { data: company }, { data: cfg }, { data: kb }, { data: appts }, { data: rows }] = await Promise.all([
    db.from("leads").select("first_name, zip, job_type, needs_attention, metadata, notes").eq("id", input.leadId).maybeSingle(),
    db.from("companies").select("name").eq("id", input.companyId).maybeSingle(),
    db.from("ai_agent_config").select("agent_name, timezone, available_days, qualifying_questions").eq("company_id", input.companyId).maybeSingle(),
    db.from("knowledge_base").select("scraped_raw, pricing_info").eq("company_id", input.companyId).maybeSingle(),
    db.from("appointments").select("scheduled_at, status").eq("lead_id", input.leadId).order("created_at", { ascending: false }).limit(3),
    db.from("conversations").select("direction, body, created_at, sent_by").eq("lead_id", input.leadId)
      .or("channel.is.null,channel.neq.voice").order("created_at", { ascending: false }).limit(40),
  ])
  if (!lead) throw new Error("lead not found")

  const tz = (cfg?.timezone as string | null) ?? "America/New_York"
  const thread = ([...((rows ?? []) as ThreadMessage[]), ...(input.extra ?? [])])
    .filter((m) => m.body?.trim())
    .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at))
  if (!thread.length) throw new Error("no conversation to follow up on")

  const meta = (lead.metadata ?? {}) as Record<string, unknown>
  const intake = (((kb?.scraped_raw ?? {}) as Record<string, unknown>).intake ?? {}) as { business?: { ownerName?: string; ownerTitle?: string; businessPhone?: string } }
  const owner = ownerFrom(intake.business ?? null, tz, (cfg?.available_days as string[] | null) ?? null, now)
  const person = owner.first || "someone from the team"
  const offer = String(kb?.pricing_info ?? "").split("\n").filter((l) => /^\s*(IN-HOME MEASURE|CURRENT ADVERTISED OFFER|OTHER OFFERS):/.test(l)).join("\n")
  const answers: Record<string, string> = { ...(lead.job_type ? { project_type: String(lead.job_type).replace(/_/g, " ") } : {}), ...leadAnswers(lead.metadata) }
  const missing = parseRuntimeQuestions(cfg?.qualifying_questions).filter((q) => q.required && !answers[q.key]).map((q) => q.question)
  const attention = (meta.attention ?? {}) as { reason?: string; promised?: string; since?: string }
  const form = meta.form_answers && typeof meta.form_answers === "object" ? JSON.stringify(meta.form_answers).slice(0, 800) : ""
  const cancelled = (appts ?? [])[0]?.status === "cancelled"

  const lastIn = [...thread].reverse().find((m) => m.direction === "inbound")
  const since = lastIn ? Date.parse(lastIn.created_at) : Date.parse(thread[0].created_at)
  // The reply that answered them is not a follow-up; what came more than half an hour later is.
  const chased = thread.filter((m) => m.direction === "outbound" && Date.parse(m.created_at) > since + 30 * 60 * 1000)
  const mayWait = (input.waits ?? 0) < MAX_WAITS

  // Told "Brian will call you today" and nothing said since: let that day pass
  // first. Settled here, no model call.
  if (lead.needs_attention && mayWait && attention.since && (!lastIn || Date.parse(lastIn.created_at) <= Date.parse(attention.since) + 60 * 1000)) {
    const promised = promisedDay(attention.promised, attention.since, tz)
    if (promised && promised >= localDate(now, tz)) {
      return { kind: "wait", until: localDayTime(new Date(`${promised}T17:00:00Z`), 1, 10, tz), why: `the owner's call was promised for ${promised}` }
    }
  }

  // Words that make a text theirs: what they wrote, what is on file, who they wait on.
  const plainWords = new Set("that this with have what when where your youre just like want need would could about from they them there then than yeah okay sure please thanks thank know good great here some will been were does dont didnt cant wont looking floor floors flooring home house work works time measure free next over into only also really still think back much more very other which text message call yes".split(" "))
  const anchors = [...new Set(norm([
    ...thread.filter((m) => m.direction === "inbound").map((m) => m.body),
    ...["project_type", "project_size", "timeline"].map((k) => answers[k] ?? ""), form.replace(/"[^"]*":/g, " "),
  ].join(" ")).split(" ").filter((w) => w.length > 2 && !/^\d+$/.test(w) && !plainWords.has(w)))]
  if (lead.needs_attention && owner.first) anchors.unshift(owner.first.toLowerCase())

  // "I will call him tomorrow", in so many words: until 3 PM of that day there is
  // nothing to ask yet. Settled here; every other wording is the reader's call.
  if (lastIn && mayWait && !chased.length && /\b(i'?ll|i will|i'?m going to|i'?m gonna|let me|gonna)\b[^.?!]*\btomorrow\b|\btomorrow\b[^.?!]*\b(i'?ll|i will)\b/i.test(lastIn.body)) {
    const until = localDayTime(new Date(lastIn.created_at), 1, 15, tz)
    if (until.getTime() > now.getTime()) return { kind: "wait", until, why: `they said "${lastIn.body.slice(0, 100)}"` }
  }

  // The advertised offer is for bigger projects: a small one is not told about it.
  const size = `${answers.project_size ?? ""} ${form} ${thread.filter((m) => m.direction === "inbound").map((m) => m.body).join(" ")}`
  const smallJob = /under 500|\bbathroom\b|\bhallway\b|\b(one|a|single|small|1) (small )?(room|bedroom|closet)\b|\b[1-4]?\d{2}\s?(sq|square)/i.test(size) && !/several|whole|\b([5-9]\d{2}|\d,?\d{3})\s?(sq|square)/i.test(size)

  const today = localDate(now, tz)
  const dayName = (d: Date) => {
    const n = Math.round((Date.parse(today) - Date.parse(localDate(d, tz))) / DAY)
    return n === 0 ? "TODAY" : n === 1 ? "YESTERDAY" : `${n} DAYS AGO`
  }

  const prompt = [
    `You are ${cfg?.agent_name || "the assistant"}, texting for ${company?.name || "a flooring company"}, a flooring company. A homeowner has gone quiet and their free in-home measure is not booked. Read the conversation and decide the next follow-up text.`,
    `RIGHT NOW IT IS ${now.toLocaleDateString("en-US", { timeZone: tz, weekday: "long", month: "long", day: "numeric", year: "numeric" })}, ${now.toLocaleTimeString("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" })}. Tomorrow is ${localDate(new Date(now.getTime() + DAY), tz)} (all times below are the homeowner's local time).`,
    `THE HOMEOWNER: ${lead.first_name || "no name on file"}${lead.zip ? `, zip ${lead.zip}` : ""}. What they told us: ${Object.entries(answers).map(([k, v]) => `${k}: ${v}`).join("; ") || "nothing yet"}.${form ? ` Form they filled in: ${form}` : ""}`,
    lead.needs_attention
      ? `WHERE IT STANDS: this lead was handed to ${person}, the company's ${owner.title}, who is supposed to speak with them by phone.${attention.reason ? ` Why: ${attention.reason === "out_of_area" ? "their home is outside the area the company normally covers" : attention.reason === "calendar_full" ? "no open time was found" : attention.reason}.` : ""}${attention.promised && attention.since ? ` On ${stamp(new Date(attention.since), tz)} they were told ${person} would call ${attention.promised}.` : ""} You do not know whether they have spoken since. The goal of your text is that the two of them connect.`
      : `WHERE IT STANDS: still in conversation with you. The goal of your text is to get the conversation going again from the exact point where it stopped, toward booking the measure.${missing.length ? ` Still unanswered: ${missing.slice(0, 3).join(" / ")}` : " Everything needed is answered, so the next step is picking a day."}`,
    cancelled ? "They had a measure on the calendar and it was cancelled. Nothing is booked now." : "",
    offer && !smallJob && !lead.needs_attention && chased.length > 0 && !chased.some((m) => /%|haul/i.test(m.body)) ? `COMPANY OFFER (one possible new angle, in half a sentence at most, tied to their own project; leave it out if the project is under 500 sq ft or you already mentioned it; say it as its own notes tell you to):\n${offer}` : "",
    `THE CONVERSATION (oldest first):\n${thread.map((m) => `[${dayName(new Date(m.created_at))}, ${stamp(new Date(m.created_at), tz)}] ${m.direction === "inbound" ? "HOMEOWNER" : m.sent_by === "person" ? "COMPANY, A PERSON" : "YOU"}: ${m.body}`).join("\n")}`,
    `FOLLOW-UPS ALREADY SENT SINCE ${lastIn ? "THEIR LAST MESSAGE" : "THE FIRST TEXT (they have never replied)"}: ${chased.length}${input.final ? ". This is the LAST one: make it easy to say yes, not now or no." : "."}${chased.length ? ` They did not answer: ${chased.slice(-4).map((m) => `"${m.body}"`).join(" / ")}. ${lead.needs_attention ? "Asking the same thing again in other words will not work either." : "Do not ask for that same piece of information again, in any wording."} Stay on their project, but bring a different thought${lead.needs_attention ? `: offer to have ${person} call them at a time that suits them, or ask if they still want the project done` : ": how easy the free measure is, whether something is holding them back, or whether the timing changed"}. Name their own floor, room or plan in it.` : ""}`,
    `Answer with ONLY a JSON object:
{"open_point": "<the last thing left open between you: the question they did not answer, or what they said they would do>", "moment": "<if a message names a time (tomorrow, tonight, January 6): the calendar date it means, counted from the day THAT message was sent, and whether it is still ahead of right now; else none>", "decision": "send" | "wait" | "stop", "message": "<the text, only for send>", "wait_until": "<YYYY-MM-DDTHH:00 local, only for wait>", "stop_reason": "asked_to_stop" | "said_no" | "chose_someone_else" | "visit_already_arranged", "evidence": "<for wait and stop: the exact words from the conversation it rests on>", "why": "<one short sentence>"}

DECIDING
- send is the normal answer.
- wait ONLY when the conversation names a moment that has not passed yet: something they said they would do or be ("I'll call him tomorrow", "back on Monday", "after the holidays"), a time they are putting the whole project off to ("not til after the baby comes in February": do not chase them before then), or a call from ${person} that is agreed for later. "Tomorrow" in a message from YESTERDAY means today. Set wait_until to a sensible hour soon AFTER it: for "tomorrow" about 3pm that day; for "tonight" 10am the next day; for a month or season, its first week. If that moment has already passed, do not wait: send a text that asks about exactly that. If a follow-up already asked about it, do not wait for it again.
- stop ONLY when the homeowner asked for no more texts, said no to the project or the company, hired someone else, or said the visit is already set up with ${person}. Being quiet, busy, unsure, or outside the area is not a stop. Having spoken to ${person} without setting a day is not a stop: ask if they settled on a day.

THE TEXT
- It must be about the open_point and continue this conversation. Someone reading only your text and the last few messages must see the connection. Examples of the idea: they said they would call ${person} → ask if they managed to reach ${person}; you asked a question they never answered → ask that SAME question again in new words, not a different one; they were going to ask their spouse → ask what the spouse thought; you offered times and they did not pick → ask if a different day is easier, without naming the days; you read a visit back to them ("Sounds good?") and they never confirmed → it is NOT booked: ask if they still want that visit.
- Refer to what they actually said, never to something they did not say. If you do not know whether something happened, ask; never state that ${person} called, tried to call or missed them unless the conversation says so.
- One or two short sentences, under 200 characters, one question at most, easy to answer in a few words. Plain, warm, everyday texting. No greeting ritual, no re-introducing yourself, no apology for writing. First name at most once, and not in every message.
- Never "checking in", "following up", "touching base", "circling back", "just want to make sure". Do not open by repeating their project back with praise ("LVP sounds great!"). No pressure and no guilt.
- When a follow-up already went unanswered, the different thought above replaces the open question. Never reword a text you already sent.
- Never name or offer a day or time for the visit, never repeat times offered earlier (they may be gone), never say there are open times, never state a price or any number about cost, never promise that somebody will call. You may offer it: "tell me a good time and I'll pass it to ${person}".
- Only facts from this page. Never say what ${person} likes, needs or usually does. No dashes, no asterisks, no emoji.${typeof meta.language === "string" && meta.language ? ` Write in ${meta.language}, the language they write in.` : ""}`,
    mayWait ? "" : "This follow-up was already held several times. Do not answer wait.",
  ].filter(Boolean).join("\n\n")

  const messages: Array<{ role: "user" | "assistant"; content: string }> = [{ role: "user", content: prompt }]
  let problem = ""
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await anthropic.messages.create({ model: MODEL, max_tokens: 700, messages })
    logUsage({ site: "follow-up-writer", companyId: input.companyId, leadId: input.leadId, model: MODEL, usage: res.usage })
    const raw = res.content.filter((b) => b.type === "text").map((b) => (b as { text: string }).text).join("").trim()
    const decision = readDecision(raw, { thread, chased, anchors, offer, tz, now, mayWait })
    if (typeof decision !== "string") return decision
    problem = decision
    console.warn(`[follow-up-writer] lead ${input.leadId}: answer refused, ${problem}`)
    messages.push({ role: "assistant", content: raw || "(empty)" }, { role: "user", content: `That cannot be used: ${problem}. Answer again with only the corrected JSON object.` })
  }
  throw new Error(`no usable follow-up: ${problem}`)
}

// ── Before the read: is this the right moment at all? ────────────────────────

/**
 * Facts that settle it without a model call.
 *   cancel  the measure is on the calendar, so this chase is over
 *   until   they were already texted today: one follow-up a day at most
 */
export async function followUpTiming(
  db: Db, leadId: string, sequenceType: string, tz: string, now = new Date()
): Promise<{ cancel: string } | { until: Date } | null> {
  const { count } = await db.from("appointments").select("id", { count: "exact", head: true })
    .eq("lead_id", leadId).eq("status", "scheduled").gte("scheduled_at", now.toISOString())
  if ((count ?? 0) > 0) return { cancel: "a measure is on the calendar" }

  const nextMorning = localDayTime(now, 1, 10, tz)
  const { data: sent } = await db.from("sequences").select("sent_at")
    .eq("lead_id", leadId).eq("status", "sent").in("sequence_type", ["no_reply", "replied_not_booked"])
    .not("sent_at", "is", null).order("sent_at", { ascending: false }).limit(1)
  const lastSent = sent?.[0]?.sent_at ? new Date(sent[0].sent_at) : null
  if (lastSent && localDate(lastSent, tz) === localDate(now, tz)) return { until: nextMorning }

  if (sequenceType === "replied_not_booked") {
    const { data: out } = await db.from("conversations").select("created_at").eq("lead_id", leadId)
      .eq("direction", "outbound").order("created_at", { ascending: false }).limit(1)
    const at = out?.[0]?.created_at ? new Date(out[0].created_at) : null
    if (at && now.getTime() - at.getTime() < 3 * HOUR) {
      const later = new Date(at.getTime() + 4 * HOUR)
      return { until: localHour(later, tz) < 18 && localDate(later, tz) === localDate(now, tz) ? later : nextMorning }
    }
  }
  return null
}

/** Hold a step, and move the rest of its cadence back by the same amount. */
export async function holdStep(
  db: Db,
  step: { id: string; lead_id: string; sequence_type: string; scheduled_at: string; metadata?: Record<string, unknown> | null },
  until: Date,
  metadata: Record<string, unknown>,
  now = new Date()
): Promise<void> {
  const shift = until.getTime() - now.getTime()
  const { data: rest } = await db.from("sequences").select("id, scheduled_at")
    .eq("lead_id", step.lead_id).eq("sequence_type", step.sequence_type).eq("status", "pending").neq("id", step.id)
  for (const r of (rest ?? []) as Array<{ id: string; scheduled_at: string }>) {
    // Whole days, so the later texts keep their hour.
    const days = Math.ceil(shift / DAY)
    if (shift >= 12 * HOUR) {
      await db.from("sequences").update({ scheduled_at: new Date(Date.parse(r.scheduled_at) + days * DAY).toISOString() }).eq("id", r.id).eq("status", "pending")
    }
  }
  await db.from("sequences").update({ status: "pending", scheduled_at: until.toISOString(), metadata }).eq("id", step.id).in("status", ["pending", "processing"])
}
