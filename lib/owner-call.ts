// "Brian, our CEO, will call you today."
//
// Every hand-off from the assistant to a person says the same thing, in words
// built here in code: WHO will call (the owner, by first name and title) and
// WHEN. A model-written hand-off used to promise whatever sounded good ("within
// 24 hours", "shortly", "today" at 9pm), or name nobody at all.
//
// The owner's name and title come from the account's own onboarding answers
// (intake.business.ownerName / ownerTitle), so nothing here is specific to one
// client. An account with no owner name on file gets "Someone from our team".
//
// "today" is only said when it can be true: before the cut-off hour on a day
// the company works. After that it is "tomorrow", or the next working day by name.

import { loadIntake } from "@/lib/intake"
import { holidayAt } from "@/lib/holidays"

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- accepts any Supabase client flavour
type Db = { from: (table: string) => any }

export type OwnerRef = {
  /** "Brian", or "" when the account has no owner name on file */
  first: string
  /** "CEO", "owner" */
  title: string
  /** "today" | "tomorrow" | "on Monday" */
  when: string
}

/** A call promised for "today" must still fit in the day. */
const SAME_DAY_CUTOFF_HOUR = 17
const DEFAULT_DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday"]

/** When the owner's call can honestly be promised for, in the company's clock. */
export function callWhen(timeZone: string, availableDays: string[] | null | undefined, now = new Date()): string {
  const days = (availableDays?.length ? availableDays : DEFAULT_DAYS).map((d) => d.toLowerCase())
  const local = (d: Date) => {
    const parts = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "long", hour: "numeric", hour12: false }).formatToParts(d)
    return {
      weekday: (parts.find((p) => p.type === "weekday")?.value ?? "").toLowerCase(),
      hour: Number(parts.find((p) => p.type === "hour")?.value ?? "0") % 24,
    }
  }
  // A working day: one the company works that is not a holiday it is closed on.
  const working = (d: Date) => days.includes(local(d).weekday) && !holidayAt(d, timeZone)
  const today = local(now)
  if (working(now) && today.hour < SAME_DAY_CUTOFF_HOUR) return "today"
  for (let i = 1; i <= 10; i++) {
    const d = new Date(now.getTime() + i * 24 * 60 * 60 * 1000)
    if (!working(d)) continue
    const name = local(d).weekday
    return i === 1 ? "tomorrow" : `on ${name[0].toUpperCase()}${name.slice(1)}`
  }
  return "tomorrow"
}

export function ownerFrom(
  business: { ownerName?: string; ownerTitle?: string } | null | undefined,
  timeZone: string,
  availableDays: string[] | null | undefined,
  now = new Date()
): OwnerRef {
  const raw = (business?.ownerName ?? "").trim().split(/\s+/)[0] ?? ""
  const first = /^[a-zA-Z][a-zA-Z'-]{1,20}$/.test(raw) ? raw[0].toUpperCase() + raw.slice(1) : ""
  const title = (business?.ownerTitle ?? "").trim().slice(0, 30) || "owner"
  return { first, title, when: callWhen(timeZone, availableDays, now) }
}

export async function loadOwner(db: Db, companyId: string, now = new Date()): Promise<OwnerRef> {
  const [intake, { data: cfg }] = await Promise.all([
    loadIntake(db, companyId).catch(() => null),
    db.from("ai_agent_config").select("timezone, available_days").eq("company_id", companyId).maybeSingle(),
  ])
  return ownerFrom(
    intake?.business ?? null,
    (cfg?.timezone as string | null) ?? "America/New_York",
    (cfg?.available_days as string[] | null) ?? null,
    now
  )
}

/** "Brian, our CEO," or "Someone from our team" */
const who = (o: OwnerRef) => (o.first ? `${o.first}, our ${o.title},` : "Someone from our team")
/** "Brian" or "The team" */
const short = (o: OwnerRef) => o.first || "The team"

export type HandoffKind =
  | "wants_call"      // asked for a call or a person
  | "owner_issue"     // a problem with past work, a complaint, something that is not a new project
  | "owner_question"  // asked something only the owner can verify (the conversation goes on)
  | "refused"         // would not answer a must-have question
  | "out_of_area"
  | "calendar_full"
  | "generic"

/** The one sentence set every hand-off uses. */
export function handoffText(kind: HandoffKind, o: OwnerRef, opts: { upset?: boolean } = {}): string {
  switch (kind) {
    case "wants_call":
      return `No problem. I'm the AI assistant here and I work by text, so ${who(o).replace(/^Someone/, "someone")} will call you ${o.when}.`
    case "owner_issue":
      return `${opts.upset ? "Sorry you're dealing with that." : "Got it."} ${who(o)} will call you ${o.when} to go over it with you.`
    case "owner_question":
      return `${who(o)} will call you ${o.when} to verify this.`
    case "refused":
      return `No problem. ${who(o)} will call you ${o.when} to get you scheduled.`
    case "out_of_area":
      return `We checked and that zip is outside the area we normally cover. ${who(o)} will call you ${o.when} to see if we can make it work.`
    case "calendar_full":
      return `We checked and the calendar is full right now. ${who(o)} will call you ${o.when} to find a time.`
    default:
      return `Understood. ${who(o)} will call you ${o.when}.`
  }
}

/** A message that only says thanks or ok, with nothing to answer. */
export function isPlainThanks(inbound: string | null): boolean {
  const t = (inbound ?? "").trim().toLowerCase()
  if (!t || t.length > 60 || /\?/.test(t)) return false
  if (/\b(when|what|where|who|how|why|which|can|could|number|time|call(ing)?|price|cost|book)\b/.test(t)) return false
  return /\b(thanks|thank you|thank u|thx|ty|sounds good|sounds great|perfect|got it|will do|appreciate it)\b/.test(t) ||
    /^(ok|okay|k|kk|cool|great|alright|all right|👍|🙏)[\s.!]*$/.test(t)
}

/** The fixed reply to a lead who is already waiting on the owner's call. */
export function holdingText(o: OwnerRef, inbound: string | null): string {
  return isPlainThanks(inbound) ? "You're welcome. Talk soon." : `${short(o)} has your message and will call you ${o.when}.`
}

/** What the owner's alert says was promised: "They were told Brian will call today." */
export function promisedLine(o: OwnerRef): string {
  return `They were told ${o.first || "someone"} will call ${o.when}`
}
