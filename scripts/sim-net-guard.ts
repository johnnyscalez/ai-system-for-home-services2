// Loaded before anything else by scripts/sim-flooring.ts. Only Supabase, Anthropic
// and map lookups may leave this process; every other outbound call (GoHighLevel,
// Twilio, Gmail, Google Calendar, Resend, Meta, ElevenLabs) is refused and logged,
// so a simulated booking can never text Brian, a lead, or touch his GHL account.
import http from "node:http"
import https from "node:https"
import { AsyncLocalStorage } from "node:async_hooks"

export type TurnLog = { blocked: Array<{ method: string; url: string; body?: string }>; texts: string[]; logs: string[]; tools: Array<{ name: string; input: unknown; forced?: string }> }
export const als = new AsyncLocalStorage<{ log: TurnLog }>()

const supabaseHost = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).host
const ALLOW = [supabaseHost, "api.anthropic.com", "nominatim.openstreetmap.org", "maps.googleapis.com", "places.googleapis.com", "api.zippopotam.us"]

const record = (b: { method: string; url: string; body?: string }) => { als.getStore()?.log.blocked.push(b) }
const allowed = (host: string) => ALLOW.some((a) => host === a || host.endsWith("." + a))

const realFetch = globalThis.fetch
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url
  const host = new URL(url).host
  if (!allowed(host)) {
    const body = typeof init?.body === "string" ? init.body.slice(0, 400) : undefined
    record({ method: init?.method ?? "GET", url, body })
    throw new Error(`[net-guard] blocked ${init?.method ?? "GET"} ${host}`)
  }
  return realFetch(input as RequestInfo, init)
}) as typeof fetch

for (const mod of [http, https] as const) {
  const realReq = mod.request
  const guard = ((...args: unknown[]) => {
    const a = args[0] as string | URL | { host?: string; hostname?: string; path?: string; method?: string }
    const host = typeof a === "string" ? new URL(a).host : a instanceof URL ? a.host : (a.hostname ?? a.host ?? "")
    if (!allowed(String(host).split(":")[0])) {
      record({ method: (a as { method?: string }).method ?? "GET", url: `${host}${(a as { path?: string }).path ?? ""}` })
      throw new Error(`[net-guard] blocked request to ${host}`)
    }
    return (realReq as (...x: unknown[]) => http.ClientRequest)(...args)
  }) as typeof http.request
  ;(mod as { request: typeof http.request }).request = guard
}

// Texts that would have gone out (sendSMS dry run) and notable engine log lines.
const realLog = console.log, realErr = console.error, realWarn = console.warn
const capture = (real: typeof console.log) => (...args: unknown[]) => {
  const line = args.map((a) => (typeof a === "string" ? a : a instanceof Error ? a.message : JSON.stringify(a))).join(" ")
  const st = als.getStore()
  if (!st) return real(...args)
  if (line.startsWith("[sms dry run]")) st.log.texts.push(line.slice(0, 500))
  else st.log.logs.push(line.slice(0, 300))
}
console.log = capture(realLog); console.error = capture(realErr); console.warn = capture(realWarn)
