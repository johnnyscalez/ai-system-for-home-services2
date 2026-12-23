import { NextRequest, NextResponse } from "next/server"
import { createServiceRoleClient } from "@/lib/supabase-server"
import { getFunnel } from "@/lib/funnels"
import { sendCapiLead, type MetaMatch } from "@/lib/funnels/capi"
import { signBookingToken } from "@/lib/funnels/booking"

// Submit endpoint for the client estimator funnels at /f/<slug>.
//
// The page never sees the client's webhook secret. This route looks it up on the
// server and hands the lead to /api/webhooks/lead, the one path every form uses,
// so the lead is created, the owner is alerted and the assistant texts within
// seconds exactly as for any other source.
//
// Only the quiz's own fields pass through: a browser can't add arbitrary keys to
// the lead record or switch the company.

const ALLOWED_UTM = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "fbclid"]

function clean(v: unknown, max = 200): string {
  return typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : ""
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const funnel = getFunnel(slug)
  if (!funnel) return NextResponse.json({ error: "Not found" }, { status: 404 })

  let body: Record<string, unknown>
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: "Bad request" }, { status: 400 })
  }

  // Honeypot: a field people never see. A filled one alone is not proof of a
  // bot: browser autofill once filled it for a real person, who saw the
  // thank-you page while the lead was silently dropped (Dec 15, 2026). So it
  // takes the trap AND a submit faster than a person can get through the quiz
  // (or no timing at all, which only a script that skipped the page sends).
  const elapsed = Number(body.elapsed_ms)
  const tooFast = !Number.isFinite(elapsed) || elapsed < 4000
  if (clean(body.company_website)) {
    const phoneTail = clean(body.phone, 30).replace(/\D/g, "").slice(-4)
    if (tooFast) {
      console.warn(`[funnel ${slug}] dropped as a bot: honeypot filled, submitted after ${Number.isFinite(elapsed) ? `${elapsed} ms` : "no timing"} (phone …${phoneTail})`)
      return NextResponse.json({ ok: true })
    }
    console.warn(`[funnel ${slug}] honeypot filled but submitted after ${Math.round(elapsed / 1000)} s: kept as a person (phone …${phoneTail})`)
  }

  const firstName = clean(body.first_name, 60)
  const digits = clean(body.phone, 30).replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "")
  const email = clean(body.email, 120)
  if (!firstName) return NextResponse.json({ error: "Please add your first name." }, { status: 400 })
  if (digits.length !== 10) return NextResponse.json({ error: "Please enter a 10-digit mobile number." }, { status: 400 })
  if (!email && funnel.quiz.contact.emailRequired) {
    return NextResponse.json({ error: "Please add your email for the booking confirmation." }, { status: 400 })
  }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({
      error: funnel.quiz.contact.emailRequired ? "That email doesn't look right. Please check it." : "That email doesn't look right. Leave it empty if you prefer.",
    }, { status: 400 })
  }
  if (body.consent !== true) return NextResponse.json({ error: "Consent is required." }, { status: 400 })

  const answers = (body.answers && typeof body.answers === "object" ? body.answers : {}) as Record<string, unknown>
  const payload: Record<string, unknown> = {
    first_name: firstName,
    phone: `+1${digits}`,
    source: "landing_page",
    form_id: funnel.quiz.formId,
  }
  if (email) payload.email = email.toLowerCase()

  const summary: string[] = []
  for (const step of funnel.quiz.steps) {
    const raw = answers[step.field]
    const value = Array.isArray(raw) ? raw.map((x) => clean(x, 60)).filter(Boolean).join(", ") : clean(raw, 120)
    if (!value) continue
    payload[step.field] = value
    if (step.kind !== "zip") summary.push(value)
  }
  if (summary.length) payload.notes = `Estimator quiz: ${summary.join(" · ")}`

  // Proof of the consent the person gave, stored with the lead.
  payload.sms_consent = `${funnel.quiz.contact.consent} (agreed ${new Date().toISOString()} on /f/${funnel.slug})`

  const utm = (body.utm && typeof body.utm === "object" ? body.utm : {}) as Record<string, unknown>
  for (const k of ALLOWED_UTM) {
    const v = clean(utm[k], 200)
    if (v) payload[k] = v
  }

  const db = createServiceRoleClient()
  const { data: company } = await db
    .from("companies").select("webhook_secret").eq("id", funnel.companyId).maybeSingle()
  if (!company?.webhook_secret) {
    console.error(`[funnel ${slug}] company or webhook secret missing`)
    return NextResponse.json({ error: "Something went wrong on our side." }, { status: 500 })
  }

  // Behind Railway's proxy req.nextUrl.origin is the container's internal
  // address (https://localhost:8080), which the server can't reach, so every
  // submit failed with "fetch failed". Use the public app address instead; it
  // also works when the page is served on a client funnel domain.
  const target = new URL("/api/webhooks/lead", process.env.NEXT_PUBLIC_APP_URL || req.nextUrl.origin)
  // ?dry_run=1 maps the lead without creating it or texting anyone (for testing).
  if (req.nextUrl.searchParams.get("dry_run") === "1") target.searchParams.set("dry_run", "1")

  const res = await fetch(target, {
    method: "POST",
    headers: { "content-type": "application/json", "x-webhook-secret": company.webhook_secret as string },
    body: JSON.stringify(payload),
    cache: "no-store",
  }).catch((e) => {
    console.error(`[funnel ${slug}] lead webhook unreachable`, e)
    return null
  })
  const out = res ? await res.json().catch(() => ({})) : {}
  if (!res || !res.ok) {
    console.error(`[funnel ${slug}] lead webhook failed`, res?.status, out)
    return NextResponse.json({ error: "Something went wrong on our side." }, { status: 502 })
  }
  // The client's Lead through the Conversions API (skipped until the funnel has
  // a pixel id and a token). Same event_id as the browser pixel's Lead.
  // A dry run sends it only with a Test events code, so it shows in Events
  // Manager's Test events tab without creating a lead or counting in ads.
  const isDry = target.searchParams.has("dry_run")
  const meta = (body.meta && typeof body.meta === "object" ? body.meta : {}) as Record<string, unknown>
  const eventId = clean(meta.event_id, 80)
  const testCode = clean(meta.test_event_code, 30)
  const testEventCode = /^TEST\w{1,20}$/.test(testCode) ? testCode : undefined
  if (eventId && (!isDry || testEventCode)) {
    await sendCapiLead(funnel, {
      eventId,
      phoneE164: `+1${digits}`,
      email: email || undefined,
      firstName,
      zip: typeof payload.zip === "string" ? payload.zip : undefined,
      ip: req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || null,
      userAgent: req.headers.get("user-agent"),
      fbp: clean(meta.fbp, 120) || undefined,
      fbc: clean(meta.fbc, 300) || undefined,
      sourceUrl: req.headers.get("referer") || undefined,
      testEventCode,
    })
  }
  if (isDry) return NextResponse.json({ ok: true, dry_run: out })
  // Keep what this browser told us with the lead, so the booking (made later on
  // the calendar, or by the assistant over text) reaches Meta as the same person.
  const newLeadId = typeof out.lead_id === "string" ? out.lead_id : null
  if (newLeadId && funnel.metaPixelId) {
    const match: MetaMatch = {
      fbp: clean(meta.fbp, 120) || undefined,
      fbc: clean(meta.fbc, 300) || undefined,
      ip: req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || undefined,
      ua: clean(req.headers.get("user-agent"), 400) || undefined,
      url: clean(req.headers.get("referer"), 500) || undefined,
    }
    try {
      const { data: row } = await db.from("leads").select("metadata").eq("id", newLeadId).maybeSingle()
      const metadata = { ...((row?.metadata as Record<string, unknown> | null) ?? {}), meta_match: match }
      await db.from("leads").update({ metadata }).eq("id", newLeadId)
    } catch (e) {
      console.error(`[funnel ${slug}] saving match data failed`, e)
    }
  }
  // A signed handle on the new lead, so the thank-you page can offer the
  // self-booking calendar for exactly this person (lib/funnels/booking.ts).
  const leadId = typeof out.lead_id === "string" ? out.lead_id : null
  const booking_token = funnel.booking && leadId ? signBookingToken(leadId, funnel.companyId) : undefined
  return NextResponse.json({ ok: true, booking_token })
}
