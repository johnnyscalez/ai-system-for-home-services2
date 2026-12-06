"use client"

import { useEffect, useState, useSyncExternalStore } from "react"
import Image from "next/image"
import type { FunnelConfig } from "@/lib/funnels"
import { erode } from "@/app/f/fonts"
import { PlankFloor } from "./PlankFloor"
import { GoogleG, Stars } from "./FunnelPage"
import "./funnel.css"

// Thank-you page (blueprint §5, whiteboard Part 4): the promise ("check your
// phone"), the name of who is texting, the same what-happens-next strip, then
// proof and answers for the minute they spend waiting (a before/after, two of
// the client's reviews, the first FAQ answers), and the client's Meta Lead
// event, which fires here and only here.

declare global {
  interface Window {
    fbq?: (...args: unknown[]) => void
  }
}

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
  const [laid, setLaid] = useState(0.86)

  useEffect(() => {
    // The last boards go down as the page opens: the floor is finished.
    const t = window.setTimeout(() => setLaid(1), 250)
    return () => window.clearTimeout(t)
  }, [f.slug])

  useEffect(() => {
    if (!f.metaPixelId) return
    const fired = `funnel:${f.slug}:lead-fired`
    try {
      if (sessionStorage.getItem(fired)) return
      sessionStorage.setItem(fired, "1")
    } catch {}
    const s = document.createElement("script")
    s.async = true
    s.src = "https://connect.facebook.net/en_US/fbevents.js"
    document.head.appendChild(s)
    /* eslint-disable */
    ;(function (w: any) {
      if (w.fbq) return
      const n: any = (w.fbq = function (...args: unknown[]) {
        n.callMethod ? n.callMethod(...args) : n.queue.push(args)
      })
      n.push = n
      n.loaded = true
      n.version = "2.0"
      n.queue = []
    })(window)
    /* eslint-enable */
    window.fbq?.("init", f.metaPixelId)
    window.fbq?.("track", "Lead")
  }, [f.metaPixelId, f.slug])

  return (
    <div className={`${erode.variable} funnel-root funnel-grain funnel-dark min-h-[100svh] bg-[var(--walnut)] text-white`}>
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
            {name ? "," : ""}
            {name ? <span className="block text-[var(--gold)]">{name}.</span> : "."}
          </h1>
          <p className="mx-auto mt-4 max-w-[460px] text-center text-[18px] leading-snug text-white/85">{f.thanks.body}</p>

          <ol className="mt-10 grid gap-5 rounded-[10px] bg-white/[0.06] p-5 sm:p-6">
            {f.afterOptIn.steps.map((s, i) => (
              <li key={s.title} className="grid grid-cols-[28px_1fr] gap-3">
                <span className="funnel-display text-[22px] font-bold leading-none text-[var(--gold)]">{i + 1}</span>
                <div>
                  <p className="text-[17px] font-semibold">{s.title}</p>
                  <p className="mt-0.5 text-[15px] leading-relaxed text-white/70">{s.body}</p>
                </div>
              </li>
            ))}
          </ol>

          <p className="mt-8 text-center text-[15px] text-white/70">
            {f.thanks.fallback}{" "}
            <a href={f.phoneHref} className="font-semibold text-white underline decoration-white/30 underline-offset-4 hover:text-[var(--gold)]">
              {f.phoneDisplay}
            </a>
            .
          </p>

          {f.beforeAfter?.items[0] ? (
            <figure className="mt-12">
              <p className="text-[13px] font-semibold text-[var(--gold)]">While you wait: one of {f.ownerFirstName}&rsquo;s jobs</p>
              <div
                className="relative mt-3 overflow-hidden rounded-[10px] bg-white/[0.06]"
                style={{ aspectRatio: `${f.beforeAfter.items[0].w} / ${f.beforeAfter.items[0].h}` }}
              >
                <Image src={f.beforeAfter.items[0].src} alt={f.beforeAfter.items[0].alt} fill sizes="(min-width: 640px) 580px, 100vw" className="object-cover" />
              </div>
              <figcaption className="mt-2 text-[14px] text-white/70">{f.beforeAfter.items[0].caption}</figcaption>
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
                  .filter((r) => r.quote.length < 260)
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
