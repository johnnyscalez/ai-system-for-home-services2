/**
 * Follow-up sequence definitions and schedule builders.
 *
 * NO-REPLY sequence (lead never responded):
 *   Step 1 — 30 min     — Voice call, or a short SMS bump when voice is off
 *   Step 2 — 24h        — SMS         (gentle next-day touch)
 *   Step 3 — Day 2, 9am — SMS         (fresh morning, different angle)
 *   Step 4 — Day 2, 12pm — Voice call (skipped when voice is off: step 3 already covers the day)
 *   Step 5 — Day 4, 9am — SMS         (value / urgency angle)
 *   Step 6 — Day 7, 9am — SMS         (closing the loop)
 *   Step 7 — Day 14, 9am — SMS        (long game / seasonal)
 *
 * REPLIED-NOT-BOOKED sequence (lead replied but didn't book):
 *   Step 1 — 4h               — SMS
 *   Step 2 — Next day @ 9am   — SMS  (morning-after casual touch)
 *   Step 3 — 48h              — Voice call, or an SMS when voice is off
 *   Step 4 — 5d               — SMS  (final)
 *
 * Whether a "voice" step really is a call is decided when the step FIRES, not when
 * it is inserted: the cron asks voiceEnabled(company) (lib/voice-enabled.ts). That
 * keeps every insert site identical and makes the switch apply to rows that already
 * exist. With voice off the cadence stays intact as text messages.
 *
 * CONTRACTOR ACCOUNTS use buildMeasureFollowUpSchedule instead for a lead who
 * replied: up to eight texts over 30 days, written by lib/follow-up-writer.ts
 * from the conversation itself. The cadence above is FieldBuilt's own sales tenant.
 *
 * All "dayOffset + localHour" steps are scheduled in the company's timezone
 * so they fire at the right wall-clock time regardless of UTC.
 */

/**
 * Terminal lead statuses — ANY automated outreach (SMS sequences, voice
 * steps, scheduled callbacks) must stop for a lead in one of these states.
 * The single source of truth: the SMS engine historically wrote "lost" while
 * the voice engine wrote "closed_lost", and the cron only recognized one of
 * them — so follow-ups kept firing after an opt-out (audit C8). Every
 * outreach gate checks THIS list, both spellings included forever.
 */
export const TERMINAL_LEAD_STATUSES = [
  "appointment_booked",
  "closed",
  "closed_won",
  "closed_lost",
  "lost",
  "unqualified",
] as const

/**
 * No follow-up reaches a lead at or after this hour, in the company's timezone
 * (Jonathan, 2026-12-01). Applies to every contractor account, now and future:
 * texts, calls and the quote chase. A step that comes due later waits for the
 * next morning. Replies to the lead, the opener right after opt-in, booking
 * confirmations and reminders are not follow-ups and are not held back.
 * FieldBuilt's own sales tenant keeps its own hours.
 */
export const FOLLOW_UP_LAST_HOUR = 18

/** The hour follow-ups stop: the account's own end, never later than 6 PM for contractors. */
export function followUpEndHour(configuredEnd: number, serviceType: string | null | undefined): number {
  return serviceType === "fieldbuilt_sales" ? configuredEnd : Math.min(configuredEnd, FOLLOW_UP_LAST_HOUR)
}

export function isTerminalLeadStatus(status: string | null | undefined): boolean {
  return !!status && (TERMINAL_LEAD_STATUSES as readonly string[]).includes(status)
}

/**
 * After the measure: the quote is owed (measure_done) or out (quote_sent). These
 * are NOT terminal: the quote chase keeps texting until the lead signs or says no.
 */
export const POST_MEASURE_STATUSES = ["measure_done", "quote_sent"] as const

export function isPostMeasureStatus(status: string | null | undefined): boolean {
  return !!status && (POST_MEASURE_STATUSES as readonly string[]).includes(status)
}

// Any Supabase client flavour (service role or server) works with these helpers.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type SequencesDb = { from: (t: string) => any }

export type StepType = "sms" | "voice"

export type SequenceStep = {
  step: number
  type: StepType
  scheduledAt: Date
}

/**
 * Post-reply sequence bookkeeping — ONE implementation for every channel.
 * Cancels the no-reply steps (they replied), then either re-arms the
 * replied-not-booked nurture from now, or cancels everything when the turn
 * ended terminally. Lived only in the SMS webhook for months — so every
 * Messenger lead who engaged and went quiet got NO nurture at all (class K,
 * found via Brittany).
 */
export async function reseedRepliedNotBooked(
  supabase: SequencesDb,
  leadId: string,
  companyId: string,
  action: { type?: string; status?: string } | undefined
): Promise<"reseeded" | "cancelled_all"> {
  // They replied — the no-reply track is over either way
  await supabase.from("sequences")
    .update({ status: "cancelled" })
    .eq("lead_id", leadId).eq("sequence_type", "no_reply").eq("status", "pending")

  // Status must be re-read AFTER the AI turn — the turn may have set
  // closed_lost (opt-out, decline); scheduling from the stale pre-turn status
  // re-armed follow-ups for a lead who just said no (audit C8).
  const { data: postTurn } = await supabase
    .from("leads").select("status, ai_paused, needs_attention").eq("id", leadId).single()
  const postStatus = (postTurn?.status as string | undefined) ?? ""
  const contractor = await isContractor(supabase, companyId)
  // Contractors: a lead handed to the owner still has no measure booked, so it is
  // still followed up (Jonathan, 2026-12-29). Only the sales tenant stops here.
  const withPerson = !contractor && ( postTurn?.needs_attention === true || postStatus === "needs_attention")

  // Quote stage: the lead is past booking, so the "replied but did not book"
  // nurture makes no sense, and the quote chase must survive a reply (it only
  // stops on signed / lost / opt-out, which cancel every pending step elsewhere).
  if (isPostMeasureStatus(postStatus) && !postTurn?.ai_paused && !withPerson) {
    await supabase.from("sequences")
      .update({ status: "cancelled" })
      .eq("lead_id", leadId).eq("sequence_type", "replied_not_booked").eq("status", "pending")
    return "reseeded"
  }
  const skip = ["closed", "closed_won", "closed_lost", "appointment_booked", "lost", "unqualified", "needs_attention", "cold"]
  const shouldSchedule =
    action?.type !== "book_appointment" &&
    !(action?.type === "update_status" && (action.status === "closed_lost" || (action.status === "needs_attention" && !contractor))) &&
    !postTurn?.ai_paused &&
    !withPerson &&
    !(skip.includes(postStatus) && !(contractor && ["cold", "needs_attention"].includes(postStatus)))

  if (!shouldSchedule) {
    await supabase.from("sequences")
      .update({ status: "cancelled" })
      .eq("lead_id", leadId).eq("status", "pending")
    return "cancelled_all"
  }

  if (contractor) {
    await armMeasureFollowUps(supabase, leadId, companyId)
    return "reseeded"
  }

  await supabase.from("sequences")
    .update({ status: "cancelled" })
    .eq("lead_id", leadId).eq("sequence_type", "replied_not_booked").eq("status", "pending")

  const { data: agentCfg } = await supabase
    .from("ai_agent_config").select("timezone").eq("company_id", companyId).single()
  const tz = (agentCfg?.timezone as string | null) ?? "America/New_York"
  const steps = buildRepliedNotBookedSchedule(new Date(), tz)
  await supabase.from("sequences").insert(
    steps.map((s) => ({
      lead_id: leadId,
      company_id: companyId,
      sequence_type: "replied_not_booked",
      step: s.step,
      scheduled_at: s.scheduledAt.toISOString(),
      status: "pending",
    }))
  )
  return "reseeded"
}

/** Every account except FieldBuilt's own sales tenant. */
export async function isContractor(supabase: SequencesDb, companyId: string): Promise<boolean> {
  const { data } = await supabase.from("companies").select("service_type").eq("id", companyId).maybeSingle()
  return !!data && data.service_type !== "fieldbuilt_sales"
}

/**
 * CONTRACTORS: follow up a lead who has talked to us until the measure is booked.
 * Replaces whatever was pending. metadata.final marks the last text and
 * metadata.cold the one after which a silent lead counts as cold.
 */
export async function armMeasureFollowUps(
  supabase: SequencesDb,
  leadId: string,
  companyId: string,
  from = new Date()
): Promise<void> {
  await supabase.from("sequences")
    .update({ status: "cancelled" })
    .eq("lead_id", leadId).in("sequence_type", ["no_reply", "replied_not_booked"]).eq("status", "pending")
  const { data: agentCfg } = await supabase
    .from("ai_agent_config").select("timezone").eq("company_id", companyId).maybeSingle()
  const steps = buildMeasureFollowUpSchedule(from, (agentCfg?.timezone as string | null) ?? "America/New_York")
  await supabase.from("sequences").insert(
    steps.map((s, i) => ({
      lead_id: leadId,
      company_id: companyId,
      sequence_type: "replied_not_booked",
      step: s.step,
      scheduled_at: s.scheduledAt.toISOString(),
      status: "pending",
      metadata: { ...(i === steps.length - 1 ? { final: true } : {}), ...(i === steps.length - 2 ? { cold: true } : {}) },
    }))
  )
}

// Voice steps: no_reply steps 1 and 4 / replied_not_booked step 3
export function isVoiceStep(sequenceType: string, step: number): boolean {
  if (sequenceType === "no_reply" && (step === 1 || step === 4)) return true
  if (sequenceType === "replied_not_booked" && step === 3) return true
  return false
}

/**
 * What a voice step becomes for a company with the voice agent OFF.
 * "sms"  = send a text in its place (uses FOLLOW_UP_ANGLE for the step).
 * "skip" = cancel it: another text already lands the same morning.
 */
export function voiceStepWithoutVoice(sequenceType: string, step: number): "sms" | "skip" {
  if (sequenceType === "no_reply" && step === 4) return "skip"
  return "sms"
}

// Last step for each sequence — used to detect sequence exhaustion
export const LAST_STEP: Record<string, number> = {
  no_reply: 7,
  replied_not_booked: 4,
  quote_follow_up: 6,
}

// Per-step AI follow-up instructions (injected into the AI prompt)
export const FOLLOW_UP_ANGLE: Record<string, string> = {
  // Text versions of the voice steps, used only when the voice agent is off.
  "no_reply:1":             "About half an hour since your first text and no reply yet. One very short, friendly bump that makes it easy to answer with a word or two. Do not repeat your opener and do not re-introduce yourself.",
  "replied_not_booked:3":   "Two days since they last replied and nothing is booked. One short text that picks up exactly where the conversation stopped and offers to get the visit on the calendar.",
  "no_reply:2":             "It's been about 24 hours — one more gentle touch. Different angle from your opener. Short.",
  "no_reply:3":             "Day 2 morning. Fresh start — brief, different angle from anything you've already sent.",
  "no_reply:5":             "Day 4. Offer value or light urgency. If your PRICES block has a CURRENT ADVERTISED OFFER, that offer is the value: name it in a few words, exactly as written (with its end date if it has one), as the reason to grab a time. Not chasing.",
  "no_reply:6":             "Day 7. Last active attempt. Close the loop politely, make it easy for them to reply.",
  "no_reply:7":             "Day 14. Long game — seasonal or situational angle. Zero pressure, just staying relevant.",
  "replied_not_booked:1":   "They replied but haven't booked yet. Casual 4-hour check-in — keep it short and human.",
  "replied_not_booked:2":   "Morning after they replied — fresh, brief, low-key. If there is a CURRENT ADVERTISED OFFER and you have not mentioned it in your last two messages, remind them of it in a few words as the reason to get the visit booked. No pressure at all.",
  "replied_not_booked:4":   "Final follow-up. They replied but never booked. Low-pressure, no guilt — just closing the loop.",
  // Quote chase: the measure happened and the quote is with the homeowner.
  "quote_follow_up:1":      "The quote went out yesterday. Check that it arrived and ask if anything in it needs explaining. One short text.",
  "quote_follow_up:2":      "Three days since the quote. Ask where they landed on it and offer to answer questions. Short, no pressure.",
  "quote_follow_up:3":      "A week since the quote. Ask what is holding the decision, in a way that makes it easy to say it plainly (timing, price, comparing quotes).",
  "quote_follow_up:4":      "Two weeks since the quote. Friendly check in. If the company knowledge mentions a current offer or an install lead time, mention that one fact; otherwise just ask if they want to move forward.",
  "quote_follow_up:5":      "Three weeks since the quote. Short and direct: are they still planning to do the floors, yes or no is fine.",
  "quote_follow_up:6":      "Last check in on the quote. Ask whether to keep it open or close it out, and make a no easy to give.",
}

/**
 * Converts a local time (dayOffset days from baseDate, at localHour:00)
 * to the correct UTC Date using the company's timezone.
 */
export function localDayTime(
  baseDate: Date,
  daysOffset: number,
  localHour: number,
  timezone: string
): Date {
  // Compute the target calendar date in the company timezone
  const target = new Date(baseDate.getTime() + daysOffset * 24 * 60 * 60 * 1000)
  const dateStr = target.toLocaleDateString("en-CA", { timeZone: timezone }) // "YYYY-MM-DD"

  // Find the UTC offset on this date by checking what local hour noon UTC maps to
  const noonRef = new Date(dateStr + "T12:00:00.000Z")
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    hour: "2-digit",
    hour12: false,
  })
  const localHourAtNoon = parseInt(
    fmt.formatToParts(noonRef).find((p) => p.type === "hour")!.value
  )

  // utcHour = localHour - (localNoonHour - 12)
  let utcHour = localHour - localHourAtNoon + 12
  let adjustedDate = dateStr

  if (utcHour < 0) {
    utcHour += 24
    const d = new Date(dateStr + "T00:00:00Z")
    d.setUTCDate(d.getUTCDate() - 1)
    adjustedDate = d.toISOString().slice(0, 10)
  } else if (utcHour >= 24) {
    utcHour -= 24
    const d = new Date(dateStr + "T00:00:00Z")
    d.setUTCDate(d.getUTCDate() + 1)
    adjustedDate = d.toISOString().slice(0, 10)
  }

  return new Date(`${adjustedDate}T${String(utcHour).padStart(2, "0")}:00:00.000Z`)
}

/**
 * Builds all 7 no_reply follow-up steps, pre-computed relative to when the
 * lead arrived (leadCreatedAt). All steps are inserted at lead-creation time
 * so the cron just fires them — no next-step scheduling needed.
 */
export function buildNoReplySchedule(leadCreatedAt: Date, timezone: string): SequenceStep[] {
  return [
    // Step 1: 30 min — Voice call
    {
      step: 1,
      type: "voice",
      scheduledAt: new Date(leadCreatedAt.getTime() + 30 * 60 * 1000),
    },
    // Step 2: 24h — SMS
    {
      step: 2,
      type: "sms",
      scheduledAt: new Date(leadCreatedAt.getTime() + 24 * 60 * 60 * 1000),
    },
    // Step 3: Day 2 @ 9am local — SMS
    {
      step: 3,
      type: "sms",
      scheduledAt: localDayTime(leadCreatedAt, 2, 9, timezone),
    },
    // Step 4: Day 2 @ 12pm local — Voice call
    {
      step: 4,
      type: "voice",
      scheduledAt: localDayTime(leadCreatedAt, 2, 12, timezone),
    },
    // Step 5: Day 4 @ 9am local — SMS
    {
      step: 5,
      type: "sms",
      scheduledAt: localDayTime(leadCreatedAt, 4, 9, timezone),
    },
    // Step 6: Day 7 @ 9am local — SMS
    {
      step: 6,
      type: "sms",
      scheduledAt: localDayTime(leadCreatedAt, 7, 9, timezone),
    },
    // Step 7: Day 14 @ 9am local — SMS
    {
      step: 7,
      type: "sms",
      scheduledAt: localDayTime(leadCreatedAt, 14, 9, timezone),
    },
  ]
}

/**
 * Builds all 4 replied-not-booked steps. Timer starts from lastReplyAt
 * and resets on every new reply so the 4h window is always from the
 * lead's most recent message.
 *
 * Step 2 fires at 9am the next local morning — always a civilised hour
 * regardless of when the lead originally replied.
 */
export function buildRepliedNotBookedSchedule(lastReplyAt: Date, timezone: string): SequenceStep[] {
  return [
    // Step 1: 4h — SMS
    {
      step: 1,
      type: "sms",
      scheduledAt: new Date(lastReplyAt.getTime() + 4 * 60 * 60 * 1000),
    },
    // Step 2: Next day @ 9am local — SMS (morning-after casual touch)
    {
      step: 2,
      type: "sms",
      scheduledAt: localDayTime(lastReplyAt, 1, 9, timezone),
    },
    // Step 3: 48h — Voice call
    {
      step: 3,
      type: "voice",
      scheduledAt: new Date(lastReplyAt.getTime() + 48 * 60 * 60 * 1000),
    },
    // Step 4: 5d — SMS (final)
    {
      step: 4,
      type: "sms",
      scheduledAt: new Date(lastReplyAt.getTime() + 5 * 24 * 60 * 60 * 1000),
    },
  ]
}

/**
 * CONTRACTORS: the texts to a lead who replied and has no measure booked.
 * The first lands 4 hours after their message, only when that is still the same
 * day and before 6 PM; otherwise the next morning's text is the first one, so
 * two never land hours apart. Then days 1, 3, 5, 8, 14, 21 and 30.
 */
export function buildMeasureFollowUpSchedule(lastReplyAt: Date, timezone: string): SequenceStep[] {
  const hour = Number(new Intl.DateTimeFormat("en-US", { timeZone: timezone, hour: "numeric", hour12: false }).format(lastReplyAt)) % 24
  const times: Date[] = []
  if (hour < 5) times.push(localDayTime(lastReplyAt, 0, 10, timezone))
  else if (hour < FOLLOW_UP_LAST_HOUR - 4) times.push(new Date(lastReplyAt.getTime() + 4 * 60 * 60 * 1000))
  for (const [day, at] of [[1, 10], [3, 14], [5, 10], [8, 14], [14, 10], [21, 14], [30, 10]]) {
    times.push(localDayTime(lastReplyAt, day, at, timezone))
  }
  return times.map((scheduledAt, i) => ({ step: i + 1, type: "sms" as StepType, scheduledAt }))
}

/**
 * QUOTE CHASE: "every quote chased until it signs or says no". Six texts over a
 * month from the day the quote went out, each at 10am local.
 */
export function buildQuoteFollowUpSchedule(quoteSentAt: Date, timezone: string): SequenceStep[] {
  const days = [1, 3, 7, 14, 21, 30]
  return days.map((d, i) => ({
    step: i + 1,
    type: "sms" as StepType,
    scheduledAt: localDayTime(quoteSentAt, d, 10, timezone),
  }))
}

/** Start (or restart) the quote chase for a lead. Idempotent: pending chase steps are replaced. */
export async function startQuoteChase(
  supabase: SequencesDb,
  leadId: string,
  companyId: string
): Promise<void> {
  // Booking-stage nurtures are over once a quote exists.
  await supabase.from("sequences")
    .update({ status: "cancelled" })
    .eq("lead_id", leadId).eq("status", "pending")
  const { data: agentCfg } = await supabase
    .from("ai_agent_config").select("timezone").eq("company_id", companyId).maybeSingle()
  const tz = (agentCfg?.timezone as string | null) ?? "America/New_York"
  const steps = buildQuoteFollowUpSchedule(new Date(), tz)
  await supabase.from("sequences").insert(
    steps.map((s) => ({
      lead_id: leadId,
      company_id: companyId,
      sequence_type: "quote_follow_up",
      step: s.step,
      scheduled_at: s.scheduledAt.toISOString(),
      status: "pending",
    }))
  )
}

/** Stop every automated touch for a lead (signed, lost, or handed to a person). */
export async function stopAllSequences(
  supabase: SequencesDb,
  leadId: string
): Promise<void> {
  await supabase.from("sequences")
    .update({ status: "cancelled" })
    .eq("lead_id", leadId).eq("status", "pending")
}


// ── Pipeline status ordering guard ────────────────────────────────────────────
// A lead who has BOOKED must never slide back to a discovery-stage status
// because the model calls update_lead_status("qualified") on a post-booking
// "thanks!" turn (observed live: Tasha Gaskin showed `qualified` in the CRM
// while her appointment stood). Forward moves and terminal moves stay legal.
const PRE_BOOKING_STATUSES = new Set([
  "new", "just_came_in", "contacted", "active_conversation", "following_up",
  "followed_up", "nurturing", "cold", "qualified",
])
export function isStatusDowngrade(current: string | null | undefined, next: string | null | undefined): boolean {
  if (!current || !next) return false
  return current === "appointment_booked" && PRE_BOOKING_STATUSES.has(next)
}

/**
 * Statuses the AI may never overwrite on its own: a signed deal, a lead in the
 * quote stage, a lead a person was asked to handle. Only a person (CRM) or a
 * booking moves a lead out of these.
 */
const AI_PROTECTED_STATUSES = new Set(["closed", "closed_won", "measure_done", "quote_sent"])
export function aiMayNotOverwriteStatus(current: string | null | undefined, next: string | null | undefined): boolean {
  if (!current || !next || current === next) return false
  if (!AI_PROTECTED_STATUSES.has(current)) return false
  // The lead saying no, or needing a person, is always allowed through.
  return !["lost", "closed_lost", "needs_attention"].includes(next)
}

/**
 * The complete guard: a downgrade is only blocked while the lead ACTUALLY
 * still has a scheduled appointment. Without this check, an appointment
 * cancelled by any path that doesn't touch lead.status (office cancels in
 * HCP → reconcile mirrors it) left the lead frozen at appointment_booked
 * forever, with every legitimate status move rejected.
 */
export async function statusDowngradeBlocked(
  db: SequencesDb,
  leadId: string,
  current: string | null | undefined,
  next: string | null | undefined
): Promise<boolean> {
  if (!isStatusDowngrade(current, next)) return false
  const { count } = await db
    .from("appointments")
    .select("*", { count: "exact", head: true })
    .eq("lead_id", leadId)
    .eq("status", "scheduled")
  return (count ?? 0) > 0
}
