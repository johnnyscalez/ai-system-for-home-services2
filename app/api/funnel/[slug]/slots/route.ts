import { NextRequest, NextResponse } from "next/server"
import { getFunnel } from "@/lib/funnels"
import { getFunnelSlots, readBookingToken } from "@/lib/funnels/booking"

// Open measure times for the lead who just finished this funnel's quiz.
// Same source and rules as the assistant's offers (see lib/funnels/booking.ts).
export const runtime = "nodejs"

export async function GET(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const funnel = getFunnel(slug)
  if (!funnel?.booking) return NextResponse.json({ error: "Not found" }, { status: 404 })
  const leadId = readBookingToken(req.nextUrl.searchParams.get("t") ?? "", funnel.companyId)
  if (!leadId) return NextResponse.json({ error: "expired" }, { status: 401 })
  const out = await getFunnelSlots(funnel.companyId, leadId).catch((e) => {
    console.error(`[funnel ${slug}] slots failed`, e)
    return null
  })
  if (!out || !out.ok) return NextResponse.json({ error: "unavailable" }, { status: 503 })
  return NextResponse.json(out, { headers: { "Cache-Control": "no-store" } })
}
