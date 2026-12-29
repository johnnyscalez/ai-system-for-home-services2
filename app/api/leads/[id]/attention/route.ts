import { NextRequest, NextResponse } from "next/server"
import { createServerSupabaseClient, createServiceRoleClient } from "@/lib/supabase-server"

/**
 * Put the "needs attention" tag on a lead, or take it off, by hand.
 *
 * The tag is not a pipeline stage: the lead's status is never touched here.
 *   on  → tagged. No owner text: the owner does not need to hear about their
 *         own click.
 *   off → the tag and its bookkeeping come off.
 * Follow-ups are not touched either way: they run until the measure is booked.
 * Pausing the assistant (or texting the lead yourself) is what stops them.
 */
async function setTag(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = await createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const { data: profile } = await supabase.from("users").select("company_id").eq("id", user.id).single()
  if (!profile?.company_id) return NextResponse.json({ error: "No company" }, { status: 400 })

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>
  if (typeof body.on !== "boolean") return NextResponse.json({ error: "Say on: true or on: false." }, { status: 400 })

  const db = createServiceRoleClient()
  const { data: lead } = await db
    .from("leads").select("id, company_id, metadata").eq("id", id).is("deleted_at", null).maybeSingle()
  if (!lead || lead.company_id !== profile.company_id) {
    return NextResponse.json({ error: "Lead not found" }, { status: 404 })
  }

  const meta = { ...((lead.metadata as Record<string, unknown> | null) ?? {}) }
  if (body.on) {
    const now = new Date().toISOString()
    meta.attention = { since: now, alerted_at: now, reason: "flagged by hand" }
  } else {
    delete meta.attention
  }
  const { data: updated, error } = await db
    .from("leads").update({ needs_attention: body.on, metadata: meta }).eq("id", id).select().single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ lead: updated })
}

export const PATCH = setTag
export const POST = setTag
