"use client"

// The "needs attention" tag on the lead page: a person has to step in. It is a
// tag, not a pipeline stage, so it sits next to the stage control and has its
// own on/off (app/api/leads/[id]/attention).

import { useState } from "react"
import { AlertTriangle, Loader2, X } from "lucide-react"
import { ATTENTION_TAG, needsAttention } from "@/lib/lead-status"
import { cn } from "@/lib/utils"

export function AttentionTag({
  lead,
  onLeadChange,
}: {
  lead: { id: string; status?: string | null; needs_attention?: boolean | null }
  onLeadChange: (patch: Record<string, unknown>) => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const on = needsAttention(lead)

  async function set(next: boolean) {
    setBusy(true)
    setError(null)
    try {
      const res = await fetch(`/api/leads/${lead.id}/attention`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ on: next }),
      })
      const data = (await res.json().catch(() => null)) as { lead?: Record<string, unknown>; error?: string } | null
      if (!res.ok || !data?.lead) setError(data?.error ?? "The tag was not saved.")
      else onLeadChange(data.lead)
    } catch {
      setError("Could not reach the server. The tag was not saved.")
    } finally {
      setBusy(false)
    }
  }

  if (!on) {
    return (
      <button
        type="button"
        onClick={() => set(true)}
        disabled={busy}
        title={error ?? "Tag this lead for a person to handle"}
        className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full border border-dashed border-border text-xs text-muted-foreground hover:text-red-600 hover:border-red-300 transition-colors disabled:opacity-60"
      >
        {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : <AlertTriangle className="w-3 h-3" />}
        Tag needs attention
      </button>
    )
  }
  return (
    <span
      title={error ?? undefined}
      className={cn("inline-flex items-center gap-1.5 h-7 pl-2.5 pr-1 rounded-full border text-xs font-semibold", ATTENTION_TAG.badge)}
    >
      <AlertTriangle className="w-3 h-3" />
      {ATTENTION_TAG.label}
      <button
        type="button"
        onClick={() => set(false)}
        disabled={busy}
        aria-label="Remove the needs attention tag"
        className="ml-0.5 w-5 h-5 inline-flex items-center justify-center rounded-full hover:bg-red-100 transition-colors disabled:opacity-60"
      >
        {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : <X className="w-3 h-3" />}
      </button>
    </span>
  )
}
