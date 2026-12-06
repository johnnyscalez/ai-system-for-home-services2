"use client"

import { useEffect, useState, useSyncExternalStore } from "react"
import Image from "next/image"
import type { FunnelConfig } from "@/lib/funnels"
import { erode } from "@/app/f/fonts"
import { PlankFloor } from "./PlankFloor"
import "./funnel.css"

// Thank-you page (blueprint §5): the promise ("check your phone"), the name of
// who is texting, the same what-happens-next strip, and the client's Meta Lead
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

        <div className="my-auto py-10">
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
            {f.next.steps.map((s, i) => (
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
        </div>
      </div>
    </div>
  )
}
