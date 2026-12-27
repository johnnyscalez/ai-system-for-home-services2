"use client"

import { useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import type { FunnelConfig, QuizStep } from "@/lib/funnels"
import { PlankFloor } from "./PlankFloor"
import { metaCookies, newEventId, pixelCustom, pixelLead } from "@/lib/funnels/pixel"
import { trackAt } from "@/components/site/Tracker"

// The estimator quiz (playbook funnel type D): one question per screen, tap to
// advance, a gentle stop for renters and out-of-area ZIPs, name and phone last.

type Answers = Record<string, string | string[]>
type Stop = { title: string; body: string; backLabel: string }

const UTM_KEYS = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "fbclid"]

function formatPhone(raw: string): string {
  const d = raw.replace(/\D/g, "").replace(/^1/, "").slice(0, 10)
  if (d.length < 4) return d
  if (d.length < 7) return `(${d.slice(0, 3)}) ${d.slice(3)}`
  return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`
}

export function EstimatorQuiz({ funnel, serviceZips }: { funnel: FunnelConfig; serviceZips: string[] }) {
  const router = useRouter()
  const steps = funnel.quiz.steps
  const total = steps.length + 1
  const [index, setIndex] = useState(0)
  const [answers, setAnswers] = useState<Answers>({})
  const [stop, setStop] = useState<Stop | null>(null)
  const [zip, setZip] = useState("")
  const [zipError, setZipError] = useState("")
  const [firstName, setFirstName] = useState("")
  const [phone, setPhone] = useState("")
  const [email, setEmail] = useState("")
  const [trap, setTrap] = useState("")
  // When the page opened: a person needs seconds to get through the quiz, a bot does not.
  const openedAt = useRef(0)
  // Our own record of the visit (site_events): page opened, each answer, the
  // contact screen, the submit and why a submit was refused.
  const log = (event: string, payload: Record<string, unknown> = {}) => trackAt(`/f/${funnel.slug}`, event, payload)
  useEffect(() => {
    if (openedAt.current) return
    openedAt.current = Date.now()
    log("page_view")
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const [sending, setSending] = useState(false)
  const [error, setError] = useState("")
  const headingRef = useRef<HTMLHeadingElement>(null)
  const moved = useRef(false)
  const zipSet = useRef(new Set(serviceZips))

  // Move focus to the new question after the homeowner answers (not on first load).
  useEffect(() => {
    if (moved.current) headingRef.current?.focus({ preventScroll: true })
  }, [index, stop])

  const go = (next: number) => {
    moved.current = true
    setIndex(next)
  }

  // Pixel: first answer and reaching the contact screen, once each per visit.
  const startedRef = useRef(false)
  const completedRef = useRef(false)
  const markStarted = () => {
    if (startedRef.current) return
    startedRef.current = true
    pixelCustom(funnel.metaPixelId, "QuizStarted", { form: funnel.quiz.formId })
  }
  useEffect(() => {
    if (index === steps.length && !completedRef.current) {
      completedRef.current = true
      pixelCustom(funnel.metaPixelId, "QuizCompleted", { form: funnel.quiz.formId })
      log("quiz_step", { step: steps.length + 1, step_key: "contact_view" })
    }
  }, [index, steps.length, funnel.metaPixelId, funnel.quiz.formId])

  const step: QuizStep | null = index < steps.length ? steps[index] : null
  const progress = index / total

  function pickSingle(s: Extract<QuizStep, { kind: "single" }>, value: string) {
    markStarted()
    setAnswers((a) => ({ ...a, [s.field]: value }))
    const dq = s.disqualify?.[value]
    log(dq ? "quiz_disqualified" : "quiz_step", { step: index + 1, step_key: s.field, value })
    // A beat so the chosen button visibly fills before the next question.
    window.setTimeout(() => {
      if (dq) {
        moved.current = true
        setStop(dq)
      } else go(index + 1)
    }, 170)
  }

  function toggleMulti(s: Extract<QuizStep, { kind: "multi" }>, value: string) {
    markStarted()
    setAnswers((a) => {
      const cur = Array.isArray(a[s.field]) ? (a[s.field] as string[]) : []
      let next: string[]
      if (cur.includes(value)) next = cur.filter((v) => v !== value)
      else if (value === s.exclusive) next = [value]
      else next = [...cur.filter((v) => v !== s.exclusive), value]
      return { ...a, [s.field]: next }
    })
  }

  function submitZip(s: Extract<QuizStep, { kind: "zip" }>) {
    const z = zip.trim()
    if (!/^\d{5}$/.test(z)) {
      setZipError("Enter the 5-digit ZIP code.")
      return
    }
    setZipError("")
    setAnswers((a) => ({ ...a, [s.field]: z }))
    const outside = zipSet.current.size > 0 && !zipSet.current.has(z)
    log(outside ? "quiz_disqualified" : "quiz_step", { step: index + 1, step_key: s.field, value: z })
    if (outside) {
      moved.current = true
      setStop(s.outOfArea)
      return
    }
    go(index + 1)
  }

  async function submitContact(e: React.FormEvent) {
    e.preventDefault()
    if (sending) return
    setError("")
    // What stopped the submit, never what they typed.
    const refuse = (why: string, message: string) => {
      log("quiz_error", { step: steps.length + 1, step_key: "contact", value: why })
      setError(message)
    }
    if (!firstName.trim()) return refuse("no_name", "Please add your first name.")
    if (phone.replace(/\D/g, "").length !== 10) return refuse("bad_phone", "Please enter a 10-digit mobile number.")
    const mail = email.trim()
    if (funnel.quiz.contact.emailRequired && !mail) return refuse("no_email", "Please add your email for the booking confirmation.")
    if (mail && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(mail)) return refuse("bad_email", "That email doesn't look right. Please check it.")
    setSending(true)
    const utm: Record<string, string> = {}
    const qs = new URLSearchParams(window.location.search)
    for (const k of UTM_KEYS) {
      const v = qs.get(k)
      if (v) utm[k] = v
    }
    const dry = qs.get("dry_run") === "1" ? "?dry_run=1" : ""
    const eventId = newEventId()
    try {
      const res = await fetch(`/api/funnel/${funnel.slug}${dry}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          first_name: firstName.trim(),
          phone,
          email: email.trim(),
          answers,
          consent: true,
          utm,
          company_website: trap,
          elapsed_ms: openedAt.current ? Date.now() - openedAt.current : undefined,
          meta: { event_id: eventId, test_event_code: qs.get("test_event_code") || undefined, ...metaCookies() },
        }),
      })
      const out = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(out.error || "")
      // A dry run fires the browser Lead only while testing in Events Manager.
      if (!dry || qs.get("test_event_code")) pixelLead(funnel.metaPixelId, eventId, { content_name: funnel.quiz.formId })
      log("quiz_submit", { step: steps.length + 1, step_key: dry ? "dry_run" : "lead" })
      try {
        sessionStorage.setItem(`funnel:${funnel.slug}:name`, firstName.trim())
        if (typeof out.booking_token === "string") sessionStorage.setItem(`funnel:${funnel.slug}:book`, out.booking_token)
      } catch {}
      // On the client's own domain the page lives at "/", so its thank-you page is "/thanks".
      const onClientDomain = !window.location.pathname.startsWith("/f/")
      router.push(onClientDomain ? `/thanks${dry}` : `/f/${funnel.slug}/thanks${dry}`)
    } catch (err) {
      setSending(false)
      log("quiz_error", { step: steps.length + 1, step_key: "contact", value: "server", meta: { message: err instanceof Error ? err.message.slice(0, 160) : "" } })
      setError(
        (err instanceof Error && err.message) ||
          `That didn't go through. Please try again, or call ${funnel.phoneDisplay}.`
      )
    }
  }

  const back = () => {
    if (stop) {
      moved.current = true
      setStop(null)
      return
    }
    if (index > 0) go(index - 1)
  }

  // The contact screen counts as the last question: "Question 7 of 7".
  const counter = `Question ${index + 1} of ${total}`

  // "Good news. Brian measures in Mason." Shown above the contact form once a
  // served ZIP has been checked.
  const zipStep = steps.find((s): s is Extract<QuizStep, { kind: "zip" }> => s.kind === "zip")
  const checkedZip = zipStep ? String(answers[zipStep.field] ?? "") : ""
  const goodNews = !zipStep || !checkedZip || !zipStep.inArea
    ? null
    : zipStep.zipTowns?.[checkedZip]
      ? zipStep.inArea.replace("{town}", zipStep.zipTowns[checkedZip])
      : zipStep.inAreaFallback ?? null

  return (
    <div id="quiz" className="rounded-[10px] bg-white text-[var(--ink)] shadow-[0_2px_6px_rgba(15,9,5,0.35)]">
      <div className="px-5 pt-5 sm:px-7 sm:pt-6">
        <PlankFloor progress={progress} label="Quiz progress" />
        <div className="mt-3 flex items-center justify-between text-[13px] text-[var(--ink-2)]">
          <span>{stop ? "" : counter}</span>
          {index === 0 && !stop ? <span>{funnel.hero.quizNote}</span> : null}
          {(index > 0 || stop) && (
            <button
              type="button"
              onClick={back}
              className="-mr-2 rounded px-2 py-1 font-medium text-[var(--ink)] hover:bg-[var(--oak-tint)]"
            >
              <span aria-hidden>‹</span> Back
            </button>
          )}
        </div>
      </div>

      <div key={stop ? `stop-${index}` : index} className="funnel-step px-5 pb-6 pt-3 sm:px-7 sm:pb-7">
        {stop ? (
          <div>
            <h2 ref={headingRef} tabIndex={-1} className="funnel-display text-[26px] font-bold leading-tight outline-none">
              {stop.title}
            </h2>
            <p className="mt-3 text-[16px] leading-relaxed text-[var(--ink-2)]">{stop.body}</p>
            <button
              type="button"
              onClick={back}
              className="funnel-cta mt-5 h-12 rounded-[6px] bg-[var(--ink)] px-5 text-[16px] font-semibold text-white hover:bg-[#3a281c]"
            >
              {stop.backLabel}
            </button>
          </div>
        ) : step?.kind === "single" ? (
          <fieldset>
            <legend className="contents">
              <h2 ref={headingRef} tabIndex={-1} className="funnel-display text-[25px] font-bold leading-tight outline-none sm:text-[28px]">
                {step.question}
              </h2>
            </legend>
            {step.note ? <p className="mt-1 text-[14px] text-[var(--ink-2)]">{step.note}</p> : null}
            <div className={`mt-4 grid gap-2.5 ${step.options.length > 2 ? "grid-cols-2" : "grid-cols-1 sm:grid-cols-2"} ${step.options.length === 6 ? "sm:grid-cols-3" : ""}`}>
              {step.options.map((o) => (
                <button
                  key={o.value}
                  type="button"
                  aria-pressed={answers[step.field] === o.value}
                  onClick={() => pickSingle(step, o.value)}
                  className="funnel-option flex min-h-[56px] flex-col items-start justify-center rounded-[6px] border border-[rgba(36,24,17,0.18)] bg-white px-4 py-2.5 text-left text-[16px] font-semibold leading-snug"
                >
                  {o.label}
                  {o.hint ? <span className="funnel-hint mt-0.5 text-[13px] font-normal text-[var(--ochre)]">{o.hint}</span> : null}
                </button>
              ))}
            </div>
            {index === 0 && funnel.quiz.firstStepFootnote ? (
              <p className="mt-4 text-center text-[13px] text-[var(--ink-2)]">{funnel.quiz.firstStepFootnote}</p>
            ) : null}
          </fieldset>
        ) : step?.kind === "multi" ? (
          <fieldset>
            <legend className="contents">
              <h2 ref={headingRef} tabIndex={-1} className="funnel-display text-[25px] font-bold leading-tight outline-none sm:text-[28px]">
                {step.question}
              </h2>
            </legend>
            <p className="mt-1 text-[14px] text-[var(--ink-2)]">Tap all that apply.</p>
            <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              {step.options.map((o) => {
                const on = Array.isArray(answers[step.field]) && (answers[step.field] as string[]).includes(o.value)
                return (
                  <button
                    key={o.value}
                    type="button"
                    role="checkbox"
                    aria-checked={on}
                    onClick={() => toggleMulti(step, o.value)}
                    className="funnel-option flex min-h-[56px] items-center justify-between gap-2 rounded-[6px] border border-[rgba(36,24,17,0.18)] bg-white px-4 text-left text-[16px] font-semibold"
                  >
                    {o.label}
                    <Tick on={on} />
                  </button>
                )
              })}
            </div>
            <button
              type="button"
              disabled={!(Array.isArray(answers[step.field]) && (answers[step.field] as string[]).length > 0)}
              onClick={() => {
                log("quiz_step", { step: index + 1, step_key: step.field, value: (answers[step.field] as string[]).join(", ").slice(0, 120) })
                go(index + 1)
              }}
              className="funnel-cta mt-4 h-[52px] w-full rounded-[6px] bg-[var(--ink)] text-[16px] font-semibold text-white hover:bg-[#3a281c] disabled:bg-[rgba(36,24,17,0.14)] disabled:text-[var(--ink-2)]"
            >
              Next
            </button>
          </fieldset>
        ) : step?.kind === "zip" ? (
          <form
            noValidate
            onSubmit={(e) => {
              e.preventDefault()
              submitZip(step)
            }}
          >
            <h2 ref={headingRef} tabIndex={-1} className="funnel-display text-[25px] font-bold leading-tight outline-none sm:text-[28px]">
              <label htmlFor="funnel-zip">{step.question}</label>
            </h2>
            {step.note ? <p className="mt-1 text-[14px] text-[var(--ink-2)]">{step.note}</p> : null}
            <input
              id="funnel-zip"
              inputMode="numeric"
              autoComplete="postal-code"
              maxLength={5}
              value={zip}
              onChange={(e) => setZip(e.target.value.replace(/\D/g, "").slice(0, 5))}
              aria-invalid={!!zipError}
              aria-describedby={zipError ? "funnel-zip-err" : undefined}
              placeholder="45215"
              className="mt-4 h-[56px] w-full rounded-[6px] border border-[rgba(36,24,17,0.25)] px-4 text-[20px] tracking-[0.08em] placeholder:text-[rgba(36,24,17,0.3)]"
            />
            {zipError ? <p id="funnel-zip-err" className="mt-2 text-[14px] text-[#9b2c1f]">{zipError}</p> : null}
            <button
              type="submit"
              className="funnel-cta mt-3 h-[52px] w-full rounded-[6px] bg-[var(--ink)] text-[16px] font-semibold text-white hover:bg-[#3a281c]"
            >
              Check my area
            </button>
          </form>
        ) : (
          <form noValidate onSubmit={submitContact}>
            {goodNews ? (
              <p className="mb-2 flex items-center gap-2 text-[14px] font-semibold text-[#2f6b3a]">
                <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden className="shrink-0">
                  <path d="M2.5 8.6 6.3 12 13.5 4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                {goodNews}
              </p>
            ) : null}
            <h2 ref={headingRef} tabIndex={-1} className="funnel-display text-[25px] font-bold leading-tight outline-none sm:text-[28px]">
              {funnel.quiz.contact.question}
            </h2>
            <Summary funnel={funnel} answers={answers} />
            <div className="mt-4 grid gap-3">
              <Field id="funnel-first" label="First name">
                <input
                  id="funnel-first"
                  autoComplete="given-name"
                  value={firstName}
                  onChange={(e) => {
                    setFirstName(e.target.value)
                    setError("")
                  }}
                  className="h-[52px] w-full rounded-[6px] border border-[rgba(36,24,17,0.25)] px-4 text-[17px]"
                />
              </Field>
              <Field id="funnel-phone" label="Mobile phone">
                <input
                  id="funnel-phone"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel-national"
                  value={phone}
                  onChange={(e) => {
                    setPhone(formatPhone(e.target.value))
                    setError("")
                  }}
                  placeholder="(513) 555-0123"
                  className="h-[52px] w-full rounded-[6px] border border-[rgba(36,24,17,0.25)] px-4 text-[17px] placeholder:text-[rgba(36,24,17,0.3)]"
                />
              </Field>
              <Field id="funnel-email" label="Email" optional={!funnel.quiz.contact.emailRequired} hint={funnel.quiz.contact.emailHint}>
                <input
                  id="funnel-email"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  autoCapitalize="off"
                  spellCheck={false}
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value)
                    setError("")
                  }}
                  className="h-[52px] w-full rounded-[6px] border border-[rgba(36,24,17,0.25)] px-4 text-[17px]"
                />
              </Field>
              {/* Honeypot, hidden from people and screen readers. Labelled and named
                  so no browser or password manager autofills it: it used to read
                  "Company website", which Chrome filled from the visitor's saved
                  profile, and a real test submission was dropped as a bot
                  (Dec 15, 2026). */}
              <div aria-hidden className="absolute -left-[9999px] h-px w-px overflow-hidden">
                <label>
                  Leave this empty
                  <input
                    tabIndex={-1}
                    name="hp_x9"
                    autoComplete="off"
                    data-lpignore="true"
                    data-1p-ignore="true"
                    data-form-type="other"
                    value={trap}
                    onChange={(e) => setTrap(e.target.value)}
                  />
                </label>
              </div>
            </div>
            {funnel.quiz.contact.promise ? (
              <p className="mt-4 text-[15px] font-medium leading-snug">{funnel.quiz.contact.promise}</p>
            ) : null}
            {error ? (
              <p role="alert" className="mt-3 text-[14px] text-[#9b2c1f]">
                {error}
              </p>
            ) : null}
            <button
              type="submit"
              disabled={sending}
              className="funnel-cta mt-4 flex h-[56px] w-full items-center justify-center gap-2 rounded-[6px] bg-[var(--ink)] text-[17px] font-semibold text-white hover:bg-[#3a281c] disabled:opacity-70"
            >
              {sending ? "Sending…" : funnel.quiz.contact.submitLabel}
            </button>
            <p className="mt-3 text-[12px] leading-relaxed text-[var(--ink-2)]">
              {funnel.quiz.contact.consent}{" "}
              <a className="underline" href={`/legal/${funnel.companyId}/privacy`} target="_blank" rel="noopener">
                Privacy
              </a>{" "}
              ·{" "}
              <a className="underline" href={`/legal/${funnel.companyId}/terms`} target="_blank" rel="noopener">
                Terms
              </a>
            </p>
          </form>
        )}
      </div>
    </div>
  )
}

// The answers so far, read back as the homeowner's own measure request (Refloor
// shows a similar "estimate card" before asking for the name).
function Summary({ funnel, answers }: { funnel: FunnelConfig; answers: Answers }) {
  const parts: string[] = []
  for (const s of funnel.quiz.steps) {
    const v = answers[s.field]
    if (!v || (Array.isArray(v) && v.length === 0)) continue
    if (s.kind === "zip") parts.push(`ZIP ${v}`)
    else if (s.id === "own") continue
    else parts.push(Array.isArray(v) ? v.join(", ") : v)
  }
  const badge = funnel.quiz.contact.offerBadge
  const applies = badge && badge.values.includes(String(answers[badge.field] ?? ""))
  return (
    <div className="mt-3 rounded-[8px] bg-[var(--oak-tint)] px-4 py-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <span className="text-[14px] font-semibold">
          Free measure with {funnel.ownerFirstName}
        </span>
        {applies ? <span className="text-[13px] font-semibold text-[var(--ochre)]">{badge!.text}</span> : null}
      </div>
      <p className="mt-1 text-[14px] leading-snug text-[var(--ink-2)]">{parts.join(" · ")}</p>
    </div>
  )
}

function Field({ id, label, optional, hint, children }: { id: string; label: string; optional?: boolean; hint?: string; children: React.ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-[14px] font-semibold">
        {label} {optional ? <span className="font-normal text-[var(--ink-2)]">(optional)</span> : null}
      </label>
      {hint ? <p className="-mt-0.5 mb-1.5 text-[13px] text-[var(--ink-2)]">{hint}</p> : null}
      {children}
    </div>
  )
}

// A carpenter's pencil check, drawn for this page.
function Tick({ on }: { on: boolean }) {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden className="shrink-0">
      <rect x="1.5" y="1.5" width="15" height="15" rx="2" fill="none" stroke="currentColor" strokeOpacity={on ? 0 : 0.35} strokeWidth="1.5" />
      {on ? <path d="M3.5 9.6 7.2 13 14.8 4.4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /> : null}
    </svg>
  )
}
