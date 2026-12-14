import { NextRequest, NextResponse } from "next/server"
import { getFunnel } from "@/lib/funnels"
import { bookFunnelSlot, readBookingToken } from "@/lib/funnels/booking"

// Books the measure time the homeowner picked on the thank-you page.
export const runtime = "nodejs"

const MESSAGES: Record<string, string> = {
  slot_taken: "That time was just taken. Please pick another one.",
  address: "Please enter the street address of the home, with the house number.",
  zip: "Please enter the 5-digit ZIP code of the home.",
  area: "That ZIP is outside the area we serve. Call us and we'll see what we can do.",
  not_found: "We couldn't find your request. Please call us and we'll book it for you.",
  server: "That didn't go through. Please try again, or call us.",
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const funnel = getFunnel(slug)
  if (!funnel?.booking) return NextResponse.json({ error: "Not found" }, { status: 404 })
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>
  const leadId = readBookingToken(typeof body.t === "string" ? body.t : "", funnel.companyId)
  if (!leadId) return NextResponse.json({ error: "This page timed out. Please call us and we'll book it for you.", code: "expired" }, { status: 401 })
  const start = typeof body.start === "string" ? body.start : ""
  const str = (v: unknown) => (typeof v === "string" ? v : "")
  const home = { street: str(body.street) || str(body.address), city: str(body.city), zip: str(body.zip) }
  if (!start || Number.isNaN(Date.parse(start))) return NextResponse.json({ error: MESSAGES.slot_taken, code: "slot_taken" }, { status: 400 })
  const r = await bookFunnelSlot(funnel.companyId, leadId, start, home).catch((e) => {
    console.error(`[funnel ${slug}] booking failed`, e)
    return { ok: false as const, error: "server" as const }
  })
  if (!r.ok) return NextResponse.json({ error: MESSAGES[r.error] ?? MESSAGES.server, code: r.error }, { status: r.error === "server" ? 500 : 409 })
  return NextResponse.json(r)
}
