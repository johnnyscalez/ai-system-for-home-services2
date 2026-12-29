// The turn director.
//
// The text agent used to decide everything itself from one long prompt: what to
// ask next, when to offer times, when a lead does not fit. Code only vetoed a
// bad booking at the very end. In the first full simulation of a real account
// (Superior Floor Care, 2026-12-01) that left a run of failures no prompt line
// was fixing: replies that stopped the conversation ("Let me pull up times."),
// a refused must-have question asked four times with no hand-off, times offered
// before the budget screen, a decline that argued about money.
//
// So the steps are now decided here, in code, BEFORE the model writes:
//
//   1. READ   one small model call reads the newest message and reports facts:
//             answers to the owner's open questions, whether the lead wants out
//             or wants a call, whether anything they said matches what the
//             company does not book. Answers are saved by code, not left to the
//             writer to remember.
//   2. DECIDE pure code picks the step from the lead file: the next must-have
//             question, a screening question, the zip, offering times, or
//             declining / handing to a person.
//   3. WRITE  the main model writes ONE message for that step. Its instructions
//             for the turn are a short block naming the step, and where the
//             step is "offer times" the availability lookup is forced.
//
// After the model writes, finishTurn() checks the message did the step (and
// repairs it when it did not). Everything that protects a booking further down
// the engine (agreed time, address, qualification gate) still runs.
//
// Flooring contractors only. FieldBuilt's own sales tenant returns null here and
// keeps its existing flow.

import { anthropic } from "@/lib/claude"
import { logUsage } from "@/lib/usage-log"
import { serviceCopy } from "@/lib/service-copy"
import { kbValue } from "@/lib/kb-utils"
import { isKnownZip } from "@/lib/routing"
import {
  parseRuntimeQuestions, leadAnswers, saveLeadAnswers, ensureRequiredAnswers, type RuntimeQuestion,
} from "@/lib/qualification"
import { leadStatusLabel } from "@/lib/lead-status"
import { ownerFrom, handoffText, holdingText, isPlainThanks, type OwnerRef } from "@/lib/owner-call"

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- accepts any Supabase client flavour
type Db = { from: (table: string) => any }

export type Stage =
  | "discovery"    // a must-have answer is missing
  | "screening"    // must-haves done; one question tied to a "do not book" rule is still open
  | "need_zip"     // qualified so far, no zip on file
  | "offer_times"  // everything needed is on file and no times have been offered yet
  | "scheduling"   // times are on the table: pick, address, recap, book (guarded further down)
  | "booked"       // a visit is on the calendar
  | "post_measure" // the visit already happened (measure done, quote sent, signed)
  | "cancelled"    // they cancelled their visit and have not asked for a new one
  | "declined"     // matches something the company does not book
  | "handoff"      // a person owns this lead now
  | "free"         // the lead wants out, wants a call, or wants to wait: no step is pushed

export type Intent =
  | "continue" | "stop" | "wants_call" | "not_now"
  | "reschedule"   // wants to move the booked visit, or wants a new visit after one was cancelled or done
  | "cancel"       // wants to cancel the booked visit
  | "needs_owner"  // a problem with past work, a complaint, or anything that is not a new flooring project

export type TurnAsk = { key: string; question: string; kind: "required" | "screening" | "zip" | "prep" }

export type TurnPlan = {
  stage: Stage
  kind: "opener" | "reply" | "follow_up"
  /** The one question this turn's message should end with, when there is one */
  ask: TurnAsk | null
  /** Run the availability lookup now, whatever the model would have done */
  forceSlots: boolean
  /** Times may not be offered or booked this turn */
  blockSlots: boolean
  /**
   * Hand to the owner now, with this exact text, without calling the writer.
   * soft: the owner is alerted and the lead is told a call is coming, but the
   * pipeline stage stays where it is (a booked or post-measure lead).
   */
  escalate: { text: string; reason: string; soft?: boolean } | null
  /** Send exactly this and nothing else: no writer call, no status change (a lead already waiting on the owner's call) */
  say: string | null
  /** The visit on the calendar, when there is one */
  appointment: { id: string; label: string } | null
  /** Who calls when the assistant hands a lead over, and when */
  owner: OwnerRef
  /** A question in their newest message that the company's facts do not answer: only the owner can. finishTurn promises the call and alerts the owner. */
  ownerQuestion: string | null
  /** The language the lead writes in when it is not English ("Spanish"); the writer still writes English and the engine translates */
  language: string | null
  decline: { reason: string } | null
  intent: Intent
  priceTalk: boolean
  /** The block appended to the end of the prompt for this turn */
  directive: string
}

// The read step routes the whole turn (decline, hand-off, which question is
// next), so it runs on the conversation model, not the cheap one. On the cheap
// model it missed "yep i own it" twice in 20 conversations, read an offer's
// "over 500 sq ft" condition as a rule about who gets booked, and misread a
// repair exemption (simulation, 2026-12-01).
const READ_MODEL = "claude-sonnet-4-6"

const ZIP_KEY = "_zip"
const ZIP_QUESTION = "What's the zip code for the project?"
const MAX_PREP_QUESTIONS = 2
/** The writer puts this where an answer only the owner can give would go; finishTurn turns it into the call promise and alerts the owner. */
export const ASK_OWNER = /\[\[\s*ASK_OWNER\s*:?\s*([^\]]*)\]\]/i

/**
 * A lead ASKING about money. A budget they state ("around $7,000") is an answer,
 * not a price question, and must not trigger the price reply; a figure with a
 * question mark ("800 bucks, is that workable?") is one.
 */
const PRICE_WORDS = /\b(price|prices|priced|pricing|cost|costs|how much|ballpark|rough (number|idea|estimate)|quote me|per (sq|square)|a (sq|square) ?f|what do you (charge|typically)|what('s| is) (it|that|this) (run|going to run))\b/i
const MONEY_FIGURE = /\$\s?\d|\b\d[\d,.]*\s?(k|grand|bucks|dollars)\b/i
function isPriceTalk(inbound: string | null): boolean {
  if (!inbound) return false
  return PRICE_WORDS.test(inbound) || (MONEY_FIGURE.test(inbound) && /\?/.test(inbound))
}

type Rules = { minBudget?: number | null; requireDecisionMakers?: boolean; maxTimelineMonths?: number | null; minSqft?: number | null }

/** Optional questions that feed a "do not book" rule: asked before times are offered. */
function screeningKeys(rules: Rules | null | undefined): Set<string> {
  const out = new Set<string>()
  if (!rules) return out
  if (typeof rules.minBudget === "number" && rules.minBudget > 0) out.add("budget")
  if (rules.requireDecisionMakers) out.add("decision_makers")
  if (typeof rules.maxTimelineMonths === "number" && rules.maxTimelineMonths > 0) out.add("timeline")
  if (typeof rules.minSqft === "number" && rules.minSqft > 0) out.add("project_size")
  return out
}

type Analysis = {
  answers: Record<string, string>
  declined: string[]
  intent: Intent
  verdict: "qualified" | "unqualified" | "unknown"
  verdictReason: string
  /** For wants_call / needs_owner: what the owner needs to know, in a few words */
  ownerTopic: string
  upset: boolean
  /** "" when the read did not run or could not tell */
  language: string
}

const EMPTY_ANALYSIS: Analysis = { answers: {}, declined: [], intent: "continue", verdict: "unknown", verdictReason: "", ownerTopic: "", upset: false, language: "" }
const INTENTS = ["continue", "stop", "wants_call", "not_now", "reschedule", "cancel", "needs_owner"] as const

/**
 * READ. One call, facts only. A failure returns the empty analysis: the turn
 * then runs on what is already on file, and the booking gate further down still
 * re-reads the thread before anything is booked.
 */
async function analyzeInbound(opts: {
  open: RuntimeQuestion[]
  known: Record<string, string>
  disqualifiers: string | null
  transcript: string
  inbound: string
  /** Where the lead is: "Measure booked for Wednesday, Dec 16, 10 to 11am" */
  where: string
  companyId: string
  leadId: string
}): Promise<Analysis> {
  try {
    const res = await anthropic.messages.create({
      model: READ_MODEL,
      max_tokens: 500,
      messages: [{
        role: "user",
        content:
`A flooring contractor's assistant is texting with a homeowner. Read the conversation and report facts. Do not write a reply.

OPEN QUESTIONS the company wants answered (key: question):
${opts.open.map((q) => `${q.key}: ${q.question}`).join("\n") || "(none)"}

ALREADY ON FILE:
${Object.entries(opts.known).map(([k, v]) => `${k}: ${v}`).join("\n") || "(nothing yet)"}

WHAT THE COMPANY DOES NOT BOOK:
${opts.disqualifiers?.trim() || "(no rules)"}

WHERE THIS LEAD IS: ${opts.where}

CONVERSATION (oldest first):
${opts.transcript || "(none)"}

THE HOMEOWNER'S NEWEST MESSAGE (texts they sent back to back are joined here, one per line):
${opts.inbound}

Reply with ONLY a JSON object:
{
  "answers": { "<key>": "<short answer>" },
  "declined": ["<key>"],
  "intent": "continue" | "stop" | "wants_call" | "not_now" | "reschedule" | "cancel" | "needs_owner",
  "owner_topic": "<only for wants_call or needs_owner: what the owner needs to know before calling, under 15 words, else empty>",
  "upset": true | false,
  "language": "<the language the newest message is written in, e.g. English, Spanish>",
  "verdict": "qualified" | "unqualified" | "unknown",
  "matched_rule": "<the exact sentence from WHAT THE COMPANY DOES NOT BOOK, copied word for word, or empty>",
  "verdict_reason": "<one short sentence>"
}

Rules:
- answers: only OPEN QUESTIONS the homeowner has actually answered, anywhere in the conversation, in their own words kept short ("kitchen and living room, about 800 sq ft", "yes, we own it", "next month"). One message can answer several questions: "lvp for my kitchen and family room" answers both the flooring type and the rooms. Leave a key out when it was not answered. Never guess and never infer from silence. "asap" or "soon" IS an answer to a timeline question. "no budget yet", "not sure" or "I just want a quote" IS an answer to a budget question. A question about the type of flooring they want is about the NEW floor: the floor that is down today (or that got damaged) is not an answer to it. Write answers in English even when the homeowner writes in another language.
- declined: ONLY an OPEN QUESTION the homeowner plainly refused in the newest message: they said no to it, asked why it is needed, or told the assistant to skip it ("why does that matter", "none of your business", "I'd rather not say", "just send someone"). A message that simply does not answer the question is NOT a refusal. Leave declined empty when the homeowner is telling their story, describing their home or a past job, complaining about another company, sharing something they read or saw elsewhere, comparing companies, asking a question of their own, or answering something else: that homeowner is engaged, and the assistant will ask again. Long, detailed messages are engagement, never a refusal. When in doubt, leave declined empty.
- intent, judged on the newest message:
  "stop": wants no more texts or says they are not interested.
  "wants_call": asks for a phone call, or to speak to a person, the owner or anyone on the team by name, or says they will only give something (their address, details) over the phone. Asking WHO they are texting with ("is this Brian?", "is this a real person or a bot?") is not a request for a call: that is "continue".
  "needs_owner": the message is not about getting a new flooring project measured. An existing or past customer with a problem, a complaint, damage or a warranty claim on work already done; a question about their bill, payment, contract or a quote they already received; a vendor, a job seeker, anything else only the owner can deal with. A new project caused by damage (a flood, a pet) is still a new project: "continue".
  "cancel": they have a visit booked (see WHERE THIS LEAD IS) and want to cancel it.
  "reschedule": they have a visit booked and want a different day or time; or their visit was cancelled or already happened and they now ask for a new one.
  "not_now": ONLY when they explicitly put it off ("not ready yet", "need to think about it", "check back next month").
  "continue": everything else. Being impatient, short, asking about price, or asking when someone can come out is "continue". When in doubt, "continue".
- upset: true only when the newest message is clearly angry or distressed about the company or its work.
- verdict: judge ONLY against the sentences under WHAT THE COMPANY DOES NOT BOOK. "unqualified" ONLY when the homeowner plainly stated a fact that matches one of those sentences, read together with every exception written there (a minimum that is "only for installs, not for a repair" does not apply to someone who wants a repair). Copy that sentence into matched_rule.
  Things that are NOT rules and never make a lead unqualified: the condition on an offer or discount (an offer "for projects over 500 sq ft" says who gets the offer, not who gets booked), the size of the project when no rule mentions size, anything the assistant said, and anything that is merely possible or unclear. In those cases answer "unknown" (or "qualified" when they clearly fit) and leave matched_rule empty.`,
      }],
    })
    logUsage({ site: "turn-director-read", companyId: opts.companyId, leadId: opts.leadId, model: READ_MODEL, usage: res.usage })
    const text = res.content.filter((b) => b.type === "text").map((b) => (b as { text: string }).text).join("")
    const match = text.match(/\{[\s\S]*\}/)
    if (!match) return EMPTY_ANALYSIS
    const p = JSON.parse(match[0]) as Record<string, unknown>
    const openKeys = new Set(opts.open.map((q) => q.key))
    const answers: Record<string, string> = {}
    for (const [k, v] of Object.entries((p.answers ?? {}) as Record<string, unknown>)) {
      if (!openKeys.has(k) || typeof v !== "string") continue
      const s = v.trim()
      if (s && !/^(null|none|unknown|n\/?a|not (answered|provided|stated|asked))$/i.test(s)) answers[k] = s.slice(0, 300)
    }
    const declined = Array.isArray(p.declined) ? (p.declined as unknown[]).filter((k): k is string => typeof k === "string" && openKeys.has(k) && !answers[k]) : []
    const intent = INTENTS.find((i) => i === p.intent) ?? "continue"
    const language = typeof p.language === "string" && /^[A-Za-z][A-Za-z ]{2,30}$/.test(p.language.trim()) ? p.language.trim() : ""
    let verdict = (["qualified", "unqualified", "unknown"] as const).find((v) => v === p.verdict) ?? "unknown"
    // A lead is turned away only on a rule the company actually wrote. The quoted
    // rule has to be found in the company's own text; a verdict resting on
    // anything else (an offer condition, the model's own idea of a small job) is
    // dropped to "unknown", which never blocks a booking.
    if (verdict === "unqualified") {
      const norm = (t: string) => t.toLowerCase().replace(/[^a-z0-9$]+/g, " ").trim()
      const quoted = norm(typeof p.matched_rule === "string" ? p.matched_rule : "")
      const rules = norm(opts.disqualifiers ?? "")
      if (quoted.length < 12 || !rules.includes(quoted)) {
        console.warn(`[turn-director] "unqualified" verdict for lead ${opts.leadId} dropped: it does not quote a rule the company wrote (${String(p.matched_rule ?? "").slice(0, 120)})`)
        verdict = "unknown"
      }
    }
    return {
      answers, declined, intent, verdict,
      verdictReason: typeof p.verdict_reason === "string" ? p.verdict_reason.slice(0, 200) : "",
      ownerTopic: typeof p.owner_topic === "string" ? p.owner_topic.trim().replace(/[.\s]+$/, "").slice(0, 140) : "",
      upset: p.upset === true,
      language,
    }
  } catch (err) {
    console.error("[turn-director] read step failed, running the turn on what is on file:", err)
    return EMPTY_ANALYSIS
  }
}

/** Does the newest message ask something at all? (A price question alone is handled by the price rule.) */
function asksAQuestion(inbound: string): boolean {
  return /\?/.test(inbound) || /\b(do|does|can|could|will|would|is|are|did) (you|u|ya|y'?all|he|she|they|it|there|brian)\b/i.test(inbound)
}

/**
 * Is there a question in the newest message that the company's own facts do not
 * answer? Decided here, BEFORE the writer writes, by a small model call that
 * sees only the facts and the message. Left to the writer it was hit and miss:
 * asked whether the company installs over radiant heat, it once flagged the
 * question for the owner and once said "Brian can look at that at the measure"
 * (simulation, 2026-12-14).
 *
 * The call lists every question and, for each one about the company or the job,
 * the words in the facts that answer it. Code then checks the quote really is
 * in the facts: a question with no real quote behind it is one for the owner.
 * (The same proof the "does not fit" verdict needs.) Returns that question in
 * a few words, or "" when everything asked can be answered.
 */
export async function unansweredQuestion(opts: { facts: string; inbound: string; companyId: string; leadId: string }): Promise<string> {
  try {
    const res = await anthropic.messages.create({
      model: READ_MODEL,
      max_tokens: 400,
      messages: [{
        role: "user",
        content:
`A flooring company's text assistant got this message from a homeowner. List every question the message asks and sort each one.

COMPANY FACTS:
${opts.facts}

HOMEOWNER'S MESSAGE:
${opts.inbound}

Kinds:
- "price": anything about price, cost, budget, a discount or a deal.
- "scheduling": when someone can come out, available days or times, booking, moving or cancelling a visit, how long a visit takes.
- "measure": what the in-home measure is, whether it is free, what happens at it, how long it takes, whether they need to do or prepare anything for it, whether a booking went through.
- "identity": whether they are talking to an AI, a person, or someone by name.
- "area": whether a place or zip is served.
- "company": a specific fact about this company or this job: a product or brand, a service or method (can you match my floor, do you install over X, do you do Y), a policy, a detail of their own quote, bill, insurance or schedule of work.

Reply with ONLY a JSON object:
{"questions": [{"question": "<the question in under 12 words>", "kind": "<one kind>", "fact": "<for kind company only: the exact words copied from COMPANY FACTS that answer this question, or empty when the facts do not answer it>"}]}

For "fact", copy words only when they actually answer what was asked. A fact about hardwood in general does not answer whether the company installs over radiant heat; a list of brands does not answer whether it carries a brand the list does not name. An empty list is fine when the message asks nothing.`,
      }],
    })
    logUsage({ site: "turn-director-owner-question", companyId: opts.companyId, leadId: opts.leadId, model: READ_MODEL, usage: res.usage })
    const text = res.content.filter((b) => b.type === "text").map((b) => (b as { text: string }).text).join("")
    const m = text.match(/\{[\s\S]*\}/)
    if (!m) return ""
    const list = (JSON.parse(m[0]) as { questions?: unknown }).questions
    if (!Array.isArray(list)) return ""
    const norm = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()
    const facts = norm(opts.facts)
    const open: string[] = []
    for (const item of list as Array<{ question?: unknown; kind?: unknown; fact?: unknown }>) {
      if (item?.kind !== "company" || typeof item.question !== "string") continue
      const question = item.question.trim().replace(/[.?!\s]+$/, "")
      // Money is never the owner's to "verify" by phone: the price answer is the measure.
      if (!question || PRICE_WORDS.test(question) || /\b(minimum|budget|discount|per sq)\b/i.test(question)) continue
      const quote = norm(typeof item.fact === "string" ? item.fact : "")
      if (quote.length >= 8 && facts.includes(quote)) continue
      open.push(question)
    }
    return open.slice(0, 2).join("; ").slice(0, 140)
  } catch (err) {
    console.error("[turn-director] owner-question check failed:", err)
    return ""
  }
}

/**
 * A zip code in free text. A bare 5-digit number can also be a house number
 * ("12345 Main St") or a budget ("15000"), so it counts only when it is a real
 * zip code (it exists in the zip dataset), is not a dollar amount or a size, and
 * is not followed by a street name.
 */
export function zipFrom(text: string | null | undefined): string | null {
  const s = (text ?? "").trim()
  if (!s) return null
  const afterState = s.match(/\b[A-Za-z]{2}\.?,?\s+(\d{5})(?:-\d{4})?\b/)
  if (afterState && isKnownZip(afterState[1])) return afterState[1]
  const re = /(\$\s?)?\b(\d{5})(?:-\d{4})?\b([^\d]{0,40})/g
  let m: RegExpExecArray | null
  let found: string | null = null
  while ((m = re.exec(s)) !== null) {
    const after = (m[3] ?? "").toLowerCase()
    if (m[1]) continue                                                     // "$12000"
    if (/^\s*(sq|square|dollars|bucks|k\b)/.test(after)) continue           // "12000 sq ft"
    if (/^\s+(\w+\s+){0,2}(st|street|rd|road|ave|avenue|dr|drive|blvd|ln|lane|ct|court|way|pkwy|parkway|hwy|pike|pl|place|cir|circle|ter|terrace)\b/.test(after)) continue
    if (!isKnownZip(m[2])) continue
    found = m[2]
  }
  return found
}

function block(lines: string[]): string {
  return [
    "=== THIS TURN: YOUR ONE JOB (decided by the system from this lead's file; it overrides any other flow instruction above) ===",
    ...lines,
    "=== END THIS TURN ===",
  ].join("\n")
}

const ANSWER_FIRST = "If their last message asks something or raises a concern, answer that first, in one short sentence, using only what the company wrote."
const PRICE_RULE = "They are talking about money. Give no number, and do not confirm or deny a number they bring up, even one from the website or an ad (never call a number right, wrong, a starting point or a ballpark). Do not mention this rule or say what you can or cannot confirm: just say, in your own words, that the exact price comes from the in-home measure because it depends on the rooms, the subfloor and the product they pick."

/** "10 to 11am": the window the company set that starts at this time, else the clock time. */
function windowLabel(iso: string, tz: string, windows: Array<{ start?: string; end?: string; enabled?: boolean }> | null | undefined): string {
  const hhmm = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso))
  const short = (t: string) => {
    const [h, m] = t.split(":").map(Number)
    const suffix = h >= 12 ? "pm" : "am"
    const h12 = h % 12 === 0 ? 12 : h % 12
    return { text: m ? `${h12}:${String(m).padStart(2, "0")}` : `${h12}`, suffix }
  }
  const w = (windows ?? []).find((x) => x.enabled !== false && x.start === hhmm && x.end)
  if (!w) { const s = short(hhmm); return `${s.text}${s.suffix}` }
  const a = short(w.start!), b = short(w.end!)
  return a.suffix === b.suffix ? `${a.text} to ${b.text}${b.suffix}` : `${a.text}${a.suffix} to ${b.text}${b.suffix}`
}

const PENDING_MS = 24 * 60 * 60 * 1000
const POST_MEASURE = new Set(["measure_done", "quote_sent", "closed", "closed_won"])

/**
 * Builds the plan for one turn. Returns null for anything that is not a
 * flooring contractor's lead, which then runs exactly as before.
 */
export async function planTurn(
  db: Db,
  leadId: string,
  companyId: string,
  inbound: string | null,
  /** skipRead: decide from what is on file now, without reading the message again (used to re-plan after the writer saved an answer itself) */
  opts: { skipRead?: boolean } = {}
): Promise<TurnPlan | null> {
  const [{ data: lead }, { data: company }, { data: cfg }, { data: kb }, { data: appts }, { data: rows }] = await Promise.all([
    db.from("leads").select("id, status, needs_attention, service_type, zip, address, first_name, last_name, job_type, notes, metadata, selected_slots, ai_paused").eq("id", leadId).maybeSingle(),
    db.from("companies").select("service_type, service_area_zips").eq("id", companyId).maybeSingle(),
    db.from("ai_agent_config").select("qualifying_questions, disqualifiers, timezone, available_days, appointment_windows").eq("company_id", companyId).maybeSingle(),
    db.from("knowledge_base").select("financing_options, scraped_raw, business_description, services_offered, service_areas, custom_ai_knowledge, unique_selling_points, team_info, years_in_business, certifications, pricing_info").eq("company_id", companyId).maybeSingle(),
    db.from("appointments").select("id, scheduled_at, status, address, created_at").eq("lead_id", leadId).order("created_at", { ascending: false }).limit(6),
    db.from("conversations").select("direction, body").eq("lead_id", leadId).or("channel.is.null,channel.neq.voice").order("created_at", { ascending: false }).limit(16),
  ])
  if (!lead) return null
  const serviceType = (lead.service_type as string | null) ?? (company?.service_type as string | null) ?? null
  if (serviceType === "fieldbuilt_sales" || serviceCopy(serviceType).trade !== "flooring") return null

  const history = ((rows ?? []) as Array<{ direction: string; body: string }>).slice().reverse()
  const kind: TurnPlan["kind"] = inbound !== null ? "reply" : history.length === 0 ? "opener" : "follow_up"
  const meta = ((lead.metadata ?? {}) as Record<string, unknown>) ?? {}
  const intake = (((kb?.scraped_raw ?? {}) as Record<string, unknown>).intake ?? {}) as {
    qualification?: { rules?: Rules }; business?: { ownerName?: string; ownerTitle?: string; businessPhone?: string }
  }
  const rules = intake.qualification?.rules ?? null
  const tz = (cfg?.timezone as string | null) ?? "America/New_York"
  const owner = ownerFrom(intake.business ?? null, tz, (cfg?.available_days as string[] | null) ?? null)

  // Asking "pay outright or finance?" tells the homeowner financing exists. With
  // no financing on file the assistant may not say that, so the question is not asked.
  const hasFinancing = !!kbValue(kb?.financing_options as string | null)
  const questions = parseRuntimeQuestions(cfg?.qualifying_questions).filter((q) => q.required || q.key !== "financing" || hasFinancing)
  const screening = screeningKeys(rules)
  const disqualifiers = (cfg?.disqualifiers as string | null) ?? null

  const implied: Record<string, string> = lead.job_type ? { project_type: String(lead.job_type).replace(/_/g, " ") } : {}
  let answers: Record<string, string> = { ...implied, ...leadAnswers(lead.metadata) }

  // A lead form can already carry the must-have answers: read it before the opener.
  if (kind === "opener" && questions.some((q) => q.required && !answers[q.key])) {
    try {
      const gate = await ensureRequiredAnswers(db, leadId, companyId, null)
      answers = { ...answers, ...gate.answers }
    } catch (err) {
      console.error("[turn-director] reading the lead form failed:", err)
    }
  }

  // ── WHERE THIS LEAD IS ──────────────────────────────────────────────────────
  // The pipeline stage and the visit on the calendar, as facts. Every step below
  // is decided from them, and the writer is told them in plain words, so a
  // booked lead is never offered times and a cancelled one is never chased.
  const status = String(lead.status ?? "")
  // "Needs attention" is a tag on the lead, not its stage: a person was asked to step in.
  const withOwner = lead.needs_attention === true || status === "needs_attention"
  const visits = ((appts ?? []) as Array<{ id: string; scheduled_at: string; status: string; address: string | null }>)
  const now = Date.now()
  const upcoming = visits.find((a) => a.status === "scheduled" && new Date(a.scheduled_at).getTime() >= now) ?? null
  const booked = !!upcoming
  const dayOf = (iso: string) => new Date(iso).toLocaleDateString("en-US", { timeZone: tz, weekday: "long", month: "long", day: "numeric" })
  const appointment = upcoming
    ? { id: upcoming.id, label: `${dayOf(upcoming.scheduled_at)}, ${windowLabel(upcoming.scheduled_at, tz, cfg?.appointment_windows as never)}${upcoming.address ? `, at ${upcoming.address}` : ""}` }
    : null
  // The visit time has passed (the cron marks it done within the hour), or a
  // person moved the lead on: measure done, quote sent, signed.
  const visitPassed = visits.some((a) => a.status !== "cancelled" && new Date(a.scheduled_at).getTime() < now)
  const postMeasure = !booked && (POST_MEASURE.has(status) || (status === "appointment_booked" && visitPassed))
  const wasCancelled = !booked && !postMeasure && visits[0]?.status === "cancelled"
  const fresh = (v: unknown) => typeof v === "string" && now - Date.parse(v) < PENDING_MS
  // They asked to move the visit (or for a new one) and have not finished yet.
  const movePending = booked
    ? (meta.move_pending as { visit?: string; since?: string } | undefined)?.visit === upcoming!.scheduled_at && fresh((meta.move_pending as { since?: string }).since)
    : fresh(meta.new_visit_pending)
  const where = booked
    ? `Measure booked for ${appointment!.label}`
    : postMeasure ? `${leadStatusLabel(status)} (the in-home measure already happened)`
    : wasCancelled ? "They cancelled their measure; nothing is on the calendar"
    : leadStatusLabel(status)
  const whereLine = `WHERE THIS LEAD IS IN THE PIPELINE: ${where}.`

  // ── READ ────────────────────────────────────────────────────────────────────
  let analysis = EMPTY_ANALYSIS
  const open = questions.filter((q) => !answers[q.key])
  const attentionReason = String(((meta.attention ?? {}) as { reason?: string }).reason ?? "")
  // A lead already waiting on the owner's call gets the holding line whatever
  // they say; the read is only needed when an answer could bring them back.
  // (Unless it sounds like they want out: that is read, so a "never mind, not
  // interested" is not answered with "the owner will call you".)
  const soundsDone = /\b(stop|not interested|no longer|never ?mind|don'?t (call|bother|need)|do not call|forget it|went with|found (someone|another)|cancel)\b/i.test(inbound ?? "")
  const waitingOnOwner = withOwner && !attentionReason.startsWith("would not answer") && !soundsDone
  let ownerQuestion: string | null = null
  if (kind === "reply" && !opts.skipRead && inbound && inbound.trim() && !waitingOnOwner) {
    const facts = [
      kb?.business_description, kb?.services_offered, kb?.service_areas, kb?.custom_ai_knowledge, kb?.unique_selling_points,
      kb?.team_info, kb?.years_in_business ? `Years in business: ${kb.years_in_business}` : "", kb?.certifications,
      kb?.financing_options ? `Financing: ${kb.financing_options}` : "Financing: nothing on file (the assistant says payment is discussed at the measure)",
      String(kb?.pricing_info ?? "").split("\n").filter((l) => /^\s*(IN-HOME MEASURE|CURRENT ADVERTISED OFFER|OTHER OFFERS):/.test(l)).join("\n"),
    ].map((v) => kbValue(v as string | null) ?? "").filter(Boolean).join("\n")
    const [read, unanswered] = await Promise.all([
      analyzeInbound({
        open, known: answers, disqualifiers, where,
        transcript: history.map((m) => `${m.direction === "inbound" ? "Homeowner" : "Assistant"}: ${m.body}`).join("\n"),
        inbound, companyId, leadId,
      }),
      asksAQuestion(inbound) && !isPriceTalk(inbound) ? unansweredQuestion({ facts, inbound, companyId, leadId }) : Promise.resolve(""),
    ])
    analysis = read
    ownerQuestion = unanswered || null
    if (ownerQuestion) console.log(`[turn-director] lead ${leadId} asked something the facts do not answer: ${ownerQuestion}`)
    console.log(`[turn-director] read for lead ${leadId}: answers=${JSON.stringify(analysis.answers)} declined=${JSON.stringify(analysis.declined)} intent=${analysis.intent} verdict=${analysis.verdict}${analysis.language ? ` lang=${analysis.language}` : ""}${analysis.verdictReason ? ` (${analysis.verdictReason})` : ""}`)
    if (Object.keys(analysis.answers).length > 0) {
      await saveLeadAnswers(db, leadId, analysis.answers)
      answers = { ...answers, ...analysis.answers }
    }
  }

  // The language they write in, kept on the lead so follow-ups use it too.
  let language = typeof meta.language === "string" && meta.language ? meta.language : null
  if (analysis.language) {
    const next = /^english$/i.test(analysis.language) ? null : analysis.language
    // One short English word from a Spanish speaker ("ok", "yes") does not flip it back.
    // Neither does an address or a zip, which reads as English to any model.
    const englishWords = ((inbound ?? "").toLowerCase().match(/\b(the|is|are|and|you|i|my|we|can|do|does|what|when|yes|please|thanks|to|for|it|that|this|have|want|need)\b/g) ?? []).length
    const flipsBack = next === null && language !== null && englishWords >= 3
    if ((next && next !== language) || flipsBack) {
      language = next
      await patchMeta(db, leadId, { language: next })
    }
  }

  // ── DECIDE ──────────────────────────────────────────────────────────────────
  const asks = ((meta.qualification_asks ?? {}) as Record<string, number>) ?? {}
  const askedCount = (key: string) => Number(asks[key] ?? 0) || 0
  const missingRequired = questions.filter((q) => q.required && !answers[q.key])
  // The zip counts wherever the lead gave it: on the file, in the address, in
  // this message, or in an earlier message (an address typed in their first
  // text, before anything was saved from it).
  const zip = (lead.zip as string | null)?.match(/\d{5}/)?.[0] ?? zipFrom(lead.address as string | null) ?? zipFrom(inbound) ??
    history.filter((m) => m.direction === "inbound").map((m) => zipFrom(m.body)).filter(Boolean).pop() ?? null
  const slotsOffered = !!lead.selected_slots && Object.keys(lead.selected_slots as Record<string, unknown>).length > 0
  const priceTalk = isPriceTalk(inbound)
  const intent = analysis.intent
  // Not on a turn that already goes to the owner, turns the lead away or says goodbye.
  if (intent === "wants_call" || intent === "needs_owner" || intent === "stop" || analysis.verdict === "unqualified") ownerQuestion = null
  const base = { kind, intent, priceTalk, forceSlots: false, blockSlots: false, escalate: null, say: null, decline: null, ask: null, appointment, owner, language, ownerQuestion } as const
  const priceLine = priceTalk ? [PRICE_RULE] : []
  const ownerQLine = ownerQuestion
    ? [`Their message asks something the company's facts do not answer ("${ownerQuestion}"). Do not answer it, do not guess, and do not say it will be looked at or confirmed at the measure: the system adds the sentence telling them the owner will call about it. Write only the rest of your message.`]
    : []
  const langLine = language ? [`This lead writes in ${language}. Read their messages as they are, but write your message in English as usual: the system translates it into ${language} before it is sent.`] : []
  const onFile = questions.filter((q) => answers[q.key]).map((q) => `${q.key}: "${answers[q.key]}"`).join("; ")
  const directive = (lines: string[]) => block([whereLine, ...lines, ...ownerQLine, ...langLine])
  const topic = analysis.ownerTopic
  const ownerReason = (lead_in: string) => (topic ? `${lead_in}: ${topic}` : lead_in).slice(0, 200)
  const wantsOwner = intent === "wants_call" || intent === "needs_owner"
  const ownerEscalation = (soft: boolean): TurnPlan => ({
    ...base, stage: "handoff", blockSlots: true, directive: "",
    escalate: {
      soft,
      text: handoffText(intent === "wants_call" ? "wants_call" : "owner_issue", owner, { upset: analysis.upset }),
      reason: ownerReason(intent === "wants_call" ? "Asked for a phone call" : "Needs you, not a new project"),
    },
  })

  if (booked) {
    // A booked lead who needs the owner still has their visit: the owner is
    // alerted and the lead is told the call is coming, the stage stays booked.
    if (kind === "reply" && wantsOwner) return ownerEscalation(true)
    // "We went with someone else, stop texting" from a booked lead is a cancel too.
    if (kind === "reply" && (intent === "cancel" || intent === "stop")) {
      return {
        ...base, stage: "booked", blockSlots: true,
        directive: directive([
          `They want to cancel their measure (${appointment!.label}). Do it now, in this turn, without asking them to confirm again: call cancel_appointment with appointment_id ${appointment!.id} and their reason if they gave one, and tell them in one short, kind sentence that it is cancelled.`,
          intent === "stop"
            ? "They are done with this project: also call update_lead_status with closed_lost. One polite goodbye, no question."
            : "Do not offer new times and do not try to talk them out of it. If they said they went with someone else or no longer want the project, also call update_lead_status with closed_lost.",
        ]),
      }
    }
    if (kind === "reply" && intent === "reschedule") {
      await patchMeta(db, leadId, { move_pending: { visit: upcoming!.scheduled_at, since: new Date().toISOString() } })
      return {
        ...base, stage: "booked", forceSlots: true,
        directive: directive([
          `They want to move their measure, which is still booked for ${appointment!.label} until a new time is confirmed.`,
          "Call find_available_slots (the system requires it this turn) with the day or part of day they asked for, and offer two of the windows it returns. If the day they asked for has nothing, say that day is not open and offer what was returned.",
          ...priceLine,
          "Shape of the message: the two windows, then one question (which works better).",
        ]),
      }
    }
    if (movePending && kind === "reply") {
      return {
        ...base, stage: "booked",
        directive: directive([
          `A move of their measure is in progress. It is still booked for ${appointment!.label} until they confirm a new time.`,
          `The remaining steps, in order: their pick from the times you offered, a one-line recap of the new day and window with a yes, then call reschedule_appointment with appointment_id ${appointment!.id} and the new time. If they ask for another day, call find_available_slots again and offer only what it returns. If they decide to keep the current time, tell them it stays as it is.`,
          ANSWER_FIRST, ...priceLine,
        ]),
      }
    }
    const prepAsked = questions.filter((q) => !q.required && askedCount(q.key) > 0).length
    const prep = kind === "reply" && intent === "continue" && prepAsked < MAX_PREP_QUESTIONS
      ? questions.find((q) => !q.required && !answers[q.key] && askedCount(q.key) === 0)
      : undefined
    return {
      ...base, stage: "booked", blockSlots: true,
      ask: prep ? { key: prep.key, question: prep.question, kind: "prep" } : null,
      directive: directive([
        `Their measure is already booked for ${appointment!.label}. If they ask when it is, tell them exactly that.`,
        "Do not ask qualifying questions. Do not offer, list or suggest any times, and do not book anything: the visit is set. Only if they ask to move or cancel it does that change, and then the system gives you that step.",
        ANSWER_FIRST, ...priceLine,
        ...(prep ? [`If their message needs nothing else, you may ask this once so the team comes prepared, and drop it if they do not answer: "${prep.question}"`] : []),
      ]),
    }
  }

  if (postMeasure) {
    if (kind === "reply" && wantsOwner) return ownerEscalation(true)
    if (kind === "reply" && intent === "reschedule") {
      await patchMeta(db, leadId, { new_visit_pending: new Date().toISOString() })
      return {
        ...base, stage: "offer_times", forceSlots: true,
        directive: directive([
          "They are asking for another visit. Call find_available_slots (the system requires it this turn) and offer two of the windows it returns.",
          ...priceLine, "Shape of the message: the two windows, then one question (which works better).",
        ]),
      }
    }
    if (!(movePending && kind === "reply")) {
      return {
        ...base, stage: "post_measure", blockSlots: true,
        directive: directive([
          kind === "follow_up"
            ? "The in-home measure already happened. This is a follow-up: follow the SPECIFIC ANGLE you were given, in one short message. Never offer times for a measure and never ask qualifying questions."
            : "The in-home measure already happened. Do not ask qualifying questions and do not offer or suggest times for a measure: they are past that step.",
          ANSWER_FIRST,
          "Anything about their quote, the price, the install date, the materials or the job itself is the owner's to answer: write [[ASK_OWNER: their question in a few words]] in place of an answer, and the system tells them the owner will call. Never state or discuss a price.",
        ]),
      }
    }
  }

  // Handed to a person because they would not answer a must-have question, and
  // now they have answered one: the conversation is theirs to continue. Every
  // other hand-off (out of area, asked for a call, a problem with past work)
  // stays with the owner.
  const cameAround = withOwner && attentionReason.startsWith("would not answer") &&
    analysis.intent === "continue" && questions.some((q) => q.required && analysis.answers[q.key])
  if (cameAround) {
    await db.from("leads").update({ needs_attention: false }).eq("id", leadId)
    await db.from("leads").update({ status: "active_conversation" }).eq("id", leadId).eq("status", "needs_attention")
    console.log(`[turn-director] lead ${leadId} answered after the hand-off; continuing`)
  }

  if (withOwner && !cameAround && intent !== "stop") {
    const person = owner.first || "someone from the team"
    const office = (intake.business?.businessPhone ?? "").trim()
    // They are answering "did you reach Brian?": telling someone who just spoke to
    // the owner that the owner will call them is wrong (it happened, 2026-12-27).
    if (kind === "reply" && !opts.skipRead && inbound?.trim() && !isPlainThanks(inbound)) {
      const { readOwnerContact, ownerContactReply } = await import("@/lib/owner-contact")
      const read = await readOwnerContact({
        owner, inbound, companyId, leadId,
        transcript: history.map((m) => `${m.direction === "inbound" ? "Homeowner" : "Assistant"}: ${m.body}`).join("\n"),
      })
      if (read.contact !== "none") {
        const { text, tellOwner } = ownerContactReply(read.contact, read.bestTime, owner)
        // The reply says the owner is being told, so the owner is told first.
        if (tellOwner) {
          const { notifyOwnerCallNeeded } = await import("@/lib/notifications")
          await notifyOwnerCallNeeded(companyId, leadId, tellOwner)
            .catch((err) => console.error("[turn-director] owner alert failed:", err))
        }
        return { ...base, stage: "handoff", blockSlots: true, say: text, directive: "" }
      }
    }
    return {
      ...base, stage: "handoff", blockSlots: true,
      // A plain "ok thanks" gets a plain reply with no model call. Anything else
      // is answered by the writer inside tight limits, and finishTurn replaces
      // the reply with the fixed holding line if it steps outside them.
      say: kind === "reply" && isPlainThanks(inbound) ? holdingText(owner, inbound) : null,
      directive: directive([
        `This lead has been handed to ${person}, who will call them ${owner.when}. You are only keeping them company until that call.`,
        `Reply to their message in ONE short sentence. If it asks a fact about the company that your facts answer, answer it.${office ? ` If they want to reach the company themselves, the office number is ${office}.` : ""} Otherwise say ${person} has their message and will call them ${owner.when}.`,
        `You do not know what time the call will come or which number it will come from: never name an hour, a part of the day or a caller number, only "${owner.when}". Do not ask anything, do not offer or mention times for a visit, do not say anything about price, do not book, and do not agree or disagree with anything they claim about the company.`,
      ]),
    }
  }

  if (intent === "stop") {
    return {
      ...base, stage: "free", blockSlots: true,
      directive: directive(["They want out. Send one short, polite goodbye, call update_lead_status with closed_lost, and ask nothing."]),
    }
  }

  if (kind === "reply" && wantsOwner) return ownerEscalation(false)

  if (analysis.verdict === "unqualified") {
    const alreadyTold = status === "lost" || status === "closed_lost" || status === "unqualified"
    if (alreadyTold) {
      return {
        ...base, stage: "declined", blockSlots: true, decline: { reason: analysis.verdictReason || "matches something the company does not book" },
        directive: directive([
          "You already told this lead the project is outside what the company takes on, and that has not changed.",
          "Answer their message in one short, kind sentence. If they ask why, or what the minimum or the rule is: say the team decides what it takes on and you do not have more detail than that. Never mention a budget, a minimum, a size or a number. Do not offer times. Do not ask a question.",
        ]),
      }
    }
    return {
      ...base, stage: "declined", blockSlots: true, decline: { reason: analysis.verdictReason || "matches something the company does not book" },
      directive: directive([
        `This lead does not fit what the company books: ${analysis.verdictReason || "it matches one of the company's rules"}.`,
        "Write one kind, short message: this one is outside what the company takes on right now. If something they can change would fix it (a renter getting the owner's approval), say that in a few words.",
        "Never state or hint at any internal number, minimum or rule, never say what the job would cost, and never argue about their budget. Do not offer times. Do not ask a question.",
      ]),
    }
  }

  // ── Outside the service area, as soon as the zip says so ───────────────────
  // The zip list is the company's own. It used to be checked only when times
  // were looked up, after every question. Before that the writer had nothing
  // but the website's description to go on, and told a Dayton lead "Dayton is
  // definitely an area we serve" (simulation of the live page, 2026-12-14).
  const servedZips = ((company?.service_area_zips as string[] | null) ?? []).map(String)
  if (kind === "reply" && zip && servedZips.length > 0 && !servedZips.includes(zip)) {
    return {
      ...base, stage: "handoff", blockSlots: true, directive: "",
      escalate: { text: handoffText("out_of_area", owner), reason: "out_of_area" },
    }
  }

  // They cancelled and have not asked for a new visit: nothing is pushed.
  if (wasCancelled && !movePending) {
    if (kind === "reply" && intent === "reschedule") {
      await patchMeta(db, leadId, { new_visit_pending: new Date().toISOString() })
      return {
        ...base, stage: "offer_times", forceSlots: true,
        directive: directive([
          "They cancelled earlier and now want a new time. Call find_available_slots (the system requires it this turn) and offer two of the windows it returns.",
          ...priceLine, "Shape of the message: the two windows, then one question (which works better).",
        ]),
      }
    }
    return {
      ...base, stage: "cancelled", blockSlots: true,
      directive: directive([
        kind === "follow_up"
          ? "They cancelled their measure. This is one light follow-up: a single short line that leaves the door open to pick a new time whenever they are ready. No pressure, no times."
          : "They cancelled their measure. Answer what they say in one short, kind sentence. Do not offer times and do not ask qualifying questions. If they say they went with someone else or no longer want the project, call update_lead_status with closed_lost. You may end by saying they can text here any time to set a new one.",
        ...priceLine,
      ]),
    }
  }

  if (intent === "not_now") {
    return {
      ...base, stage: "free",
      directive: directive([
        "They want to wait or think it over. Respect it in one short sentence, and leave one easy door open (when would be a better time to check back). Do not push a qualifying question or times.",
        ...priceLine,
      ]),
    }
  }

  if (missingRequired.length > 0) {
    const q = missingRequired[0]
    // Asked twice and refused again, or asked four times with no answer either
    // way (a lead who keeps changing the subject): the owner takes it from here.
    // Asking about the price instead of answering is not a refusal: that lead
    // gets the price answer and the question again.
    const refusedAgain = askedCount(q.key) >= 2 && analysis.declined.includes(q.key) && !priceTalk
    if (kind === "reply" && (refusedAgain || askedCount(q.key) >= 4)) {
      return {
        ...base, stage: "handoff", blockSlots: true,
        escalate: { text: handoffText("refused", owner), reason: `would not answer: ${q.question}`.slice(0, 140) },
        directive: "",
      }
    }
    const pushback = analysis.declined.includes(q.key) && !priceTalk
    return {
      ...base, stage: "discovery", blockSlots: true, ask: { key: q.key, question: q.question, kind: "required" },
      directive: directive([
        `Where this lead stands: ${questions.filter((x) => x.required).length - missingRequired.length} of ${questions.filter((x) => x.required).length} must-have answers are on file${onFile ? ` (${onFile})` : ""}.`,
        kind === "opener"
          ? `End your opening message with this question, in your own natural words: "${q.question}"`
          : kind === "follow_up"
            ? `This is a follow-up after silence. The conversation stopped at this question: "${q.question}". Follow the SPECIFIC ANGLE you were given for this follow-up, and bring the question back only in new words that fit that angle. Never reuse the wording of an earlier message.`
            : `${ANSWER_FIRST} Then ask exactly this, in your own natural words, as the only question in your message: "${q.question}"`,
        ...(pushback ? ["They pushed back on that question. Say in a few words why the team needs it (so the right person comes out prepared), then ask it once more, plainly. Do not lecture and do not repeat your last wording."] : []),
        ...priceLine,
        "Do not offer or mention times, do not ask for the zip or the address, and do not ask any other question this turn. Never re-ask anything listed as on file.",
      ]),
    }
  }

  const screen = questions.find((q) => !q.required && screening.has(q.key) && !answers[q.key] && askedCount(q.key) === 0)
  if (screen && kind !== "follow_up") {
    return {
      ...base, stage: "screening", blockSlots: true, ask: { key: screen.key, question: screen.question, kind: "screening" },
      directive: directive([
        "Every must-have answer is on file. One more question matters before times are offered.",
        `${ANSWER_FIRST} Then ask exactly this, in your own natural words, as the only question in your message: "${screen.question}"`,
        "Ask it once. If they do not have an answer, that is fine: never press, and never say why you are asking.",
        ...priceLine,
        "Do not offer or mention times this turn.",
      ]),
    }
  }

  if (!zip) {
    return {
      ...base, stage: "need_zip", blockSlots: true, ask: { key: ZIP_KEY, question: ZIP_QUESTION, kind: "zip" },
      directive: directive([
        "Every must-have answer is on file. The next step is the zip code, so the right times can be checked.",
        kind === "follow_up"
          ? `Pick the conversation up by asking for the zip code in an easy way: "${ZIP_QUESTION}"`
          : `${ANSWER_FIRST} Then ask for the zip code as the only question in your message: "${ZIP_QUESTION}"`,
        ...priceLine,
        "Do not say you are checking, pulling up or looking for times. Ask for the zip, nothing else.",
      ]),
    }
  }

  if (!slotsOffered) {
    return {
      ...base, stage: "offer_times", forceSlots: kind === "reply",
      directive: directive([
        "Every must-have answer and the zip are on file. Offer times NOW, in this message.",
        kind === "reply"
          ? "Call find_available_slots (the system requires it this turn), then offer two of the windows it returns. Never say you will check or pull up times: the check has already happened by the time you write."
          : "Invite them to grab a time for the measure, in one short line.",
        ANSWER_FIRST, ...priceLine,
        "Shape of the message: the two windows, then one question (which works better). Nothing about what happens at the measure and nothing about offers or discounts in this message.",
      ]),
    }
  }

  const noFirstName = !(lead.first_name as string | null)?.trim()
  const noLastName = !(lead.last_name as string | null)?.trim()
  return {
    ...base, stage: "scheduling",
    directive: directive([
      "Times are on the table. The remaining steps, in order: their pick, the full street address (house number and street), the recap with a yes, then book.",
      "When they have picked one of the times you offered, move to the next step (the address, or the recap). Do not look up or list times again unless they ask for a different day or time: then call find_available_slots and offer only what it returns. When a day or time they ask for is not open, say that exact day or time is not open; never call a day unavailable when it has an open window.",
      ...(noFirstName
        ? ["Their name is not on file and a booking needs one: right after the address, ask \"And what's your full name for the booking?\" as its own message, before the recap."]
        : noLastName ? ["Their last name is not on file: ask for it once, right before the recap (\"And your last name for the booking?\"). If they skip it, book anyway."] : []),
      ANSWER_FIRST, ...priceLine,
      "Do not go back to qualifying questions.",
    ]),
  }
}

/** Merges keys into the lead's metadata (read fresh, so a save made earlier in the turn is kept). */
async function patchMeta(db: Db, leadId: string, patch: Record<string, unknown>): Promise<void> {
  const { data } = await db.from("leads").select("metadata").eq("id", leadId).maybeSingle()
  const meta = { ...(((data?.metadata ?? {}) as Record<string, unknown>) ?? {}) }
  for (const [k, v] of Object.entries(patch)) {
    if (v === null || v === undefined) delete meta[k]
    else meta[k] = v
  }
  await db.from("leads").update({ metadata: meta }).eq("id", leadId)
}

/** Counts a question as asked. Kept on the lead so "asked twice, no answer" is a fact, not a guess. */
export async function recordAsk(db: Db, leadId: string, key: string): Promise<void> {
  const { data } = await db.from("leads").select("metadata").eq("id", leadId).maybeSingle()
  const meta = ((data?.metadata ?? {}) as Record<string, unknown>) ?? {}
  const asks = ((meta.qualification_asks ?? {}) as Record<string, number>) ?? {}
  await db.from("leads").update({ metadata: { ...meta, qualification_asks: { ...asks, [key]: (Number(asks[key] ?? 0) || 0) + 1 } } }).eq("id", leadId)
}

/** A dollar amount or a per-square-foot price in a message. */
const MONEY = /\$\s?\d[\d,]*(\.\d+)?|\b\d[\d,]*(\.\d+)?\s?(dollars|bucks)\b|\b\d[\d,.]*\s?(k|grand)\b(?=[^a-z]|$)|\b\d[\d,.]*\s*(a|per|\/)\s*(sq|square)/gi

/**
 * Every money figure the message states that the company's own offer lines do
 * not contain. Empty means the message is clean.
 */
export function unapprovedPrices(message: string, approvedLines: string): string[] {
  const approved = approvedLines.replace(/[\s,]/g, "").toLowerCase()
  return [...new Set((message.match(MONEY) ?? []).map((m) => m.trim()))]
    .filter((m) => !approved.includes(m.replace(/[\s,]/g, "").toLowerCase()))
}

/** The price answer used when a reply still carries a number after one rewrite. */
export const PRICE_FALLBACK = "The exact price comes from the in-home measure, since it depends on the rooms, the subfloor and the product you pick."

/** True when the message moves the conversation: it asks something. */
export function asksSomething(message: string): boolean {
  return /\?/.test(message)
}
