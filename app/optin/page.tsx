"use client"

// ─── OPT-IN PAGE — /optin ────────────────────────────────────────────────────
// Destination for ad and content traffic. Structure and copy set by Jonathan
// (2026-11-11, trimmed 2026-12-06): call-out line → headline → the qualifier
// itself → who it is not for → final CTA → footer. The qualifier sits in
// the hero rather than behind a button, so the first screen is the form.
//
// Offer terms are the source of truth for every number on this page:
//   10 shown in-home measures in the first 30 days, or every measure that
//   month is free. Founding Five: $497 setup, then $125 per shown measure,
//   locked 12 months, one shop per metro. Standard after that: $997 and $175.
//   Ad spend is the shop's own, $1,800 a month minimum. Month to month.
//
// Copy rules enforced here: no testimonials, review stars, client counts,
// revenue figures, logos or case studies (we have no flooring results yet),
// nothing about HVAC, no "20+", no "Example" labels, no mock calendar, and
// never "risk free", "no risk" or "free trial". Jonathan put "pay nothing"
// back in the headline and subheadline on 2026-11-10, so that one phrase is
// his wording, not a slip. It reads against the guarantee box, which keeps the
// setup fee when we miss.
//
// Submission contract is unchanged: POST /api/lead-intake, then the SMS agent
// texts them. Meta Pixel Lead fires only on a qualified submission, so Meta
// trains delivery on shops that fit.
// ─────────────────────────────────────────────────────────────────────────────

import { useEffect, useRef, useState, useSyncExternalStore } from "react"
import Link from "next/link"
import { motion, AnimatePresence } from "framer-motion"
import { ArrowLeft, ArrowRight, Check, X } from "lucide-react"
import { BookingWidget, type BookingPrefill } from "@/components/site/BookingWidget"
import { Parquet, T } from "@/components/site/live"
import { Accent, Eyebrow, H2, Logo, Reveal } from "@/components/site/ui"
import { track } from "@/components/site/Tracker"

declare global {
  interface Window { fbq?: (...args: unknown[]) => void }
}

// ── the two questions ───────────────────────────────────────────────────────
// Set by Jonathan 2026-12-06. A solo operator or a shop under $250K a year is
// out: the answer ends the quiz on the spot, and the browser remembers it, so
// reloading the page or coming back later shows the same screen instead of a
// fresh quiz to answer differently.
type Choice = { value: string; label: string; hint?: string; disqualifies?: boolean }

const TEAM_SIZE: Choice[] = [
  { value: "just-me",      label: "Just me", disqualifies: true },
  { value: "subcontract",  label: "I sub-contract" },
  { value: "2-3",          label: "2 to 3" },
  { value: "3-5",          label: "3 to 5" },
  { value: "5-10",         label: "5 to 10" },
  { value: "10+",          label: "10+" },
]

const REVENUE: Choice[] = [
  { value: "under-250k",   label: "Under $250K", disqualifies: true },
  { value: "250k-500k",    label: "$250K to $500K" },
  { value: "500k-1m",      label: "$500K to $1M" },
  { value: "1m-3m",        label: "$1M to $3M" },
  { value: "3m+",          label: "$3M+" },
]

const COMPANY_TYPE: Choice[] = [
  { value: "showroom",     label: "Flooring showroom" },
  { value: "shop-at-home", label: "Shop at home company" },
  { value: "contractor",   label: "Contractor" },
]

type Answers = {
  teamSize: string
  revenue: string
  companyType: string
}

const EMPTY: Answers = { teamSize: "", revenue: "", companyType: "" }

// The opt-in revenue answers, in the buckets the booking calendar's GHL
// revenue field uses (lib/book-widget.ts REVENUE_OPTIONS).
const REVENUE_FOR_BOOKING: Record<string, string> = {
  "250k-500k": "$201K-$500K",
  "500k-1m": "$500K-$1M",
  "1m-3m": "$1M+",
  "3m+": "$1M+",
}

const QUESTIONS: { key: keyof Answers; title: string; note?: string; choices: Choice[] }[] = [
  { key: "companyType", title: "What best describes your company?", choices: COMPANY_TYPE },
  { key: "teamSize", title: "What's your team size?", choices: TEAM_SIZE },
  { key: "revenue",  title: "What's your annual revenue?",
    note: "So we can tailor the demo to your level.", choices: REVENUE },
]

const STEP_COUNT = QUESTIONS.length
const CONTACT_STEP = STEP_COUNT

function disqualifies(key: keyof Answers, value: string): boolean {
  return QUESTIONS.find((q) => q.key === key)?.choices.find((c) => c.value === value)?.disqualifies === true
}

function isQualified(a: Answers): boolean {
  return a.teamSize !== "" && a.revenue !== "" && a.companyType !== "" &&
    !disqualifies("teamSize", a.teamSize) && !disqualifies("revenue", a.revenue)
}

// A disqualified answer is remembered in this browser (localStorage and a
// one-year cookie), so the quiz doesn't come back on reload.
const DQ_KEY = "fb_optin_dq"
const noSubscribe = () => () => {}
function readDq(): boolean {
  try {
    if (window.localStorage.getItem(DQ_KEY)) return true
  } catch {}
  return document.cookie.split("; ").some((c) => c.startsWith(`${DQ_KEY}=`))
}
function rememberDq(reason: string) {
  try { window.localStorage.setItem(DQ_KEY, reason) } catch {}
  document.cookie = `${DQ_KEY}=${encodeURIComponent(reason)}; max-age=31536000; path=/; samesite=lax`
}

export default function OptinPage() {
  const [step, setStep] = useState(0)
  const [a, setA] = useState<Answers>(EMPTY)
  const [fullName, setFullName] = useState("")
  const [business, setBusiness] = useState("")
  const [phone, setPhone] = useState("")
  const [email, setEmail] = useState("")
  const [picked, setResult] = useState<"none" | "qualified" | "noqual">("none")
  const dqEarlier = useSyncExternalStore(noSubscribe, readDq, () => false)
  const result = dqEarlier ? "noqual" : picked
  const [sending, setSending] = useState(false)

  // Funnel milestones the answer taps don't cover, each sent once per page load:
  // reaching the contact form, and a visitor disqualified on an earlier visit
  // landing on the "not a fit" screen again.
  const sentContactView = useRef(false)
  useEffect(() => {
    if (step !== CONTACT_STEP || result !== "none" || sentContactView.current) return
    sentContactView.current = true
    track("quiz_step", { step: CONTACT_STEP, step_key: "contact_view" })
  }, [step, result])
  const sentReturningDq = useRef(false)
  useEffect(() => {
    if (!dqEarlier || picked !== "none" || sentReturningDq.current) return
    sentReturningDq.current = true
    let reason = ""
    try { reason = window.localStorage.getItem(DQ_KEY) ?? "" } catch {}
    track("quiz_disqualified", { step_key: "returning", value: reason || "returning" })
  }, [dqEarlier, picked])

  // Picking an option advances on its own. The small delay lets the selected
  // state register before the step slides away, so the tap feels answered.
  function pick(key: keyof Answers, value: string) {
    setA((prev) => ({ ...prev, [key]: value }))
    track("quiz_step", { step, step_key: key, value })
    if (disqualifies(key, value)) {
      rememberDq(`${key}:${value}`)
      track("quiz_disqualified", { step_key: key, value })
      window.setTimeout(() => setResult("noqual"), 180)
      return
    }
    window.setTimeout(() => setStep((s) => Math.min(s + 1, CONTACT_STEP)), 180)
  }

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!e.currentTarget.reportValidity() || sending) return
    setSending(true)

    const qualified = isQualified(a)
    const name = fullName.trim()

    fetch("/api/lead-intake", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        first_name: name.split(/\s+/)[0] ?? name,
        last_name: name.split(/\s+/).slice(1).join(" ") || undefined,
        phone,
        email,
        qualified,
        source_tag: "optin-quiz",
        company: business.trim(),
        business_type: a.companyType,
        team_size: a.teamSize,
        revenue: a.revenue,
        vertical: "flooring",
        angle: [
          "optin-quiz",
          name,
          business.trim(),
          `team size: ${a.teamSize}`,
          `revenue: ${a.revenue}`,
          `company type: ${a.companyType}`,
        ].join(" | "),
      }),
    }).catch(() => {})

    track("quiz_submit", {
      value: qualified ? "qualified" : "unqualified",
      meta: { team_size: a.teamSize, revenue: a.revenue, company_type: a.companyType },
    })

    if (qualified && typeof window !== "undefined" && typeof window.fbq === "function") {
      window.fbq("track", "Lead", { content_name: "optin-quiz" })
      window.fbq("trackCustom", "QualifiedLead", { team_size: a.teamSize, revenue: a.revenue, company_type: a.companyType, source: "optin-quiz" })
    }

    setResult(qualified ? "qualified" : "noqual")
  }

  return (
    <main className="overflow-x-clip font-sans" style={{ background: T.cream, color: T.ink }}>

      <header className="border-b" style={{ background: T.white, borderColor: T.line }}>
        <div className="mx-auto flex max-w-[1100px] items-center justify-between px-5 py-4 sm:px-8">
          <Logo />
          <span className="hidden font-mono text-[11.5px] uppercase tracking-[0.14em] sm:inline" style={{ color: T.muted }}>
            Flooring contractors
          </span>
        </div>
      </header>

      {/* ── 1-3. CALL-OUT BAR, HEADLINE, SUBHEADLINE ── */}
      <section className="relative overflow-hidden px-5 pb-12 pt-6 sm:px-8 sm:pb-16 sm:pt-14">
        <Parquet opacity={0.05} className="[mask-image:radial-gradient(ellipse_70%_60%_at_50%_0%,#000_10%,transparent_72%)]" />

        <div className="relative mx-auto max-w-[760px]">
          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }}
                      className="flex justify-center">
            <p className="text-center font-heading text-[13.5px] font-extrabold uppercase tracking-[0.08em] sm:text-[15px]"
               style={{ color: T.ink }}>
              For Flooring Firms &amp; Showrooms Owner
            </p>
          </motion.div>

          <motion.h1 initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, delay: 0.08 }}
                     className="mt-6 text-center font-heading text-[clamp(30px,5.6vw,56px)] sm:mt-7 font-extrabold leading-[1.04] tracking-[-0.03em]"
                     style={{ color: T.ink, textWrap: "balance" }}>
            Get +10 Qualified Flooring Measures Booked In The Next 30 Days.{" "}
            <span style={{ color: T.orangeD }}>Or You Pay Nothing</span>
          </motion.h1>

          <motion.p initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, delay: 0.16 }}
                    className="mx-auto mt-5 max-w-[560px] text-center text-[clamp(15.5px,1.9vw,18px)] leading-relaxed sm:mt-6"
                    style={{ color: T.body, textWrap: "balance" }}>
            Pay Per Appointment Model. If you don&rsquo;t get 10. you pay nothing.
          </motion.p>

          {/* ── 4. the qualifier, straight under the promise ── */}
          <motion.div id="quiz" data-track-view="quiz"
                      initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, delay: 0.26 }}
                      className="mx-auto mt-7 max-w-[640px] scroll-mt-6 sm:mt-9">
            {result === "none" ? (
              <QuizCard
                step={step} a={a}
                fullName={fullName} business={business} phone={phone} email={email}
                sending={sending}
                onPick={pick}
                onBack={() => {
                  track("quiz_step", { step, step_key: "back" })
                  setStep((s) => Math.max(s - 1, 0))
                }}
                setFullName={setFullName} setBusiness={setBusiness}
                setPhone={setPhone} setEmail={setEmail}
                onSubmit={submit}
              />
            ) : (
              <ResultCard result={result} prefill={{
                revenue: REVENUE_FOR_BOOKING[a.revenue] ?? "$201K-$500K",
                company: business.trim(),
                firstName: fullName.trim().split(/\s+/)[0] ?? fullName.trim(),
                lastName: fullName.trim().split(/\s+/).slice(1).join(" "),
                phone,
                email: email.trim(),
              }} />
            )}

            <p className="mx-auto mt-6 max-w-[460px] text-center text-[13px] leading-relaxed" style={{ color: T.muted }}>
              Your details go to us and nobody else. We never sell or share them.{" "}
              <Link href="/privacy" className="underline underline-offset-2" style={{ color: T.muted }}>Privacy</Link>
            </p>
          </motion.div>
        </div>
      </section>

      <NotForYou />
      <FinalCta />

      <footer className="border-t px-5 py-8 sm:px-8" style={{ background: T.white, borderColor: T.line }}>
        <div className="mx-auto max-w-[1100px]">
          <div className="flex flex-wrap items-center justify-between gap-4 text-[13.5px]" style={{ color: T.muted }}>
            <Logo size="sm" />
            <span>© {new Date().getFullYear()} FieldBuilt AI</span>
            <div className="flex gap-6">
              <Link href="/privacy" className="hover:text-[#1C1917]">Privacy policy</Link>
              <Link href="/terms" className="hover:text-[#1C1917]">Terms</Link>
            </div>
          </div>
          <p className="mt-5 text-[12.5px] leading-relaxed" style={{ color: T.muted }}>
            This site is not part of or endorsed by Meta.
          </p>
        </div>
      </footer>
    </main>
  )
}

// ── the quiz card ───────────────────────────────────────────────────────────
function QuizCard(p: {
  step: number
  a: Answers
  fullName: string; business: string; phone: string; email: string
  sending: boolean
  onPick: (k: keyof Answers, v: string) => void
  onBack: () => void
  setFullName: (v: string) => void
  setBusiness: (v: string) => void
  setPhone: (v: string) => void
  setEmail: (v: string) => void
  onSubmit: (e: React.FormEvent<HTMLFormElement>) => void
}) {
  const onContact = p.step === CONTACT_STEP
  const shown = Math.min(p.step + 1, STEP_COUNT)
  const pct = Math.round((onContact ? 1 : shown / STEP_COUNT) * 100)
  const q = QUESTIONS[p.step]

  const field = "w-full rounded-xl border px-4 py-3.5 text-[16px] outline-none transition focus:border-orange-500 focus:ring-[3px] focus:ring-orange-500/20"

  return (
    <div className="rounded-[26px] border bg-white p-5 sm:p-9"
         style={{ borderColor: T.line, boxShadow: "0 30px 70px -40px rgba(28,25,23,0.35)" }}>

      <p className="mb-6 border-b pb-6 text-center font-heading text-[17px] font-extrabold leading-snug tracking-[-0.015em] sm:text-[20px]"
         style={{ color: T.ink, borderColor: T.line, textWrap: "balance" }}>
        Fill the quiz &amp; get a personalized system demo sent to you{" "}
        <span style={{ color: T.orangeD }}>NOW</span>.
      </p>

      <div className="flex items-center gap-4">
        <div className="h-[6px] flex-1 overflow-hidden rounded-full" style={{ background: T.sand }}>
          <motion.div className="h-full rounded-full" style={{ background: T.orange }}
                      initial={false} animate={{ width: `${pct}%` }} transition={{ duration: 0.45, ease: "easeOut" }} />
        </div>
        <span className="shrink-0 font-mono text-[11.5px] font-semibold uppercase tracking-[0.12em]" style={{ color: T.muted }}>
          {onContact ? "Last step" : `Question ${shown} of ${STEP_COUNT}`}
        </span>
      </div>

      <div className="relative mt-7 min-h-[300px]">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={p.step}
                      initial={{ opacity: 0, x: 22 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -22 }}
                      transition={{ duration: 0.28, ease: "easeOut" }}>

            {!onContact && q && (
              <Question title={q.title} note={q.note}>
                <Options choices={q.choices} selected={p.a[q.key]} onPick={(v) => p.onPick(q.key, v)} />
              </Question>
            )}

            {onContact && (
              <Question title="Where should we send your personalized demo?"
                        note="We text you within a minute with whether your metro is open.">
                <form onSubmit={p.onSubmit} className="grid gap-3">
                  <input value={p.fullName} onChange={(e) => p.setFullName(e.target.value)}
                         placeholder="Full name" required autoComplete="name"
                         className={field} style={{ borderColor: T.line, color: T.ink }} />
                  <input value={p.business} onChange={(e) => p.setBusiness(e.target.value)}
                         placeholder="Company name for the demo" required autoComplete="organization"
                         className={field} style={{ borderColor: T.line, color: T.ink }} />
                  <input value={p.phone} onChange={(e) => p.setPhone(e.target.value)} type="tel"
                         placeholder="Mobile phone" required autoComplete="tel"
                         className={field} style={{ borderColor: T.line, color: T.ink }} />
                  <input value={p.email} onChange={(e) => p.setEmail(e.target.value)} type="email"
                         placeholder="Email" required autoComplete="email"
                         className={field} style={{ borderColor: T.line, color: T.ink }} />

                  <label className="mt-1 flex cursor-pointer items-start gap-3 rounded-xl border p-3.5"
                         style={{ borderColor: T.line, background: T.cream }}>
                    <input type="checkbox" required
                           className="mt-0.5 h-5 w-5 shrink-0 cursor-pointer accent-orange-500" />
                    <span className="text-[12.5px] leading-relaxed" style={{ color: T.body }}>
                      I agree to receive calls and texts from Fieldbuilt about my request, including
                      automated reminders. Message and data rates may apply. Reply STOP to opt out.
                    </span>
                  </label>

                  <button type="submit" disabled={p.sending}
                          className="group mt-2 inline-flex w-full items-center justify-center gap-2 whitespace-nowrap rounded-full px-5 py-4 font-heading text-[15px] font-bold text-white transition disabled:opacity-50 sm:px-7 sm:text-[16px]"
                          style={{ background: T.orange, boxShadow: "0 14px 32px -12px rgba(249,115,22,0.6)" }}>
                    {p.sending ? "Sending…" : "Send me the personalized demo"}
                    {!p.sending && <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />}
                  </button>
                </form>
              </Question>
            )}
          </motion.div>
        </AnimatePresence>
      </div>

      {p.step > 0 && (
        <button onClick={p.onBack} type="button"
                className="mt-2 inline-flex items-center gap-1.5 font-heading text-[13.5px] font-semibold transition hover:opacity-70"
                style={{ color: T.muted }}>
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />Back
        </button>
      )}
    </div>
  )
}

function Question({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <div>
      <h3 className="font-heading text-[clamp(20px,2.7vw,27px)] font-extrabold leading-[1.15] tracking-[-0.02em]"
          style={{ color: T.ink, textWrap: "balance" }}>
        {title}
      </h3>
      {note && <p className="mt-2.5 text-[14.5px] leading-relaxed" style={{ color: T.muted }}>{note}</p>}
      <div className="mt-6">{children}</div>
    </div>
  )
}

// Lettered rows rather than radio buttons: bigger tap targets, and the letter
// gives the eye a rhythm to run down.
function Options({ choices, selected, onPick }: { choices: Choice[]; selected: string; onPick: (v: string) => void }) {
  return (
    <div className="grid gap-2.5">
      {choices.map((c, i) => {
        const on = selected === c.value
        return (
          <button key={c.value} type="button" onClick={() => onPick(c.value)}
                  className="group flex w-full items-center gap-4 rounded-2xl border px-4 py-3.5 text-left transition-all hover:-translate-y-[1px]"
                  style={{
                    borderColor: on ? T.orange : T.line,
                    background: on ? T.soft : T.white,
                    boxShadow: on ? "0 12px 26px -16px rgba(249,115,22,0.7)" : "none",
                  }}>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg font-mono text-[12.5px] font-bold transition"
                  style={{ background: on ? T.orange : T.sand, color: on ? "#FFFFFF" : T.muted }}>
              {on ? <Check className="h-4 w-4" aria-hidden="true" /> : String.fromCharCode(65 + i)}
            </span>
            <span className="min-w-0">
              <span className="block font-heading text-[16px] font-bold leading-snug"
                    style={{ color: on ? T.orangeD : T.ink }}>{c.label}</span>
              {c.hint && <span className="mt-0.5 block text-[13.5px] leading-snug" style={{ color: T.muted }}>{c.hint}</span>}
            </span>
          </button>
        )
      })}
    </div>
  )
}

// ── after submit ────────────────────────────────────────────────────────────
function ResultCard({ result, prefill }: { result: "qualified" | "noqual"; prefill: BookingPrefill }) {
  if (result === "noqual") {
    return (
      <motion.div initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }}
                  className="rounded-[26px] border bg-white p-6 sm:p-10"
                  style={{ borderColor: T.line, boxShadow: "0 30px 70px -40px rgba(28,25,23,0.35)" }}>
        <h3 className="font-heading text-[clamp(22px,3vw,30px)] font-extrabold leading-[1.1] tracking-[-0.02em]"
            style={{ color: T.ink }}>
          Thanks.
        </h3>
        <p className="mt-4 text-[16.5px] leading-relaxed" style={{ color: T.body }}>
          Right now this is built for flooring firms with their own team doing $250K or more a year,
          so it isn&rsquo;t the right fit for you yet.
        </p>
      </motion.div>
    )
  }

  return (
    <motion.div initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }}
                data-track-view="calendar"
                className="rounded-[26px] border bg-white p-4 sm:p-8"
                style={{ borderColor: T.orange, boxShadow: "0 30px 80px -40px rgba(249,115,22,0.45)" }}>
      <p data-sent-line className="text-center font-heading text-[clamp(22px,3vw,31px)] font-extrabold leading-[1.1] tracking-[-0.02em]"
         style={{ color: T.ink, textWrap: "balance" }}>
        WE SENT YOU A TEXT (check it out)
      </p>
      <h3 className="mt-7 text-center font-heading text-[clamp(22px,3vw,31px)] sm:mt-8 font-extrabold leading-[1.1] tracking-[-0.02em]"
          style={{ color: T.ink, textWrap: "balance" }}>
        Pick a Time To See How To Get <Accent>10+ Measures Booked</Accent> In The Next 30 Days
      </h3>
      <div className="mt-6 overflow-hidden rounded-[20px]">
        <BookingWidget prefill={prefill} />
      </div>
    </motion.div>
  )
}

// ── 10. NOT FOR YOU ─────────────────────────────────────────────────────────
const NOT_FOR = [
  "You're an installer or subcontractor looking for work",
  "You don't sell direct to homeowners",
  "You can't fund $1,800 a month in ads",
  "You don't have a crew free to run 10+ measures this month",
]

function NotForYou() {
  return (
    <section className="px-5 py-14 sm:px-8 sm:py-18">
      <div className="mx-auto max-w-[760px]">
        <Reveal className="mb-8 text-center">
          <Eyebrow>Be honest with yourself</Eyebrow>
          <H2 className="mt-3 !text-[clamp(25px,3.4vw,38px)]">This is <Accent>not</Accent> for you if</H2>
        </Reveal>
        <Reveal className="grid gap-2.5">
          {NOT_FOR.map((t) => (
            <div key={t} className="flex items-start gap-3 rounded-2xl border bg-white px-4 py-3.5"
                 style={{ borderColor: T.line }}>
              <X className="mt-0.5 h-5 w-5 shrink-0" style={{ color: T.orangeD }} aria-hidden="true" />
              <span className="text-[15.5px] font-semibold leading-snug" style={{ color: T.ink }}>{t}</span>
            </div>
          ))}
        </Reveal>
      </div>
    </section>
  )
}

// ── 14. FINAL CTA ───────────────────────────────────────────────────────────
const NEXT = [
  "Answer 2 questions.",
  "Pick a time.",
  "See your system with your company name on it.",
]

function FinalCta() {
  return (
    <section className="relative overflow-hidden px-5 py-16 sm:px-8 sm:py-20">
      <Parquet opacity={0.05} className="[mask-image:radial-gradient(ellipse_60%_70%_at_50%_50%,#000_10%,transparent_72%)]" />
      <div className="relative mx-auto max-w-[680px] text-center">
        <Reveal>
          <H2 className="!text-[clamp(26px,3.8vw,42px)]">Check if your metro is <Accent>still open.</Accent></H2>

          <ol className="mx-auto mt-8 grid max-w-[520px] gap-2.5 text-left">
            {NEXT.map((t, i) => (
              <li key={t} className="flex items-center gap-3 rounded-2xl border bg-white px-4 py-3.5"
                  style={{ borderColor: T.line }}>
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg font-mono text-[13px] font-bold"
                      style={{ background: T.soft, color: T.orangeD }}>{i + 1}</span>
                <span className="text-[15.5px] font-semibold leading-snug" style={{ color: T.ink }}>{t}</span>
              </li>
            ))}
          </ol>

          <a href="#quiz" data-track="optin-final"
             className="group mt-9 inline-flex w-full items-center justify-center gap-2.5 rounded-full px-8 py-4 font-heading text-[16px] font-bold text-white transition-all hover:-translate-y-0.5 sm:w-auto"
             style={{ background: T.orange, boxShadow: "0 12px 30px -10px rgba(249,115,22,0.6)" }}>
            See if your metro is open
            <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
          </a>
        </Reveal>
      </div>
    </section>
  )
}
