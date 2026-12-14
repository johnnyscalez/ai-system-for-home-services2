import { NextRequest, NextResponse } from "next/server"
import { locateArea } from "@/lib/area-lookup"
import { zipFromAddress, zipToPoint } from "@/lib/routing"
import { getSession } from "../../onboarding/_lib"

export const runtime = "nodejs"

/**
 * A typed area name ("Blue Ash, OH") as a ServiceAreaPlace with coordinates.
 * Called once when an owner adds an area by hand (the Google dropdown had no
 * suggestion, or is unavailable), so the area still counts toward the zip list
 * leads are checked against. 404 when the name is not found: the screen then
 * keeps the area by name only.
 */
export async function GET(req: NextRequest) {
  const session = await getSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const name = (new URL(req.url).searchParams.get("name") ?? "").trim()
  if (name.length < 2 || name.length > 120) return NextResponse.json({ error: "name is required" }, { status: 400 })

  let office = null
  if (session.companyId) {
    const { data } = await session.db.from("companies").select("office_address").eq("id", session.companyId).maybeSingle()
    office = zipToPoint(zipFromAddress(data?.office_address as string | null))
  }
  const place = await locateArea(name, office)
  if (!place) return NextResponse.json({ error: "That area could not be found on the map." }, { status: 404 })
  return NextResponse.json({ place })
}
