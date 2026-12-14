"use client"

import { useEffect, useMemo, useState } from "react"
import type { FunnelConfig } from "@/lib/funnels"

// Self-booking calendar on the thank-you page (Dec 14, 2026). Shows the same
// openings the assistant would text (lib/funnels/booking.ts), in the
// homeowner's own time zone, and books the one they tap. Styled for the dark
// walnut thank-you page: white/[0.06] panels, gold for the chosen item,
// white CTA that turns gold, Poppins display headings.

type Slot = { start: string; end: string }
type Load =
  | { s: "loading" }
  | { s: "ready"; tz: string; slots: Slot[]; preview?: boolean }
  | { s: "booked"; tz: string; at: string; end?: string }
  | { s: "none" }

const ERRORS: Record<string, string> = {
  slot_taken: "That time was just taken. Pick another one.",
  address: "Add the street address with the house number.",
  expired: "This page timed out. The text from us has your times.",
}

function dayKey(iso: string, tz: string) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso))
}
function dayLabel(iso: string, tz: string) {
  const d = new Date(iso)
  return {
    wd: new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short" }).format(d),
    md: new Intl.DateTimeFormat("en-US", { timeZone: tz, month: "short", day: "numeric" }).format(d),
  }
}
function hour(iso: string, tz: string) {
  // "3 PM" / "10:30 AM"
  const p = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }).format(new Date(iso))
  return p.replace(":00", "")
}
function windowLabel(s: Slot, tz: string) {
  const a = hour(s.start, tz)
  if (!s.end || s.end === s.start) return a
  const b = hour(s.end, tz)
  // "3–6 PM" when both halves share AM/PM
  const am = a.slice(-2), bm = b.slice(-2)
  return am === bm ? `${a.slice(0, -3)}–${b}` : `${a}–${b}`
}
function whenLabel(iso: string, tz: string, end?: string) {
  const day = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "long", month: "long", day: "numeric" }).format(new Date(iso))
  if (end && end !== iso) {
    const a = hour(iso, tz), b = hour(end, tz)
    const from = a.slice(-2) === b.slice(-2) ? a.slice(0, -3) : a
    return `${day}, between ${from} and ${b}`
  }
  return `${day} at ${hour(iso, tz)}`
}

/** The landing page's quiz: /f/{slug}/thanks → /f/{slug}#quiz, /thanks → /#quiz. */
function quizHref() {
  const base = window.location.pathname.replace(/\/thanks\/?$/, "") || "/"
  return `${base}${window.location.search}#quiz`
}

export function BookingCalendar({ funnel: f, token }: { funnel: FunnelConfig; token: string | null }) {
  const b = f.booking!
  const [load, setLoad] = useState<Load>({ s: "loading" })
  const [day, setDay] = useState<string | null>(null)
  const [pick, setPick] = useState<Slot | null>(null)
  const [street, setStreet] = useState("")
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => {
    let off = false
    fetch(`/api/funnel/${f.slug}/slots?t=${encodeURIComponent(token ?? "")}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (off) return
        if (!j?.ok) return setLoad({ s: "none" })
        if (j.booked) return setLoad({ s: "booked", tz: j.timezone, at: j.booked })
        if (!j.slots?.length) return setLoad({ s: "none" })
        setLoad({ s: "ready", tz: j.timezone, slots: j.slots, preview: !!j.preview })
      })
      .catch(() => !off && setLoad({ s: "none" }))
    return () => {
      off = true
    }
  }, [f.slug, token])

  const days = useMemo(() => {
    if (load.s !== "ready") return []
    const m = new Map<string, Slot[]>()
    for (const s of load.slots) {
      const k = dayKey(s.start, load.tz)
      m.set(k, [...(m.get(k) ?? []), s])
    }
    return [...m.entries()].slice(0, 10).map(([k, slots]) => ({ k, slots, ...dayLabel(slots[0].start, load.tz) }))
  }, [load])

  const activeDay = day ?? days[0]?.k ?? null
  const daySlots = days.find((d) => d.k === activeDay)?.slots ?? []

  async function book() {
    if (!pick || load.s !== "ready") return
    setBusy(true)
    setErr(null)
    try {
      const r = await fetch(`/api/funnel/${f.slug}/book`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ t: token, start: pick.start, address: street }),
      })
      const j = await r.json().catch(() => null)
      if (j?.ok) {
        const same = Math.abs(Date.parse(j.scheduledAt) - Date.parse(pick.start)) < 60_000
        setLoad({ s: "booked", tz: load.tz, at: j.scheduledAt, end: same ? pick.end : undefined })
        return
      }
      const code = j?.error as string | undefined
      setErr((code && ERRORS[code]) || "Something went wrong. The text from us has your times.")
      if (code === "slot_taken") {
        setPick(null)
        // Refresh the openings so the taken one disappears.
        const fresh = await fetch(`/api/funnel/${f.slug}/slots?t=${encodeURIComponent(token ?? "")}`).then((x) => x.json()).catch(() => null)
        if (fresh?.ok && fresh.slots?.length) setLoad({ s: "ready", tz: fresh.timezone, slots: fresh.slots })
      }
    } finally {
      setBusy(false)
    }
  }

  // No openings or no token: the page simply stays as it was (text flow).
  if (load.s === "none") return null

  if (load.s === "booked") {
    return (
      <section className="mt-10 rounded-[10px] border border-[var(--gold)]/40 bg-white/[0.06] p-6 text-center">
        <svg className="mx-auto" width="40" height="40" viewBox="0 0 40 40" aria-hidden>
          <circle cx="20" cy="20" r="19" fill="none" stroke="var(--gold)" strokeWidth="2" />
          <path d="M12 20.5l5.5 5.5L28.5 14" fill="none" stroke="var(--gold)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <h2 className="funnel-display mt-4 text-[28px] font-bold leading-tight">{b.doneTitle}</h2>
        <p className="mx-auto mt-2 max-w-[420px] text-[16px] leading-relaxed text-white/80">
          {b.doneBody.replace("{when}", whenLabel(load.at, load.tz, load.end))}
        </p>
      </section>
    )
  }

  return (
    <section className="mt-10 rounded-[10px] bg-white/[0.06] p-5 sm:p-6" aria-labelledby="book-title">
      <h2 id="book-title" className="funnel-display text-[26px] font-bold leading-tight sm:text-[30px]">
        {b.title}
      </h2>
      <p className="mt-2 text-[15px] leading-relaxed text-white/70">{b.body}</p>

      {load.s === "loading" ? (
        <div className="mt-6 grid grid-cols-4 gap-2" aria-busy>
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-[64px] animate-pulse rounded-[8px] bg-white/[0.07]" />
          ))}
        </div>
      ) : (
        <>
          <div className="-mx-5 mt-6 flex gap-2 overflow-x-auto px-5 pb-1 sm:-mx-6 sm:px-6" role="tablist" aria-label="Day">
            {days.map((d) => {
              const on = d.k === activeDay
              return (
                <button
                  key={d.k}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  onClick={() => {
                    setDay(d.k)
                    setPick(null)
                    setErr(null)
                  }}
                  className={`flex h-[64px] min-w-[74px] shrink-0 flex-col items-center justify-center rounded-[8px] border transition-colors ${
                    on ? "border-[var(--gold)] bg-[var(--gold)] text-[var(--ink)]" : "border-white/15 text-white hover:border-white/40"
                  }`}
                >
                  <span className={`text-[12px] font-semibold uppercase tracking-wide ${on ? "text-[var(--ink)]/70" : "text-white/60"}`}>{d.wd}</span>
                  <span className="funnel-display text-[17px] font-bold">{d.md}</span>
                </button>
              )
            })}
          </div>

          <p className="mt-5 text-[13px] font-semibold text-[var(--gold)]">Arrival window</p>
          <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
            {daySlots.map((s) => {
              const on = pick?.start === s.start
              return (
                <button
                  key={s.start}
                  type="button"
                  onClick={() => {
                    setPick(s)
                    setErr(null)
                  }}
                  aria-pressed={on}
                  className={`h-[52px] rounded-[8px] border text-[16px] font-semibold transition-colors ${
                    on ? "border-[var(--gold)] bg-[var(--gold)]/15 text-[var(--gold)]" : "border-white/15 text-white hover:border-white/40"
                  }`}
                >
                  {windowLabel(s, load.tz)}
                </button>
              )
            })}
          </div>

          {pick && load.preview ? (
            <a
              href={quizHref()}
              className="funnel-cta mt-6 flex h-[56px] w-full items-center justify-center rounded-[6px] bg-white text-[17px] font-semibold text-[var(--ink)] hover:bg-[var(--gold)]"
            >
              {`${b.previewButton} · ${dayLabel(pick.start, load.tz).wd} ${windowLabel(pick, load.tz)}`}
            </a>
          ) : pick ? (
            <div className="mt-6">
              <label htmlFor="book-street" className="text-[14px] font-semibold text-white/85">
                {b.addressLabel}
              </label>
              <input
                id="book-street"
                type="text"
                autoComplete="street-address"
                value={street}
                onChange={(e) => setStreet(e.target.value)}
                placeholder="1234 Oak St"
                className="mt-2 h-[52px] w-full rounded-[6px] border border-white/20 bg-white/[0.04] px-4 text-[16px] text-white placeholder:text-white/35 focus:border-[var(--gold)] focus:outline-none"
              />
              <button
                type="button"
                onClick={book}
                disabled={busy || street.trim().length < 5}
                className="funnel-cta mt-4 h-[56px] w-full rounded-[6px] bg-white text-[17px] font-semibold text-[var(--ink)] hover:bg-[var(--gold)] disabled:bg-white/15 disabled:text-white/45"
              >
                {busy ? "Booking…" : `${b.button} · ${dayLabel(pick.start, load.tz).wd} ${windowLabel(pick, load.tz)}`}
              </button>
            </div>
          ) : null}

          {err ? (
            <p className="mt-3 text-[14px] text-[#f2a58e]" role="alert">
              {err}
            </p>
          ) : null}
        </>
      )}
    </section>
  )
}
