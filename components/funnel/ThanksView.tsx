"use client"

import { useEffect, useRef, useState, useSyncExternalStore } from "react"
import Image from "next/image"
import type { FunnelConfig } from "@/lib/funnels"
import { funnelDisplay } from "@/app/f/fonts"
import { PlankFloor } from "./PlankFloor"
import { pixelPageView } from "@/lib/funnels/pixel"
import { GoogleG, Stars } from "./FunnelPage"
import { BookingCalendar } from "./BookingCalendar"
import { trackAt } from "@/components/site/Tracker"
import "./funnel.css"

// Thank-you page (blueprint §5, whiteboard Part 4): the promise ("check your
// phone"), the name of who is texting, the same what-happens-next strip, then
// proof and answers for the minute they spend waiting (a before/after, two of
// the client's reviews, the first FAQ answers). The client's pixel logs a
// PageView here; the Lead fires on submit (EstimatorQuiz + the API route).

const noSubscribe = () => () => {}

export function ThanksView({ funnel: f }: { funnel: FunnelConfig }) {
  // The first name the quiz saved for this tab (null on the server).
  const name = useSyncExternalStore(
    noSubscribe,
    () => {
      try {
        return sessionStorage.getItem(`funnel:${f.slug}:name`)
      } catch {
        return null
      }
    },
    () => null,
  )
  // Signed booking handle from the quiz (only when this funnel has a calendar).
  const bookToken = useSyncExternalStore(
    noSubscribe,
    () => {
      try {
        return sessionStorage.getItem(`funnel:${f.slug}:book`)
      } catch {
        return null
      }
    },
    () => null,
  )
  const [laid, setLaid] = useState(0.86)

  useEffect(() => {
    // The last boards go down as the page opens: the floor is finished.
    const t = window.setTimeout(() => setLaid(1), 250)
    return () => window.clearTimeout(t)
  }, [f.slug])

  // PageView only: the Lead event fires when the lead is accepted, from the
  // quiz (browser) and from our server (Conversions API), with one shared id.
  useEffect(() => {
    pixelPageView(f.metaPixelId)
  }, [f.metaPixelId])

  // Our own record (site_events), once per page load.
  const viewed = useRef(false)
  useEffect(() => {
    if (viewed.current) return
    viewed.current = true
    trackAt(`/f/${f.slug}/thanks`, "page_view")
  }, [f.slug])

  return (
    <div className={`${funnelDisplay.variable} funnel-root funnel-grain funnel-dark relative isolate min-h-[100svh] bg-[var(--walnut)] text-white`}>
      {/* Same background as the landing page hero: the job photo under the walnut gradient, held in place while the page scrolls. */}
      <div aria-hidden className="pointer-events-none fixed inset-0 -z-10">
        <Image src={f.hero.image} alt="" fill priority sizes="100vw" className="object-cover object-[50%_40%] opacity-45" />
        <div
          className="absolute inset-0"
          style={{ background: "linear-gradient(180deg, rgba(31,21,14,0.55) 0%, rgba(31,21,14,0.82) 45%, rgba(31,21,14,0.97) 100%)" }}
        />
      </div>
      <div className="mx-auto flex min-h-[100svh] max-w-[620px] flex-col px-5 pb-10 pt-6">
        <div className="flex justify-center">
          <Image src={f.logo.src} alt={f.logo.alt} width={f.logo.width} height={f.logo.height} className="h-[46px] w-auto" priority />
        </div>

        <div className="py-10">
          <div className="mx-auto max-w-[360px]">
            <PlankFloor progress={laid} tone="dark" label="Done" />
          </div>
          <h1 className="funnel-display mt-8 text-center text-[36px] font-bold leading-[1.08] sm:text-[48px]">
            {f.thanks.title}
          </h1>
          <p className="funnel-display mx-auto mt-5 max-w-[600px] text-balance text-center text-[30px] font-bold leading-[1.15] text-[var(--gold)] sm:text-[42px]">{f.thanks.body}</p>

          {f.booking ? <BookingCalendar funnel={f} token={bookToken} /> : null}

          <p className="mt-8 text-center text-[15px] text-white/70">
            {f.thanks.fallback}{" "}
            <a href={f.phoneHref} className="font-semibold text-white underline decoration-white/30 underline-offset-4 hover:text-[var(--gold)]">
              {f.phoneDisplay}
            </a>
            .
          </p>

          {f.work?.featured[0] ? (
            <figure className="mt-12">
              <p className="text-[13px] font-semibold text-[var(--gold)]">While you wait: one of {f.ownerFirstName}&rsquo;s jobs</p>
              <div
                className="relative mt-3 overflow-hidden rounded-[10px] bg-white/[0.06]"
                style={{ aspectRatio: `${f.work.featured[0].w} / ${f.work.featured[0].h}` }}
              >
                <Image src={f.work.featured[0].src} alt={f.work.featured[0].alt} fill sizes="(min-width: 640px) 580px, 100vw" className="object-cover" />
              </div>
              <figcaption className="mt-2 text-[14px] text-white/70">{f.work.featured[0].caption}</figcaption>
            </figure>
          ) : null}

          {f.reviews ? (
            <div className="mt-10">
              {f.rating ? (
                <p className="flex items-center gap-2 text-[15px] text-white/85">
                  <GoogleG size={18} />
                  <Stars className="text-[#FBBC04]" />
                  <span>
                    <span className="font-semibold text-white">{f.rating.score}</span> on {f.rating.source} · {f.rating.count} reviews
                  </span>
                </p>
              ) : null}
              <div className="mt-4 grid gap-3">
                {f.reviews.items
                  .filter((r) => r.quote && r.quote.length < 260)
                  .slice(0, 2)
                  .map((r) => (
                    <figure key={r.name + r.date} className="rounded-[10px] bg-white/[0.06] p-5">
                      <blockquote className="text-[16px] leading-relaxed text-white/90">{r.quote}</blockquote>
                      <figcaption className="mt-3 text-[14px] text-white/65">
                        <span className="font-semibold text-white">{r.name}</span> · {r.date}
                      </figcaption>
                    </figure>
                  ))}
              </div>
            </div>
          ) : null}

          <div className="mt-10">
            {f.faq.slice(0, 4).map((q) => (
              <details key={q.q} className="funnel-faq border-b border-white/12">
                <summary className="flex items-center justify-between gap-4 py-4 text-[17px] font-semibold">
                  {q.q}
                  <svg className="funnel-faq-mark shrink-0" width="16" height="16" viewBox="0 0 16 16" aria-hidden>
                    <path d="M8 2v12M2 8h12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                  </svg>
                </summary>
                <p className="pb-5 pr-8 text-[15px] leading-relaxed text-white/70">{q.a}</p>
              </details>
            ))}
          </div>

        </div>
      </div>
    </div>
  )
}
