import { NextRequest, NextResponse } from "next/server"
import { createServiceRoleClient } from "@/lib/supabase-server"

// FieldBuilt's OWN funnel intake — the landing page qualify-form posts here.
//
// Leads land directly in our system under the "FieldBuilt AI" sales tenant
// (service_type: fieldbuilt_sales) and get worked by our own AI on the sales
// playbook: instant text, qualification already done by the form, walkthrough
// call booked by conversation. We are our own first customer — the AI that
// texts the prospect IS the product being sold.
//
// Qualified leads → forwarded to the production lead webhook (same code path
// every contractor lead takes: AI opener + follow-up sequences + notifications).
// Unqualified leads → stored for the record, AI paused, no outreach.

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null)
  if (!body || typeof body.phone !== "string" || !body.phone.trim()) {
    return NextResponse.json({ error: "phone is required" }, { status: 400 })
  }

  const db = createServiceRoleClient()
  const { data: salesCo } = await db
    .from("companies")
    .select("id, webhook_secret")
    .eq("service_type", "fieldbuilt_sales")
    .limit(1)
    .maybeSingle()

  if (!salesCo) {
    console.error("lead-intake: no fieldbuilt_sales company configured")
    return NextResponse.json({ error: "Intake not configured" }, { status: 503 })
  }

  const qualified = body.qualified === true
  const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null)

  // ── The FieldBuilt sales agent (separate project) works these leads ──────
  // Since 2026-12-06 the opt-in goes to the sales agent first: it creates the
  // GHL contact, texts within a minute and runs the follow-up, the same agent
  // that gets the walkthrough bookings from GHL's appointment workflow. One
  // agent, one number. Our own CRM keeps a copy with the AI paused, so the
  // in-app assistant never texts the same person a second time.
  const agentUrl = process.env.AGENT_INTAKE_URL
  const agentSecret = process.env.AGENT_INTAKE_SECRET
  if (agentUrl && agentSecret) {
    const details = [
      str(body.company) ? `Company: ${str(body.company)}` : null,
      str(body.business_type) ? `Type: ${str(body.business_type)}` : null,
      str(body.team_size) ? `Team: ${str(body.team_size)}` : null,
      str(body.revenue) ? `Revenue: ${str(body.revenue)}` : null,
    ].filter(Boolean).join(" · ")
    const agentRes = await fetch(agentUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-intake-secret": agentSecret },
      body: JSON.stringify({
        first_name: str(body.first_name),
        last_name: str(body.last_name),
        phone: body.phone,
        email: str(body.email),
        qualified,
        angle: str(body.source_tag) ?? "optin-quiz",
        company: str(body.company),
        business_type: str(body.business_type),
        revenue: str(body.revenue),
        techs: str(body.team_size) ?? str(body.techs),
        tier: str(body.tier),
      }),
    }).catch((err) => {
      console.error("lead-intake: sales agent unreachable", err)
      return null
    })
    const agentOut = agentRes ? await agentRes.json().catch(() => ({})) : {}
    if (!agentRes?.ok) console.error("lead-intake: sales agent refused the lead", agentRes?.status, agentOut)

    if (agentRes?.ok) {
      // The CRM copy, never texted from here.
      await db.from("leads").insert({
        company_id: salesCo.id,
        first_name: str(body.first_name),
        last_name: str(body.last_name),
        phone: body.phone,
        email: str(body.email),
        source: "website",
        channel: "sms",
        status: qualified ? "new" : "unqualified",
        ai_paused: true,
        notes: [`FieldBuilt opt-in (${str(body.source_tag) ?? body.angle ?? "optin-quiz"})`, details, qualified ? "QUALIFIED by form" : "NOT qualified by form", "Worked by the FieldBuilt sales agent"].filter(Boolean).join(" · "),
      }).then(({ error }) => { if (error) console.error("lead-intake: CRM copy failed", error.message) })
      return NextResponse.json({ ok: true, qualified, agent: agentOut })
    }
    // The agent is down: fall through so the lead is still worked in-app.
  }

  const notes = [
    `FieldBuilt funnel lead (${body.angle ?? "unknown angle"})`,
    body.techs ? `Techs: ${body.techs}` : null,
    body.revenue ? `Revenue: ${body.revenue}` : null,
    body.tier ? `Tier: ${body.tier}` : null,
    qualified ? "QUALIFIED by form" : "NOT qualified by form",
  ].filter(Boolean).join(" · ")

  if (!qualified) {
    // Keep the record, but the AI never chases someone the form told "not a fit"
    await db.from("leads").insert({
      company_id: salesCo.id,
      first_name: typeof body.first_name === "string" ? body.first_name : null,
      phone: body.phone,
      email: typeof body.email === "string" ? body.email : null,
      source: "website",
      channel: "sms",
      status: "unqualified",
      ai_paused: true,
      notes,
    })
    return NextResponse.json({ ok: true, qualified: false })
  }

  // Qualified → the exact same pipeline every contractor lead rides:
  // lead created → AI opener SMS within seconds → follow-up sequences → CRM
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000"
  try {
    const res = await fetch(`${appUrl}/api/webhooks/lead`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-webhook-secret": salesCo.webhook_secret,
      },
      body: JSON.stringify({
        first_name: body.first_name,
        phone: body.phone,
        email: body.email,
        source: "website",
        notes,
      }),
    })
    const data = await res.json().catch(() => ({}))
    return NextResponse.json({ ok: res.ok, ...data }, { status: res.ok ? 200 : res.status })
  } catch (err) {
    console.error("lead-intake: internal forward failed:", err)
    return NextResponse.json({ error: "Failed to process lead" }, { status: 502 })
  }
}
