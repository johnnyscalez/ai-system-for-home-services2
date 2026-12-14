import { NextRequest, NextResponse } from "next/server"
import { getFunnel } from "@/lib/funnels"
import { getFunnelSlots, getPreviewSlots, readBookingToken } from "@/lib/funnels/booking"

// Open measure times for the lead who just finished this funnel's quiz.
// Same source and rules as the assistant's offers (see lib/funnels/booking.ts).
export const runtime = "nodejs"

export async function GET(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const funnel = getFunnel(slug)
  if (!funnel?.booking) return NextResponse.json({ error: "Not found" }, { status: 404 })
  const leadId = readBookingToken(req.nextUrl.searchParams.get("t") ?? "", funnel.companyId)
  // No quiz yet (or an old page): show the real open times read-only; the
  // page sends them through the quiz to book (a booking needs a lead).
  const out = await (leadId ? getFunnelSlots(funnel.companyId, leadId) : getPreviewSlots(funnel.companyId, funnel.booking.previewZip)).catch((e) => {
    console.error(`[funnel ${slug}] slots failed`, e)
    return null
  })
  if (!out || !out.ok) return NextResponse.json({ error: "unavailable" }, { status: 503 })
  return NextResponse.json(out, { headers: { "Cache-Control": "no-store" } })
}
