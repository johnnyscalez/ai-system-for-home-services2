import { Resend } from "resend"
import { sendEmailViaGmail } from "@/lib/gmail"
import { buildEmailHtml, type EmailTemplateType, type AppointmentEmailData } from "@/lib/email-builder"

export type { EmailTemplateType, AppointmentEmailData } from "@/lib/email-builder"

export type GmailCredentials = {
  accessToken: string
  refreshToken: string
  fromEmail: string
  onTokenRefresh?: (newToken: string) => void
}

export async function sendAppointmentEmail(
  to: string,
  templateType: EmailTemplateType,
  data: AppointmentEmailData,
  subject?: string | null,
  customMessage?: string | null,
  gmail?: GmailCredentials | null,
): Promise<void> {
  const defaultSubjects: Record<EmailTemplateType, string> = {
    confirmation: `Your Appointment is Confirmed ✓`,
    reminder_2d: `Your Appointment is in 2 Days — ${data.companyName}`,
    reminder_1d: `Reminder: Your Appointment is Tomorrow — ${data.companyName}`,
    reminder_2h: `Your Appointment Starts in 2 Hours — ${data.companyName}`,
  }

  const resolvedSubject = subject || defaultSubjects[templateType]
  const html = buildEmailHtml(templateType, data, customMessage)
  const fromName = data.fromName || data.companyName

  if (gmail) {
    try {
      await sendEmailViaGmail(
        gmail.accessToken,
        gmail.refreshToken,
        to,
        resolvedSubject,
        html,
        fromName,
        gmail.fromEmail,
        data.replyToEmail ?? null,
        gmail.onTokenRefresh,
      )
      return
    } catch (gmailErr) {
      // Gmail failed (expired token, revoked access, etc.) — fall through to Resend
      console.warn("[email] Gmail send failed, falling back to Resend:", gmailErr)
    }
  }

  // Resend REPORTS a refusal in its return value instead of throwing. Unread,
  // every refusal looked like a sent email: Superior Floor Care's first test
  // booking was marked "confirmation email sent" while Resend had refused it
  // (Dec 15, 2026: no verified sender, so it sent from its test address, which
  // only reaches the Resend account owner). Any refusal now throws, so the
  // caller logs a failure and the appointment is not marked as emailed.
  if (!process.env.RESEND_API_KEY) throw new Error("Email not sent: Gmail failed and RESEND_API_KEY is not set")
  const fromEmail = process.env.RESEND_FROM_EMAIL || "onboarding@resend.dev"
  const resend = new Resend(process.env.RESEND_API_KEY)
  const { error } = await resend.emails.send({
    from: `${fromName} <${fromEmail}>`,
    to,
    subject: resolvedSubject,
    html,
    ...(data.replyToEmail ? { replyTo: data.replyToEmail } : {}),
  })
  if (error) throw new Error(`Email not sent: Resend refused it (${error.name ?? "error"}: ${error.message})${process.env.RESEND_FROM_EMAIL ? "" : " — RESEND_FROM_EMAIL is not set, so it sent from Resend's test address"}`)
}
