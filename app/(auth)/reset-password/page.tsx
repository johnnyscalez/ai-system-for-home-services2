"use client"

// Where the password reset email lands. The link signs the user in (a "code"
// in the URL, or tokens after the #, depending on how Supabase sent it); then
// they pick a new password and go on to the dashboard.

import { useEffect, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { createClient } from "@/lib/supabase"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

export default function ResetPasswordPage() {
  const supabase = createClient()
  const router = useRouter()
  const [ready, setReady] = useState<"checking" | "ok" | "bad">("checking")
  const [password, setPassword] = useState("")
  const [confirm, setConfirm] = useState("")
  const [error, setError] = useState("")
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let done = false
    const finish = (ok: boolean) => { if (!done) { done = true; setReady(ok ? "ok" : "bad") } }
    // The client signs in from the link on its own; this catches that moment.
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (session && (event === "PASSWORD_RECOVERY" || event === "SIGNED_IN" || event === "INITIAL_SESSION")) finish(true)
    })
    ;(async () => {
      const code = new URLSearchParams(window.location.search).get("code")
      if (code) {
        const { error } = await supabase.auth.exchangeCodeForSession(code)
        if (!error) return finish(true)
      }
      // Give the client a moment to read tokens from the link, then decide.
      setTimeout(async () => {
        const { data } = await supabase.auth.getSession()
        finish(!!data.session)
      }, 1200)
    })()
    return () => sub.subscription.unsubscribe()
  }, [supabase])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError("")
    if (password.length < 8) return setError("Use at least 8 characters.")
    if (password !== confirm) return setError("The two passwords do not match.")
    setSaving(true)
    const { error } = await supabase.auth.updateUser({ password })
    setSaving(false)
    if (error) return setError(error.message)
    router.push("/dashboard")
  }

  return (
    <div className="w-full max-w-sm">
      <div className="bg-card border border-border rounded-xl p-8"
        style={{ boxShadow: "0 4px 24px rgba(249,115,22,0.08), 0 1px 3px rgba(28,25,23,0.04)" }}>
        <h1 className="text-xl font-semibold" style={{ fontFamily: "var(--font-jakarta)" }}>Choose a new password</h1>

        {ready === "checking" && <p className="text-sm text-muted-foreground mt-3">Checking your reset link…</p>}

        {ready === "bad" && (
          <div className="mt-3 space-y-3 text-sm text-muted-foreground">
            <p>This reset link has expired or was already used. Links work once, for a limited time, and best in the same browser you asked for it from.</p>
            <Link href="/forgot-password" className="text-primary hover:underline font-medium">Send a new link</Link>
          </div>
        )}

        {ready === "ok" && (
          <form onSubmit={handleSubmit} className="space-y-4 mt-5">
            <div className="space-y-1.5">
              <Label htmlFor="password">New password</Label>
              <Input id="password" type="password" value={password} onChange={(e) => setPassword(e.target.value)}
                required autoComplete="new-password" minLength={8} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="confirm">Type it again</Label>
              <Input id="confirm" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)}
                required autoComplete="new-password" minLength={8} />
            </div>
            {error && <p className="text-sm text-destructive">{error}</p>}
            <Button type="submit" className="w-full" disabled={saving}>
              {saving ? "Saving..." : "Save new password"}
            </Button>
          </form>
        )}
      </div>
    </div>
  )
}
