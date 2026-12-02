import { Resend } from "resend"

/**
 * Welcome email sent when a new account is opened. Carries the login email and
 * password the account was created with, plus a button to the login page.
 *
 * Email clients ignore stylesheets and web fonts unevenly, so everything is
 * table layout with inline styles, and the brand fonts fall back to system ones.
 */

export type WelcomeEmailInput = {
  to: string
  fullName: string
  password: string
}

const APP_URL = (process.env.NEXT_PUBLIC_APP_URL || "https://fieldbuiltai.com").replace(/\/$/, "")

// Everything shown in the email comes from a public signup form, so it is
// escaped and length-capped before it goes anywhere near the HTML.
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
}

function firstName(fullName: string): string {
  const first = fullName.trim().split(/\s+/)[0] ?? ""
  // Letters, apostrophes and hyphens only: a name, never a link or a sentence.
  const clean = first.replace(/[^\p{L}'’-]/gu, "").slice(0, 30)
  return clean ? clean.charAt(0).toUpperCase() + clean.slice(1) : ""
}

const DISPLAY = "'Plus Jakarta Sans','Helvetica Neue',Helvetica,Arial,sans-serif"
const BODY = "Inter,'Helvetica Neue',Helvetica,Arial,sans-serif"
const MONO = "'JetBrains Mono','SF Mono',Menlo,Consolas,'Courier New',monospace"

export function buildWelcomeEmailHtml({ to, fullName, password }: WelcomeEmailInput): string {
  const name = firstName(fullName)
  const loginUrl = `${APP_URL}/login`
  const logoUrl = `${APP_URL}/brand/fieldbuilt-logo-on-light.png`
  const headline = name ? `Welcome to FieldBuilt, ${escapeHtml(name)}.` : "Welcome to FieldBuilt."

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1.0">
<meta name="color-scheme" content="light only">
<meta name="supported-color-schemes" content="light only">
<title>Your FieldBuilt account is open</title>
<style>
@media only screen and (max-width:520px){
  .fb-pad{padding-left:22px !important;padding-right:22px !important;}
  .fb-outer{padding:28px 12px 40px !important;}
  .fb-h1{font-size:24px !important;line-height:30px !important;}
}
</style>
</head>
<body style="margin:0;padding:0;background:#FAFAF8;-webkit-text-size-adjust:100%;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:#FAFAF8;font-size:1px;line-height:1px;">Your FieldBuilt account is open. Your login details are inside.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#FAFAF8;">
<tr><td class="fb-outer" align="center" style="padding:40px 16px 48px;">

<table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:560px;">

<!-- Logo -->
<tr><td style="padding:0 4px 24px;">
<a href="${APP_URL}" style="text-decoration:none;"><img src="${logoUrl}" width="168" height="24" alt="FieldBuilt AI" style="display:block;border:0;outline:none;width:168px;height:24px;"></a>
</td></tr>

<!-- Card -->
<tr><td style="background:#FFFFFF;border:1px solid #E7E5E4;border-radius:16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">

<tr><td style="height:5px;line-height:5px;font-size:0;background:#F97316;border-radius:15px 15px 0 0;">&nbsp;</td></tr>

<tr><td class="fb-pad" style="padding:36px 36px 0;">
<p style="margin:0 0 14px;font-family:${MONO};font-size:11px;line-height:16px;font-weight:600;letter-spacing:0.12em;text-transform:uppercase;color:#EA580C;">Account opened</p>
<h1 class="fb-h1" style="margin:0 0 14px;font-family:${DISPLAY};font-size:28px;line-height:34px;font-weight:800;letter-spacing:-0.02em;color:#1A1614;">${headline}</h1>
<p style="margin:0;font-family:${BODY};font-size:16px;line-height:25px;color:#57534E;">Your account is open and ready for you. Here are your login details. Keep this email somewhere you can find it.</p>
</td></tr>

<!-- Credentials -->
<tr><td class="fb-pad" style="padding:28px 36px 0;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#FAFAF8;border:1px solid #E7E5E4;border-radius:12px;">
<tr><td style="padding:18px 22px 16px;border-bottom:1px solid #E7E5E4;">
<p style="margin:0 0 6px;font-family:${MONO};font-size:10px;line-height:14px;font-weight:600;letter-spacing:0.12em;text-transform:uppercase;color:#A8A29E;">Login email</p>
<p style="margin:0;font-family:${MONO};font-size:15px;line-height:22px;font-weight:500;color:#1A1614;word-break:break-all;">${escapeHtml(to)}</p>
</td></tr>
<tr><td style="padding:16px 22px 18px;">
<p style="margin:0 0 6px;font-family:${MONO};font-size:10px;line-height:14px;font-weight:600;letter-spacing:0.12em;text-transform:uppercase;color:#A8A29E;">Password</p>
<p style="margin:0;font-family:${MONO};font-size:15px;line-height:22px;font-weight:500;color:#1A1614;word-break:break-all;">${escapeHtml(password)}</p>
</td></tr>
</table>
</td></tr>

<!-- Button -->
<tr><td class="fb-pad" style="padding:28px 36px 0;">
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">
<tr><td align="center" bgcolor="#F97316" style="background:#F97316;border-radius:12px;">
<a href="${loginUrl}" target="_blank" style="display:block;padding:16px 24px;font-family:${DISPLAY};font-size:16px;line-height:20px;font-weight:700;color:#FFFFFF;text-decoration:none;border-radius:12px;">Log in to your account &rarr;</a>
</td></tr>
</table>
</td></tr>

<tr><td class="fb-pad" style="padding:22px 36px 34px;">
<p style="margin:0 0 10px;font-family:${BODY};font-size:13px;line-height:20px;color:#78716C;">The password is case sensitive, so type it exactly as shown, or copy and paste it. To pick your own, use &ldquo;Forgot your password?&rdquo; on the login page.</p>
<p style="margin:0;font-family:${BODY};font-size:13px;line-height:20px;color:#78716C;">Button not working? Open this link: <a href="${loginUrl}" style="color:#EA580C;text-decoration:underline;">${escapeHtml(loginUrl.replace(/^https?:\/\//, ""))}</a></p>
</td></tr>

</table>
</td></tr>

<!-- Footer -->
<tr><td style="padding:24px 4px 0;">
<p style="margin:0 0 6px;font-family:${BODY};font-size:12px;line-height:18px;color:#A8A29E;">You are getting this email because a FieldBuilt account was opened with this address. If that was not you, you can ignore it.</p>
<p style="margin:0;font-family:${BODY};font-size:12px;line-height:18px;color:#A8A29E;">FieldBuilt AI is a trade name of Yehonatan Cohen (Osek Murshe 213419740), 13 HaBen HaRishon St, Rishon LeZion 7524065, Israel.</p>
</td></tr>

</table>

</td></tr>
</table>
</body>
</html>`
}

function buildWelcomeEmailText({ to, fullName, password }: WelcomeEmailInput): string {
  const name = firstName(fullName)
  return [
    name ? `Welcome to FieldBuilt, ${name}.` : "Welcome to FieldBuilt.",
    "",
    "Your account is open and ready for you. Here are your login details.",
    "",
    `Login email: ${to}`,
    `Password: ${password}`,
    "",
    `Log in: ${APP_URL}/login`,
    "",
    "The password is case sensitive, so type it exactly as shown. To pick your own, use \"Forgot your password?\" on the login page.",
  ].join("\n")
}

/**
 * Sends the welcome email. Throws on failure; the caller decides whether that
 * matters (signup must not fail because an email did not go out).
 */
export async function sendWelcomeEmail(input: WelcomeEmailInput): Promise<void> {
  if (!process.env.RESEND_API_KEY) throw new Error("RESEND_API_KEY is not set")
  const fromEmail = process.env.RESEND_FROM_EMAIL || "onboarding@resend.dev"
  const resend = new Resend(process.env.RESEND_API_KEY)
  const { error } = await resend.emails.send({
    from: `FieldBuilt AI <${fromEmail}>`,
    to: input.to,
    subject: "Welcome to FieldBuilt, your account is open",
    html: buildWelcomeEmailHtml(input),
    text: buildWelcomeEmailText(input),
  })
  if (error) throw new Error(`Resend: ${error.message}`)
}
