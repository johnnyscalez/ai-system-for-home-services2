// The client's own Meta pixel on their funnel (browser side).
//
// One pixel per page: the client's, never FieldBuilt's (components/site/
// MetaPixel.tsx stays off every funnel host). Events, in funnel order:
//   PageView          landing page and thank-you page
//   QuizStarted       (custom) first quiz answer
//   QuizCompleted     (custom) reached the name/phone screen
//   Lead              the lead was accepted by our server. Sent with an
//                     eventID; the server sends the same Lead through the
//                     Conversions API with the same id, and Meta keeps one.
//   Schedule          a measure was booked on the thank-you calendar. Same
//                     pairing: the server sends it too (lib/funnels/capi.ts),
//                     and alone when the assistant books over text.
// Nothing loads or fires while the funnel's metaPixelId is null.

declare global {
  interface Window {
    fbq?: (...args: unknown[]) => void
    _fbq?: unknown
  }
}

const inited = new Set<string>()

export function loadPixel(pixelId: string | null): boolean {
  if (!pixelId || typeof window === "undefined") return false
  if (!window.fbq) {
    /* eslint-disable */
    const n: any = (window.fbq = function (...args: unknown[]) {
      n.callMethod ? n.callMethod(...args) : n.queue.push(args)
    })
    if (!window._fbq) window._fbq = n
    n.push = n
    n.loaded = true
    n.version = "2.0"
    n.queue = []
    /* eslint-enable */
    const s = document.createElement("script")
    s.async = true
    s.src = "https://connect.facebook.net/en_US/fbevents.js"
    document.head.appendChild(s)
  }
  if (!inited.has(pixelId)) {
    window.fbq("init", pixelId)
    inited.add(pixelId)
  }
  return true
}

export function pixelPageView(pixelId: string | null) {
  if (loadPixel(pixelId)) window.fbq?.("track", "PageView")
}

export function pixelCustom(pixelId: string | null, name: string, params: Record<string, unknown> = {}) {
  if (loadPixel(pixelId)) window.fbq?.("trackCustom", name, params)
}

export function pixelLead(pixelId: string | null, eventId: string, params: Record<string, unknown> = {}) {
  if (loadPixel(pixelId)) window.fbq?.("track", "Lead", params, { eventID: eventId })
}

/** A measure was booked on the page's calendar. Same eventID as the server's. */
export function pixelSchedule(pixelId: string | null, eventId: string, params: Record<string, unknown> = {}) {
  if (loadPixel(pixelId)) window.fbq?.("track", "Schedule", params, { eventID: eventId })
}

/** Meta's browser cookies, passed to the server so the Conversions API event
    matches the same person. */
export function metaCookies(): { fbp?: string; fbc?: string } {
  if (typeof document === "undefined") return {}
  const get = (k: string) => document.cookie.split("; ").find((c) => c.startsWith(`${k}=`))?.slice(k.length + 1)
  const out: { fbp?: string; fbc?: string } = {}
  const fbp = get("_fbp")
  if (fbp) out.fbp = fbp
  const fbc = get("_fbc")
  const fbclid = new URLSearchParams(window.location.search).get("fbclid")
  if (fbc) out.fbc = fbc
  else if (fbclid) out.fbc = `fb.1.${Date.now()}.${fbclid}`
  return out
}

export function newEventId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`
}
