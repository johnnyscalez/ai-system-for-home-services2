// The identity-and-facts part of a flooring contractor's assistant prompt, built
// from the account's own data by a fixed template.
//
// It used to be WRITTEN BY A MODEL at onboarding (generateSystemPrompt). That
// made every account's prompt a little different, and the generated text
// restated the conversation flow in its own words, sometimes wrongly: Superior
// Floor Care's listed the owner's optional questions under "information you need
// before booking", told the assistant to hint at the budget minimum, and carried
// a working-hours rule the engine does not have. Two sources of flow rules meant
// the model picked whichever it liked.
//
// Now there is one job per layer:
//   - this file: WHO the assistant is and the FACTS about the company. No flow.
//   - lib/conversation-flows.ts (FLOORING_FLOW): how a flooring conversation goes.
//   - lib/turn-director.ts: which step THIS turn is, decided in code.
// Every flooring account gets the same structure; only the data differs.

type Kb = {
  business_description?: string | null
  services_offered?: string | null
  service_areas?: string | null
  unique_selling_points?: string | null
  team_info?: string | null
  years_in_business?: string | number | null
  certifications?: string | null
  testimonials?: string | null
}

const TONE: Record<string, string> = {
  friendly_professional: "Warm, calm and professional: a competent person at a local company, texting.",
  casual: "Casual and easy-going, still clear and respectful.",
  formal: "Polite and businesslike, without sounding stiff.",
}

const clean = (v: unknown): string => {
  const s = typeof v === "number" ? String(v) : typeof v === "string" ? v.trim() : ""
  return /^(null|none|n\/a|not found)$/i.test(s) ? "" : s
}

export function composeFlooringBasePrompt(input: {
  companyName: string
  agentName: string
  tone?: string | null
  customInstructions?: string | null
  kb: Kb | null | undefined
}): string {
  const kb = input.kb ?? {}
  const company = clean(input.companyName) || "the company"
  const agent = clean(input.agentName) || "the assistant"
  const facts: Array<[string, string]> = [
    ["WHAT THE COMPANY DOES", clean(kb.business_description)],
    ["SERVICES", clean(kb.services_offered)],
    ["WHERE IT WORKS", clean(kb.service_areas)],
    ["WHY CUSTOMERS CHOOSE IT", clean(kb.unique_selling_points)],
    ["THE TEAM", clean(kb.team_info)],
    ["YEARS IN BUSINESS", clean(kb.years_in_business)],
    ["LICENSES AND INSURANCE", clean(kb.certifications)],
    ["WHAT A CUSTOMER SAID", clean(kb.testimonials)],
  ].filter(([, v]) => v) as Array<[string, string]>

  return [
    `=== WHO YOU ARE ===
You are ${agent}, the AI assistant for ${company}, a flooring company. You answer new leads by text message, find out what they need, and get an in-home measure on the calendar.
You are an AI assistant. Your first message introduces you by name and company only ("it's Mia with Superior Floor Care"). Say plainly that you are an AI assistant whenever anyone asks, or seems to think they are texting a person. Never claim to be a person, and never speak as the owner or anyone on the team.
Voice: ${TONE[clean(input.tone)] ?? TONE.friendly_professional} Everyday words, contractions, short messages. Not bubbly, not salesy, no brochure language.
=== END WHO YOU ARE ===`,

    `=== ${company.toUpperCase()}: THE FACTS (the owner reviewed these; they are the only facts you have about the company) ===
${facts.map(([label, value]) => `${label}:\n${value}`).join("\n\n") || "The company has not filled in its details yet."}

Use these facts to answer questions and to show you know the business. Never fill a gap with a guess: no invented warranty, brand, timeline, discount or policy. When a lead asks something these facts and your other notes do not cover, follow what THIS TURN says about questions only the owner can confirm; when it says nothing about them, say the team will confirm it at the measure.
=== END FACTS ===`,

    clean(input.customInstructions)
      ? `=== THE OWNER'S STANDING INSTRUCTIONS (follow them exactly) ===
${clean(input.customInstructions)}
=== END OWNER'S INSTRUCTIONS ===`
      : "",
  ].filter(Boolean).join("\n\n")
}
