import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { createServiceRoleClient } from "@/lib/supabase-server"
import { loadIntake } from "@/lib/intake"

// Public Privacy Policy and Terms of Service for a FieldBuilt client.
//
//   /legal/<companyId>/privacy
//   /legal/<companyId>/terms
//
// Every client is a flooring contractor whose homeowner page collects quote
// requests and whose AI assistant texts those homeowners. These are the full,
// ordinary pages such a business needs, plus the text messaging disclosures US
// carriers check before approving a texting registration (A2P 10DLC): who is
// texting, why, frequency, rates, STOP and HELP, and that mobile numbers and
// texting consent are never shared for marketing.
//
// The wording makes no promise the system does not keep: STOP is enforced in
// code, the assistant discloses it is an AI, and the only data that leaves the
// client's own records for advertising is what the funnel's Meta pixel and
// Conversions API send (hashed contact details, for ad measurement), which the
// privacy page says plainly.
//
// A client with their own pages enters those URLs instead and these go unused.

export const dynamic = "force-dynamic"

type Params = { companyId: string; doc: string }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const STATES: Record<string, string> = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado",
  CT: "Connecticut", DE: "Delaware", DC: "the District of Columbia", FL: "Florida", GA: "Georgia",
  HI: "Hawaii", ID: "Idaho", IL: "Illinois", IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky",
  LA: "Louisiana", ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan", MN: "Minnesota",
  MS: "Mississippi", MO: "Missouri", MT: "Montana", NE: "Nebraska", NV: "Nevada", NH: "New Hampshire",
  NJ: "New Jersey", NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota",
  OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania", RI: "Rhode Island",
  SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah", VT: "Vermont",
  VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming",
}

const tidy = (s: string) => s.replace(/\s+/g, " ").replace(/\s+,/g, ",").trim()

// Owners type their name however they like ("superior floor care"). Shown on a
// legal page it should read as a business name.
const SMALL = new Set(["a", "an", "and", "at", "by", "for", "in", "of", "on", "or", "the", "to"])
function businessName(raw: string): string {
  return tidy(raw)
    .split(" ")
    .map((w, i) => (i > 0 && SMALL.has(w)) || w !== w.toLowerCase() ? w : w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ")
}

async function loadCompany(companyId: string) {
  if (!UUID.test(companyId)) return null
  const db = createServiceRoleClient()
  const { data: company } = await db
    .from("companies").select("id, name, office_address").eq("id", companyId).maybeSingle()
  if (!company) return null
  const [intake, { data: number }, { data: kb }] = await Promise.all([
    loadIntake(db, companyId).catch(() => null),
    db.from("phone_numbers").select("phone_number").eq("company_id", companyId).eq("is_active", true).limit(1).maybeSingle(),
    db.from("knowledge_base").select("website_url").eq("company_id", companyId).maybeSingle(),
  ])
  const b = intake?.a2p?.business

  // The intake street sometimes already holds the whole address; only append
  // city/state/zip when it doesn't.
  let address = (company.office_address as string | null) ?? ""
  if (b?.street) {
    const street = tidy(b.street)
    const hasRest = !!b.zip && street.includes(b.zip)
    address = hasRest ? street : tidy(`${street}, ${b.city ?? ""}, ${b.state ?? ""} ${b.zip ?? ""}`)
  }
  address = tidy(address)

  const stateCode = (b?.state?.trim().toUpperCase() || address.match(/\b([A-Z]{2})\s+\d{5}\b/)?.[1] || "").slice(0, 2)
  const displayName = businessName((company.name as string) || "This company")
  const legalName = b?.legalName?.trim() ? businessName(b.legalName) : displayName

  return {
    name: legalName,
    displayName,
    address,
    state: STATES[stateCode] ?? "",
    website: b?.website?.trim() || intake?.business?.website?.trim() || (kb?.website_url as string | null) || "",
    email: b?.repEmail?.trim() || intake?.business?.ownerEmail?.trim() || "",
    phone: intake?.business?.businessPhone?.trim() || (number?.phone_number as string | undefined) || "",
  }
}

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { companyId, doc } = await params
  const c = await loadCompany(companyId)
  const what = doc === "terms" ? "Terms of Service" : "Privacy Policy"
  return {
    title: c ? `${what} | ${c.displayName}` : what,
    description: c ? `${what} for ${c.displayName}, including text messaging terms.` : what,
    robots: { index: false },
  }
}

const UPDATED = "December 9, 2026"

const ink = "#1A1614"
const body = "#44403C"
const link = { color: "#EA580C" }

function Section({ id, title, children }: { id?: string; title: string; children: React.ReactNode }) {
  return (
    <section id={id} style={{ marginTop: 30 }}>
      <h2 style={{ fontSize: 18, fontWeight: 700, color: ink, margin: "0 0 8px" }}>{title}</h2>
      <div style={{ fontSize: 15, lineHeight: 1.65, color: body, display: "grid", gap: 10 }}>{children}</div>
    </section>
  )
}

function List({ items }: { items: React.ReactNode[] }) {
  return (
    <ul style={{ margin: 0, paddingLeft: 20, display: "grid", gap: 6 }}>
      {items.map((it, i) => <li key={i}>{it}</li>)}
    </ul>
  )
}

export default async function LegalPage({ params }: { params: Promise<Params> }) {
  const { companyId, doc } = await params
  if (doc !== "privacy" && doc !== "terms") notFound()
  const c = await loadCompany(companyId)
  if (!c) notFound()

  const privacyUrl = `/legal/${companyId}/privacy`
  const termsUrl = `/legal/${companyId}/terms`
  const contactItems = [
    c.email && <>Email: <a href={`mailto:${c.email}`} style={link}>{c.email}</a></>,
    c.phone && <>Phone: {c.phone}</>,
    c.address && <>Mail: {c.name}, {c.address}</>,
  ].filter(Boolean) as React.ReactNode[]
  const contactBlock = contactItems.length
    ? <List items={contactItems} />
    : <p>You can reply to any of our text messages.</p>
  const lawState = c.state ? `the State of ${c.state}` : "the state where our business is located"

  return (
    <main style={{ background: "#FAFAF8", minHeight: "100vh", padding: "48px 20px" }}>
      <article style={{ maxWidth: 760, margin: "0 auto", background: "#FFFFFF", border: "1px solid #E7E5E4", borderRadius: 16, padding: "36px 32px" }}>
        <p style={{ fontSize: 13, color: "#78716C", margin: 0 }}>{c.displayName}</p>
        <h1 style={{ fontSize: 28, fontWeight: 800, color: ink, margin: "6px 0 4px", fontFamily: "var(--font-jakarta), 'Plus Jakarta Sans', sans-serif" }}>
          {doc === "terms" ? "Terms of Service" : "Privacy Policy"}
        </h1>
        <p style={{ fontSize: 13, color: "#78716C", margin: 0 }}>Last updated {UPDATED}</p>
        <p style={{ fontSize: 13, color: "#78716C", margin: "10px 0 0" }}>
          {doc === "terms"
            ? <>See also our <a href={privacyUrl} style={link}>Privacy Policy</a>.</>
            : <>See also our <a href={termsUrl} style={link}>Terms of Service</a>, which include our text messaging terms.</>}
        </p>

        {doc === "privacy" ? (
          <>
            <Section title="Who we are">
              <p>
                {c.name}{c.name !== c.displayName ? ` (doing business as ${c.displayName})` : ""}{" "}(&quot;we&quot;, &quot;us&quot;, &quot;our&quot;) is a flooring contractor
                {c.address ? ` located at ${c.address}` : ""}. We measure, sell and install flooring for homeowners.
                {c.website ? <> Our website is <a href={c.website} style={link}>{c.website}</a>.</> : null}
              </p>
              <p>
                This Privacy Policy explains what personal information we collect when you visit our web pages, request a
                quote, text or call us, or hire us, how we use it, who we share it with, and the choices you have. By using
                our pages or contacting us, you agree to this policy.
              </p>
            </Section>

            <Section title="Information you give us">
              <List items={[
                <>Contact details: your name, mobile phone number, email address, and the address of the home where the work would be done.</>,
                <>Project details: the rooms, approximate square footage, the type of flooring you want, your timeline, photos you send, and anything else you tell us about the job.</>,
                <>Scheduling details: the date and time you choose for an in-home measure or installation, and notes for our crew (gate codes, pets, parking and similar).</>,
                <>Messages: the text messages, emails and call notes exchanged between you and us.</>,
                <>If you hire us: what you need for the contract and payment, such as billing details. Card payments are handled by our payment processor; we do not store full card numbers.</>,
              ]} />
            </Section>

            <Section title="Information collected automatically">
              <p>When you visit our web pages, we and our service providers collect some information automatically:</p>
              <List items={[
                <>Device and usage information, such as your IP address, browser type, device type, the pages you view, the answers you select in our quote form, and the page that referred you.</>,
                <>Cookies and similar technologies, including the Meta (Facebook) Pixel, which help us understand which of our ads brought you to us and measure how our ads perform.</>,
              ]} />
              <p>You can block or delete cookies in your browser settings. Our pages still work without them.</p>
            </Section>

            <Section title="How we use your information">
              <List items={[
                <>To answer your quote request and ask the questions we need about your project.</>,
                <>To schedule, confirm and remind you of your in-home measure and any installation.</>,
                <>To prepare your estimate and follow up with you about it.</>,
                <>To perform, invoice and stand behind the work if you hire us.</>,
                <>To check that your home is in our service area.</>,
                <>To measure and improve our advertising and our web pages.</>,
                <>To keep records, prevent fraud, and meet our legal obligations.</>,
              ]} />
            </Section>

            <Section id="sms" title="Text messages and our AI assistant">
              <p>
                If you give us your mobile number and agree to be contacted, we will text you about your request: questions
                about your project, times for your in-home measure, confirmations and reminders, and follow-up on your
                quote. Some of our texts are written by an AI assistant that works for {c.displayName}, and it tells you it is
                an AI. A member of our team can see the conversation and step in at any time.
              </p>
              <p>
                Message frequency varies with your conversation. Message and data rates may apply. Reply <strong>STOP</strong> to
                stop receiving texts at any time, or <strong>HELP</strong> for help. Full details are in the Text Messaging
                section of our <a href={`${termsUrl}#sms`} style={link}>Terms of Service</a>.
              </p>
              <p>
                <strong>
                  We do not sell, rent or share your mobile phone number, or your consent to receive text messages, with third
                  parties or affiliates for their marketing or promotional purposes. Text messaging originator opt-in data and
                  consent are never shared with any third party.
                </strong>{" "}
                The only companies that handle your number for texting are the service providers that deliver our messages
                for us.
              </p>
            </Section>

            <Section title="Who we share it with">
              <p>We do not sell your personal information. We share it only as follows:</p>
              <List items={[
                <>Service providers who work for us under our instructions: the companies that deliver our text messages and email, host our customer records and scheduling, provide our AI assistant, and process payments. They may use your information only to provide their service to us.</>,
                <>Advertising measurement: when you submit a quote request, our pages may send Meta an encrypted (hashed) version of your phone number, email, first name and ZIP code, together with the browser details described above, so Meta can tell us whether our ads led to your request. This never includes your text messaging consent or your messages.</>,
                <>Our team and installers, who need your address and project details to measure and do the work.</>,
                <>When the law requires it, or to protect our rights, our customers or the public.</>,
                <>If our business is sold or merged, to the new owner, who must honor this policy.</>,
              ]} />
            </Section>

            <Section title="How long we keep it">
              <p>
                We keep your information for as long as we need it to serve you, honor our warranties, and keep proper business
                and tax records. If you never hire us, we delete your request when it is no longer useful, or sooner when you
                ask, unless the law requires us to keep it.
              </p>
            </Section>

            <Section title="How we protect it">
              <p>
                We use reasonable administrative, technical and physical safeguards, and our service providers encrypt data in
                transit. No system is perfectly secure, so we cannot guarantee absolute security.
              </p>
            </Section>

            <Section title="Your choices and rights">
              <List items={[
                <>Text messages: reply STOP to any text to stop them.</>,
                <>Access, correction and deletion: you can ask what information we hold about you, ask us to correct it, or ask us to delete it.</>,
                <>Cookies: you can block or delete cookies in your browser, and adjust your ad preferences in your Meta account settings.</>,
              ]} />
              <p>
                Depending on the state you live in, you may have additional privacy rights under state law. We will honor them
                where they apply, and we will not treat you differently for using them. Contact us using the details below.
              </p>
            </Section>

            <Section title="Children">
              <p>Our services are for adult homeowners. We do not knowingly collect information from anyone under 18.</p>
            </Section>

            <Section title="Changes to this policy">
              <p>
                We may update this policy from time to time. The date at the top shows when it last changed. Material changes
                apply from the date they are posted.
              </p>
            </Section>

            <Section title="Contact us">
              <p>Questions about this policy or your information:</p>
              {contactBlock}
            </Section>
          </>
        ) : (
          <>
            <Section title="Agreement">
              <p>
                These Terms of Service (&quot;Terms&quot;) apply when you use the web pages of {c.name}
                {c.name !== c.displayName ? ` (doing business as ${c.displayName})` : ""}{" "}(&quot;we&quot;, &quot;us&quot;, &quot;our&quot;), request a
                quote, book an in-home measure, or receive text messages from us. By doing any of these, you agree to these
                Terms and to our <a href={privacyUrl} style={link}>Privacy Policy</a>. If you do not agree, please do not use our
                pages or services.
              </p>
            </Section>

            <Section title="Quote requests and in-home measures">
              <List items={[
                <>Submitting a quote request does not create a contract or obligate you to buy anything.</>,
                <>Any price ranges, examples or offers shown on our pages or in our messages are general information, not a quote for your home. Your price depends on an in-home measure and on the products and work you choose.</>,
                <>Appointment times are confirmed by text or phone. If you need to reschedule or cancel a measure, please let us know as early as you can by replying to our text or contacting us.</>,
                <>An adult who can make decisions about the home should be present for the measure.</>,
                <>Please give us accurate information. We rely on it to prepare for your measure and your estimate.</>,
              ]} />
            </Section>

            <Section title="Estimates, contracts and work">
              <p>
                After the measure we provide a written estimate. Flooring work is governed only by the written estimate or
                contract you sign with us, including its price, scope, schedule, payment terms, warranty and any promotional
                terms. If anything in these Terms conflicts with your signed contract, your signed contract controls. Promotions
                apply only as stated in writing, cannot be combined unless stated, and may end at any time.
              </p>
            </Section>

            <Section id="sms" title="Text messaging terms">
              <p>
                <strong>Program.</strong> When you request a quote from {c.displayName} and provide your mobile number, you agree to
                receive text messages from us about your request, including messages sent by automated technology. These include
                questions about your project, in-home measure scheduling, confirmations, appointment reminders, and follow-up on
                your quote. Some messages are written by an AI assistant that works for us, and it tells you it is an AI.
              </p>
              <p>
                <strong>Consent is not required to buy.</strong> Agreeing to receive text messages is not a condition of any
                purchase. You can request a quote by phone or email instead.
              </p>
              <p>
                <strong>Frequency and cost.</strong> Message frequency varies with your conversation. Message and data rates may
                apply according to your mobile plan. We do not charge for our messages.
              </p>
              <p>
                <strong>Opting out.</strong> Reply <strong>STOP</strong> (or CANCEL, END, QUIT, UNSUBSCRIBE or STOPALL) to any message to
                stop receiving texts. We will send one message confirming you have opted out and then no more unless you text us
                again or reply <strong>START</strong> to opt back in.
              </p>
              <p>
                <strong>Help.</strong> Reply <strong>HELP</strong> to any message for help, or contact us using the details below.
              </p>
              <p>
                <strong>Carriers.</strong> Supported on major US carriers. Carriers are not liable for delayed or undelivered
                messages.
              </p>
              <p>
                <strong>Privacy.</strong> We do not sell or share your mobile number or texting consent with third parties or
                affiliates for marketing. See our <a href={`${privacyUrl}#sms`} style={link}>Privacy Policy</a>.
              </p>
              <p>
                <strong>Your number.</strong> Please only give us a mobile number that belongs to you. If you change or give up
                that number, reply STOP first so the new owner does not receive our messages.
              </p>
            </Section>

            <Section title="Using our web pages">
              <p>
                You may use our pages to learn about our services and request a quote. You agree not to misuse them, including
                submitting someone else&apos;s information, submitting false requests, or interfering with how the pages work. The
                text, photos and designs on our pages belong to us or our licensors and may not be copied for commercial use
                without permission.
              </p>
            </Section>

            <Section title="Disclaimers">
              <p>
                Our web pages and messages are provided &quot;as is&quot; for general information. Photos show past projects and may not
                match your products, colors or results exactly. We try to keep information accurate but do not guarantee that
                our pages are error free or always available. Warranties for flooring products and installation are only those
                stated in your signed contract and in the manufacturer&apos;s warranty.
              </p>
            </Section>

            <Section title="Limitation of liability">
              <p>
                To the fullest extent the law allows, we are not liable for indirect, incidental or consequential damages arising
                from your use of our web pages or text messages. Nothing in these Terms limits any right you have under your
                signed contract or under consumer protection laws that cannot be waived.
              </p>
            </Section>

            <Section title="Governing law">
              <p>These Terms are governed by the laws of {lawState}, without regard to its conflict of law rules.</p>
            </Section>

            <Section title="Changes to these Terms">
              <p>
                We may update these Terms from time to time. The date at the top shows when they last changed. Changes apply from
                the date they are posted and do not change a contract you have already signed.
              </p>
            </Section>

            <Section title="Contact us">
              {contactBlock}
            </Section>
          </>
        )}
      </article>
    </main>
  )
}
