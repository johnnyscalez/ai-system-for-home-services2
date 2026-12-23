"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { trackAt } from "@/components/site/Tracker"
import { metaCookies, pixelSchedule } from "@/lib/funnels/pixel"
import type { FunnelConfig } from "@/lib/funnels"

// Self-booking calendar on the thank-you page (Dec 14, 2026). Shows the same
// openings the assistant would text (lib/funnels/booking.ts), as real start
// times (10:00 AM, 4:00 PM), in the homeowner's own time zone, and books the
// one they tap at the address they type. A white card like the landing page
// quiz: ink text, the chosen day and time filled ink, ink CTA.
//
// Three numbered steps, all visible at once: 1 day, 2 time, 3 home address.
// A visitor who has not done the quiz yet picks the same way; their pick and
// address are kept in this tab, the quiz takes their name and phone, and the
// thank-you page books that exact time for that one lead on arrival.

type Slot = { start: string; end: string }
type Load =
  | { s: "loading" }
  | { s: "ready"; tz: string; slots: Slot[]; preview?: boolean }
  | { s: "booking" }
  | { s: "booked"; tz: string; at: string }
  | { s: "none" }
type Pending = { start: string; street: string; city: string; zip: string }

const ERRORS: Record<string, string> = {
  slot_taken: "That time was just taken. Please pick another one.",
  address: "Please add the street address with the house number.",
  zip: "Please add the 5-digit ZIP code.",
  area: "That ZIP is outside the area we serve. Call us and we'll see what we can do.",
  expired: "This page timed out. Call or text us and we'll book it for you.",
}

const fmt = (iso: string, tz: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-US", { timeZone: tz, ...o }).format(new Date(iso))
const dayKey = (iso: string, tz: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso))
const timeLabel = (iso: string, tz: string) => fmt(iso, tz, { hour: "numeric", minute: "2-digit" })
const tzLabel = (iso: string, tz: string) =>
  new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "short" }).formatToParts(new Date(iso)).find((p) => p.type === "timeZoneName")?.value ?? ""
const whenLabel = (iso: string, tz: string) => `${fmt(iso, tz, { weekday: "long", month: "long", day: "numeric" })} at ${timeLabel(iso, tz)}`

/** The landing page's quiz: /f/{slug}/thanks → /f/{slug}#quiz, /thanks → /#quiz. */
function quizHref() {
  const base = window.location.pathname.replace(/\/thanks\/?$/, "") || "/"
  return `${base}${window.location.search}#quiz`
}

const input =
  "mt-1.5 h-[52px] w-full rounded-[6px] border border-[rgba(36,24,17,0.25)] bg-white px-4 text-[16px] text-[var(--ink)] placeholder:text-[rgba(36,24,17,0.4)] focus:border-[var(--ink)] focus:outline-none"
const chip = (on: boolean) =>
  `rounded-[8px] border transition-colors ${
    on
      ? "border-[var(--ink)] bg-[var(--ink)] text-white"
      : "border-[rgba(36,24,17,0.2)] bg-white text-[var(--ink)] hover:border-[rgba(36,24,17,0.45)] hover:bg-[var(--oak-tint)]"
  }`

function Step({ n, title, aside, children }: { n: number; title: string; aside?: string; children: React.ReactNode }) {
  return (
    <div className="mt-7">
      <div className="flex items-baseline justify-between gap-3">
        <p className="flex items-center gap-2.5 text-[17px] font-semibold">
          <span className="funnel-display grid h-7 w-7 place-items-center rounded-full bg-[var(--oak-tint)] text-[14px] font-bold text-[var(--ochre)]">{n}</span>
          {title}
        </p>
        {aside ? <span className="text-[13px] text-[var(--ink-2)]">{aside}</span> : null}
      </div>
      <div className="mt-3">{children}</div>
    </div>
  )
}

export function BookingCalendar({ funnel: f, token }: { funnel: FunnelConfig; token: string | null }) {
  const b = f.booking!
  const pendingKey = `funnel:${f.slug}:pending`
  const [load, setLoad] = useState<Load>({ s: "loading" })
  const [day, setDay] = useState<string | null>(null)
  const [pick, setPick] = useState<Slot | null>(null)
  const [street, setStreet] = useState("")
  const [city, setCity] = useState("")
  const [zip, setZip] = useState("")
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const streetRef = useRef<HTMLInputElement>(null)

  // Our own record of the calendar steps (site_events).
  const log = (event: string, step_key: string, value?: string) => trackAt(`/f/${f.slug}/thanks`, event, { step_key, value })

  async function fetchSlots(): Promise<Load> {
    const j = await fetch(`/api/funnel/${f.slug}/slots?t=${encodeURIComponent(token ?? "")}`)
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)
    if (!j?.ok) return { s: "none" }
    if (j.booked) return { s: "booked", tz: j.timezone, at: j.booked }
    if (!j.slots?.length) return { s: "none" }
    return { s: "ready", tz: j.timezone, slots: j.slots, preview: !!j.preview }
  }

  async function postBooking(start: string, home: { street: string; city: string; zip: string }) {
    const r = await fetch(`/api/funnel/${f.slug}/book`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ t: token, start, ...home, meta: metaCookies() }),
    })
    const j = await r.json().catch(() => null)
    if (j?.ok) log("quiz_submit", "cal_booked", j.scheduledAt as string)
    // The client's pixel: Schedule, paired with the server's by this id. Only a
    // new booking carries one (a repeat tap or a page reload does not).
    if (j?.ok && typeof j.event_id === "string") pixelSchedule(f.metaPixelId, j.event_id, { content_name: f.quiz.formId })
    else log("quiz_error", "cal_book", (j?.code as string) || "server")
    return j?.ok ? { ok: true as const, at: j.scheduledAt as string } : { ok: false as const, code: (j?.code as string) || "server" }
  }

  useEffect(() => {
    let off = false
    ;(async () => {
      // Came back from the quiz with a time already picked: book it now.
      let pending: Pending | null = null
      try {
        pending = JSON.parse(sessionStorage.getItem(pendingKey) ?? "null")
      } catch {}
      if (pending) {
        setStreet(pending.street)
        setCity(pending.city)
        setZip(pending.zip)
      }
      if (token && pending) {
        setLoad({ s: "booking" })
        const res = await postBooking(pending.start, pending)
        if (off) return
        sessionStorage.removeItem(pendingKey)
        const next = await fetchSlots()
        if (off) return
        if (res.ok && next.s === "booked") return setLoad(next)
        if (!res.ok) setErr(ERRORS[res.code] ?? "That didn't go through. Please pick your time again.")
        if (next.s === "ready") {
          const again = next.slots.find((s) => s.start === pending!.start)
          setDay(dayKey(pending.start, next.tz))
          if (again) setPick(again)
        }
        return setLoad(next)
      }
      const next = await fetchSlots()
      if (!off) setLoad(next)
    })()
    return () => {
      off = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [f.slug, token])

  const days = useMemo(() => {
    if (load.s !== "ready") return []
    const m = new Map<string, Slot[]>()
    for (const s of load.slots) {
      const k = dayKey(s.start, load.tz)
      m.set(k, [...(m.get(k) ?? []), s])
    }
    return [...m.entries()].slice(0, 10).map(([k, slots]) => ({
      k,
      slots,
      wd: fmt(slots[0].start, load.tz, { weekday: "short" }),
      md: fmt(slots[0].start, load.tz, { month: "short", day: "numeric" }),
    }))
  }, [load])

  const activeDay = day && days.some((d) => d.k === day) ? day : days[0]?.k ?? null
  const daySlots = days.find((d) => d.k === activeDay)?.slots ?? []
  const zipOk = /^\d{5}$/.test(zip.trim())
  const ready = !!pick && street.trim().length >= 5 && /\d/.test(street) && zipOk

  async function submit() {
    if (!pick || load.s !== "ready" || !ready) return
    const home = { street: street.trim(), city: city.trim(), zip: zip.trim() }
    if (load.preview) {
      // No lead yet: keep the pick, take them through the quiz, book on return.
      sessionStorage.setItem(pendingKey, JSON.stringify({ start: pick.start, ...home }))
      window.location.href = quizHref()
      return
    }
    setBusy(true)
    setErr(null)
    try {
      const res = await postBooking(pick.start, home)
      if (res.ok) return setLoad({ s: "booked", tz: load.tz, at: res.at })
      setErr(ERRORS[res.code] ?? "That didn't go through. Please try again, or call us.")
      if (res.code === "slot_taken") {
        setPick(null)
        const next = await fetchSlots()
        if (next.s === "ready" || next.s === "booked") setLoad(next)
      }
    } finally {
      setBusy(false)
    }
  }

  if (load.s === "none") return null

  const card = "mt-10 rounded-[10px] bg-white p-5 text-[var(--ink)] shadow-[0_2px_6px_rgba(15,9,5,0.35)] sm:p-7"

  if (load.s === "booked") {
    return (
      <section className={`${card} text-center`}>
        <svg className="mx-auto" width="44" height="44" viewBox="0 0 40 40" aria-hidden>
          <circle cx="20" cy="20" r="19" fill="none" stroke="var(--ochre)" strokeWidth="2" />
          <path d="M12 20.5l5.5 5.5L28.5 14" fill="none" stroke="var(--ochre)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <h2 className="funnel-display mt-4 text-[28px] font-bold leading-tight">{b.doneTitle}</h2>
        <p className="mx-auto mt-2 max-w-[440px] text-[16px] leading-relaxed text-[var(--ink-2)]">{b.doneBody.replace("{when}", whenLabel(load.at, load.tz))}</p>
        {street ? (
          <p className="mt-3 text-[15px] font-semibold">
            {street}
            {city ? `, ${city}` : ""} {zip}
          </p>
        ) : null}
      </section>
    )
  }

  return (
    <section className={card} aria-labelledby="book-title">
      <h2 id="book-title" className="funnel-display text-[26px] font-bold leading-tight sm:text-[30px]">
        {b.title}
      </h2>
      <p className="mt-2 text-[15px] leading-relaxed text-[var(--ink-2)]">{b.body}</p>

      {load.s === "loading" || load.s === "booking" ? (
        <div className="mt-7" aria-busy>
          {load.s === "booking" ? <p className="mb-3 text-[15px] font-semibold">Booking your time…</p> : null}
          <div className="grid grid-cols-4 gap-2 sm:grid-cols-5">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="h-[68px] animate-pulse rounded-[8px] bg-[var(--oak-tint)]" />
            ))}
          </div>
        </div>
      ) : (
        <>
          <Step n={1} title="Pick a day">
            <div className="grid grid-cols-4 gap-2 sm:grid-cols-5" role="radiogroup" aria-label="Day">
              {days.map((d) => {
                const on = d.k === activeDay
                return (
                  <button
                    key={d.k}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => {
                      setDay(d.k)
                      log("quiz_step", "cal_day_picked", d.k)
                      setPick(null)
                      setErr(null)
                    }}
                    className={`flex h-[68px] flex-col items-center justify-center ${chip(on)}`}
                  >
                    <span className={`text-[12px] font-semibold uppercase tracking-wide ${on ? "text-white/75" : "text-[var(--ink-2)]"}`}>{d.wd}</span>
                    <span className="funnel-display text-[17px] font-bold">{d.md}</span>
                  </button>
                )
              })}
            </div>
          </Step>

          <Step n={2} title="Pick a time" aside={daySlots[0] ? `${tzLabel(daySlots[0].start, load.tz)} · about 1 hour` : undefined}>
            <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Time">
              {daySlots.map((s) => {
                const on = pick?.start === s.start
                return (
                  <button
                    key={s.start}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => {
                      setPick(s)
                      log("quiz_step", "cal_time_picked", s.start)
                      setErr(null)
                      if (!street) window.setTimeout(() => streetRef.current?.focus(), 50)
                    }}
                    className={`h-[54px] text-[16px] font-semibold ${chip(on)}`}
                  >
                    {timeLabel(s.start, load.tz)}
                  </button>
                )
              })}
            </div>
          </Step>

          <Step n={3} title="Where is the home?">
            <label className="block text-[14px] font-semibold" htmlFor="book-street">
              {b.addressLabel}
            </label>
            <input
              id="book-street"
              ref={streetRef}
              type="text"
              autoComplete="address-line1"
              value={street}
              onChange={(e) => setStreet(e.target.value)}
              placeholder="1234 Oak St"
              className={input}
            />
            <div className="mt-3 grid grid-cols-[1fr_120px] gap-3">
              <div>
                <label className="block text-[14px] font-semibold" htmlFor="book-city">
                  City
                </label>
                <input id="book-city" type="text" autoComplete="address-level2" value={city} onChange={(e) => setCity(e.target.value)} placeholder="Cincinnati" className={input} />
              </div>
              <div>
                <label className="block text-[14px] font-semibold" htmlFor="book-zip">
                  ZIP
                </label>
                <input
                  id="book-zip"
                  type="text"
                  inputMode="numeric"
                  autoComplete="postal-code"
                  maxLength={5}
                  value={zip}
                  onChange={(e) => setZip(e.target.value.replace(/\D/g, "").slice(0, 5))}
                  placeholder="45202"
                  className={input}
                />
              </div>
            </div>
          </Step>

          <button
            type="button"
            onClick={submit}
            disabled={busy || !ready}
            className="funnel-cta mt-7 flex min-h-[60px] w-full flex-col items-center justify-center rounded-[6px] bg-[var(--ink)] px-4 py-2 text-white hover:bg-[#3a281c] disabled:bg-[rgba(36,24,17,0.12)] disabled:text-[var(--ink-2)]"
          >
            <span className="text-[17px] font-semibold">{busy ? "Booking…" : load.preview ? b.previewButton : b.button}</span>
            <span className="text-[14px] opacity-80">{pick ? whenLabel(pick.start, load.tz) : "Pick a time and add the address"}</span>
          </button>
          {load.preview ? <p className="mt-2 text-center text-[13px] text-[var(--ink-2)]">{b.previewNote}</p> : null}

          {err ? (
            <p className="mt-3 text-[14px] font-medium text-[#9b2c1f]" role="alert">
              {err}
            </p>
          ) : null}
        </>
      )}
    </section>
  )
}
