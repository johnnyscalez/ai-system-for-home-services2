// Turns an area NAME ("Blue Ash, OH") into a place with coordinates, without
// Google. The onboarding dropdown uses Google Places; when that is unavailable
// (the API is not enabled on the key, billing is off) owners type their areas
// by hand, and a typed area used to carry no location at all. With no locations
// the company has no zip list, the slot engine does not check the service area,
// and a lead 50 miles outside it gets booked (Superior Floor Care simulation,
// 2026-12-01: a Dayton address booked for a Cincinnati contractor).
//
// OpenStreetMap's Nominatim answers the same question for free. Its usage policy
// allows this kind of use (one lookup when an owner adds an area) and forbids
// search-as-you-type, so it is never called per keystroke.
//
// SERVER ONLY.

import type { ServiceAreaPlace } from "@/lib/intake"
import type { GeoPoint } from "@/lib/routing"

const ENDPOINT = "https://nominatim.openstreetmap.org/search"
const USER_AGENT = "FieldBuiltAI service-area lookup (fieldbuiltai.com)"
/** A match farther than this from the company's office is a different place with the same name. */
const MAX_MILES_FROM_OFFICE = 150

type Hit = { lat: string; lon: string; addresstype?: string; type?: string; display_name?: string; boundingbox?: [string, string, string, string] }

function miles(a: GeoPoint, b: GeoPoint): number {
  const toRad = (d: number) => (d * Math.PI) / 180
  const dLat = toRad(b.lat - a.lat)
  const dLng = toRad(b.lng - a.lng)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2
  return 3958.8 * 2 * Math.asin(Math.sqrt(h))
}

function kindOf(hit: Hit): string {
  const t = (hit.addresstype ?? hit.type ?? "").toLowerCase()
  if (t === "county") return "county"
  if (["suburb", "neighbourhood", "neighborhood", "quarter", "residential", "hamlet", "locality"].includes(t)) return "neighborhood"
  if (t === "postcode") return "postal_code"
  return "locality"
}

async function search(q: string): Promise<Hit[]> {
  const url = new URL(ENDPOINT)
  url.searchParams.set("q", q)
  url.searchParams.set("format", "jsonv2")
  url.searchParams.set("limit", "5")
  url.searchParams.set("countrycodes", "us")
  const res = await fetch(url, { headers: { "User-Agent": USER_AGENT, "Accept-Language": "en" }, signal: AbortSignal.timeout(7000) })
  if (!res.ok) return []
  const json = (await res.json()) as unknown
  return Array.isArray(json) ? (json as Hit[]) : []
}

/**
 * The place a typed area name refers to, or null when nothing believable is
 * found. `near` is the company's office: of several places with the same name
 * ("Fairfield" the city and "Fairfield" the county 100 miles away) the one
 * closest to the office wins.
 */
export async function locateArea(name: string, near: GeoPoint | null): Promise<ServiceAreaPlace | null> {
  const raw = name.trim().replace(/\s+/g, " ").replace(/\s+,/g, ",")
  if (raw.length < 2 || raw.length > 120) return null
  const m = raw.match(/^(.*?),\s*([A-Za-z]{2})$/)
  const base = (m ? m[1] : raw).trim()
  const state = m ? m[2].toUpperCase() : null
  const withState = (s: string) => (state ? `${s}, ${state}` : s)

  // The name as typed, then the two commonest misses: a township written
  // without the word ("Anderson"), and a one-word town typed as two ("Marie mont").
  const tries = [withState(base)]
  if (!/township|county|city|village/i.test(base)) tries.push(withState(`${base} Township`))
  if (/\s/.test(base) && !/township|county|park|mount|oak|chester|hill|lake|fort|saint|st\.?\s/i.test(base)) tries.push(withState(base.replace(/\s+/g, "")))

  let best: { hit: Hit; dist: number } | null = null
  for (let i = 0; i < tries.length; i++) {
    if (i > 0) await new Promise((r) => setTimeout(r, 1100)) // one request a second, per the usage policy
    let hits: Hit[] = []
    try { hits = await search(tries[i]) } catch { hits = [] }
    for (const hit of hits) {
      const lat = Number(hit.lat), lng = Number(hit.lon)
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue
      // A county only counts when the owner wrote "county".
      if (kindOf(hit) === "county" && !/county/i.test(base)) continue
      const dist = near ? miles(near, { lat, lng }) : 0
      if (near && dist > MAX_MILES_FROM_OFFICE) continue
      if (!best || dist < best.dist) best = { hit, dist }
    }
    // Close to the office on the first wording: no need to try the others.
    if (best && (!near || best.dist <= 40)) break
  }
  if (!best) return null

  const { hit } = best
  const box = (hit.boundingbox ?? []).map(Number)
  const viewport = box.length === 4 && box.every((n) => Number.isFinite(n))
    ? { south: box[0], north: box[1], west: box[2], east: box[3] }
    : null
  return {
    name: raw,
    state,
    placeId: null,
    lat: Number(hit.lat),
    lng: Number(hit.lon),
    kind: kindOf(hit),
    viewport,
  }
}
