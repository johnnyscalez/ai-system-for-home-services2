import { NextRequest, NextResponse } from "next/server"
import { createServiceRoleClient } from "@/lib/supabase-server"
import { sendWelcomeEmail } from "@/lib/welcome-email"

export async function POST(req: NextRequest) {
  try {
    const { email, password, fullName } = await req.json()

    if (!email || !password || !fullName) {
      return NextResponse.json({ error: "Missing required fields" }, { status: 400 })
    }

    const supabase = createServiceRoleClient()

    const { data, error } = await supabase.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: fullName },
    })

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 })
    }

    // Welcome email with the login details. The account exists either way, so
    // a failed send is logged and never turns the signup into an error.
    try {
      await sendWelcomeEmail({ to: String(email).trim(), fullName: String(fullName), password: String(password) })
    } catch (mailErr) {
      console.error("[signup] welcome email failed:", mailErr)
    }

    return NextResponse.json({ success: true, userId: data.user?.id })
  } catch (err) {
    console.error("Signup error:", err)
    return NextResponse.json({ error: "Signup failed" }, { status: 500 })
  }
}
