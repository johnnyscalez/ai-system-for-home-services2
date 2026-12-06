// A homeowner estimator funnel for one FieldBuilt client.
//
// The page structure is fixed by the flooring playbook's funnel blueprint
// (ai agent for fieldbuilt/flooring-playbook/knowledge/10-funnel-blueprint.md):
// offer headline, quiz question 1 above the fold, trust next to the quiz, real
// jobs, "what happens next", comparison, what's included, review, owner, FAQ,
// with the quiz button repeated. Everything client-specific lives in the config,
// never in the shared components (CLAUDE.md: no client copy in shared code).
//
// Every claim in a config must come from the client's onboarding or be approved
// by them. A missing fact stays missing (null) and its section does not render:
// never fill a gap with an invented rating, price, review or deadline.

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
    }

export type FunnelConfig = {
  slug: string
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

  hero: {
    image: string
    imageAlt: string
    /** Optional seasonal line above the headline (blueprint §8). Real offers only. */
    banner: string | null
    headline: [string, string]
    subline: string
    quizNote: string
  }
  trust: string[]

  quiz: {
    steps: QuizStep[]
    /** Small print under the first question (Refloor: "Free, no-obligation… No pressure, ever"). */
    firstStepFootnote: string | null
    contact: {
      question: string
      /** The promise shown right above the button: what happens when they tap. */
      promise: string
      submitLabel: string
      consent: string
      /** Shows the offer on the answer summary when a qualifying answer was picked. */
      offerBadge: { field: string; values: string[]; text: string } | null
    }
    formId: string
  }

  jobs: { title: string; photos: { src: string; alt: string; caption: string; w: number; h: number }[] } | null
  next: {
    title: string
    exampleLabel: string
    exampleText: string
    steps: { title: string; body: string }[]
  }
  comparison: {
    title: string
    left: string
    right: string
    rows: { topic: string; left: string; right: string }[]
  }
  included: { title: string; items: { title: string; body: string }[] }
  /** Monthly figure from the client's lender. null = section hidden. */
  financing: { headline: string; body: string } | null
  review: { quote: string; name: string; detail: string | null; moreUrl: string | null } | null
  owner: {
    title: string
    body: string
    image: string
    imageAlt: string
    /** Owner video URL (blueprint §3.11, §5). null until recorded. */
    videoUrl: string | null
  }
  faq: { q: string; a: string }[]
  closing: { title: string; body: string; button: string }
  thanks: {
    title: string
    body: string
    fallback: string
  }
}
