// A homeowner estimator funnel for one FieldBuilt client.
//
// The page structure is fixed by the flooring playbook's funnel blueprint
// (ai agent for fieldbuilt/flooring-playbook/knowledge/10-funnel-blueprint.md):
// offer headline, quiz question 1 above the fold, trust next to the quiz, real
// jobs, reviews, FAQ, with the quiz button repeated. Comparison, what's
// included, financing, the showroom and the owner block are optional. Everything client-specific lives in the config,
// never in the shared components (CLAUDE.md: no client copy in shared code).
//
// Every claim in a config must come from the client's onboarding or be approved
// by them. A missing fact stays missing (null) and its section does not render:
// never fill a gap with an invented rating, price, review or deadline.

export type TrustIcon = "years" | "shield" | "warranty"

export type WorkPhoto = { src: string; alt: string; w: number; h: number }

export type QuizOption = { value: string; label: string; hint?: string }

export type QuizStep =
  | {
      kind: "single"
      id: string
      /** One reassuring line under the question ("a rough guess is fine"). */
      note?: string
      /** Payload key sent to the lead webhook (see lib/normalize-lead.ts aliases). */
      field: string
      question: string
      options: QuizOption[]
      /** Option values that end the quiz on a polite "not a fit" screen. */
      disqualify?: Record<string, { title: string; body: string; backLabel: string }>
    }
  | {
      kind: "multi"
      id: string
      field: string
      question: string
      options: QuizOption[]
      /** Choosing this one clears the others (e.g. "Whole home"). */
      exclusive?: string
    }
  | {
      kind: "zip"
      id: string
      note?: string
      field: string
      question: string
      outOfArea: { title: string; body: string; backLabel: string }
      /** Shown on the next screen when the ZIP is served. "{town}" is filled
          from zipTowns, or dropped to inAreaFallback when the ZIP isn't listed. */
      inArea?: string
      inAreaFallback?: string
      /** ZIP → town name, for the "good news" line. */
      zipTowns?: Record<string, string>
    }

/** FieldBuilt's own domain for client homeowner pages. Each client gets
    "<their name>.inhomeestimate.com" (one wildcard DNS record and one wildcard
    Railway domain cover every client), so no client DNS is ever involved. */
export const FUNNEL_ROOT_DOMAIN = "inhomeestimate.com"

export type FunnelConfig = {
  slug: string
  /** Web addresses for this page, lowercase, no protocol. Normally one:
      "<client>.inhomeestimate.com" (see FUNNEL_ROOT_DOMAIN). A client's own
      domain can be added too, but it then needs a CNAME on their DNS and its own
      Railway custom domain. */
  domains: string[]
  companyId: string
  businessName: string
  ownerFirstName: string
  assistantName: string
  phoneDisplay: string
  phoneHref: string
  address: string
  logo: { src: string; width: number; height: number; alt: string }
  meta: { title: string; description: string }
  /** Client's own Meta pixel. null until they connect one: no events fire. */
  metaPixelId: string | null
  /** Name of the env var holding the client's Conversions API access token
      (from their Events Manager). Set it on Railway; unset = browser pixel only. */
  metaCapiTokenEnv: string | null

  hero: {
    image: string
    imageAlt: string
    /** Optional seasonal line above the headline (blueprint §8). Real offers only. */
    banner: string | null
    headline: [string, string]
    subline: string
    quizNote: string
  }
  /** Trust badges, shown as a strip right above the Google rating (or above
      the work section when there's no rating). Short: three or fewer words each. */
  trust: { icon: TrustIcon; text: string }[]
  /** The client's own public rating. null = no stars anywhere on the page. */
  rating: { score: string; count: number; source: string; allFiveStar: boolean; url: string | null } | null

  quiz: {
    steps: QuizStep[]
    /** Small print under the first question (Refloor: "Free, no-obligation… No pressure, ever"). */
    firstStepFootnote: string | null
    contact: {
      question: string
      /** The promise shown right above the button: what happens when they tap. */
      promise?: string | null
      submitLabel: string
      consent: string
      /** Shows the offer on the answer summary when a qualifying answer was picked. */
      offerBadge: { field: string; values: string[]; text: string } | null
      /** The email field must be filled (the booking confirmation and reminders go there). Default: optional. */
      emailRequired?: boolean
      /** Small line under the email label saying what it is for */
      emailHint?: string
    }
    formId: string
  }

  /** "Our work": the client's own jobs, one section (blueprint §3.5). Never stock.
      `featured` (before/afters) show large at the top, `photos` fill a grid
      below at their own shape. Photos carry no captions: the pictures speak. */
  work: {
    title: string
    featured: (WorkPhoto & { caption: string })[]
    photos: WorkPhoto[]
  } | null
  /** "The showroom comes to you": the client's own sample displays. null = hidden. */
  samples: {
    title: string
    body: string
    brandsLabel: string
    brands: string[]
    photos: { src: string; alt: string; caption: string; w: number; h: number }[]
  } | null
  /** The steps after the homeowner submits. Shown ONLY on the thank-you page,
      never on the landing page: before the opt-in, "here is our process" is
      noise that slows the homeowner down (Jonathan, Dec 6, 2026). This applies
      to every client funnel. */
  afterOptIn: {
    steps: { title: string; body: string }[]
  }
  /** null = section hidden (Superior Floor Care: removed Dec 9, 2026). */
  comparison: {
    title: string
    left: string
    right: string
    rows: { topic: string; left: string; right: string }[]
  } | null
  /** null = section hidden. */
  included: { title: string; items: { title: string; body: string }[] } | null
  /** Financing as the client's lender states it. null = section hidden. */
  financing: { headline: string; body: string; points: string[]; footnote: string } | null
  /** The client's own reviews, quoted word for word. null = section hidden. */
  reviews: {
    title: string
    /** How many reviews go in the Google band right under the quiz. The rest
        fill the reviews section lower down, so none is shown twice. */
    bandCount: number
    /** quote null = a star rating left with no written review. Shown in the
        lower section only, never in the Google band. */
    items: { quote: string | null; name: string; date: string; tag: string | null }[]
  } | null
  owner: {
    title: string
    body: string
    /** Short facts under the body, each one true and checkable. */
    facts: string[]
    image: string
    imageAlt: string
    imageCaption: string | null
    /** Owner video URL (blueprint §3.11, §5). null until recorded. */
    videoUrl: string | null
  } | null
  faq: { q: string; a: string }[]
  closing: { title: string; body: string; button: string }
  thanks: {
    title: string
    body: string
    fallback: string
  }
  /** Self-booking calendar on the thank-you page (Dec 14, 2026): the homeowner
      picks a measure time from the same openings the assistant would offer.
      null/absent = no calendar (the assistant texts times as before). */
  booking?: {
    title: string
    body: string
    /** Label over the street-address field. */
    addressLabel: string
    button: string
    /** Shown once booked. {when} is replaced with the day and time. */
    doneTitle: string
    doneBody: string
    /** A served ZIP used to show real open times to a visitor who has not
        done the quiz yet (no lead, nothing saved). */
    previewZip: string
    /** Preview mode: button under a picked time that sends them to the quiz. */
    previewButton: string
    /** Preview mode: one line under that button (what happens next). */
    previewNote: string
  } | null
}
