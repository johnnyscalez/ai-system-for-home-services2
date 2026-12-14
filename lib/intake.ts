// The company intake document: everything onboarding collects that FieldBuilt needs
// to launch ads and run the account (service areas, what a qualified lead is, the
// offer, brand assets, ad access, domain, A2P business details, measure calendar).
//
// Storage: `companies.intake` (jsonb). That column ships in
// supabase/migrations/20261125000000_flooring_crm_foundation.sql; until the SQL has
// been run, the document lives under `knowledge_base.scraped_raw.intake`, a jsonb
// column that already exists and nothing else used. Read and write only through
// loadIntake / saveIntake so the storage location stays in one place.
//
// The intake is the SOURCE. The engines never read it on the hot path: onboarding
// compiles it into the runtime config they already use (ai_agent_config,
// knowledge_base, companies.service_area_zips, technicians "measure slots") via
// applyIntakeToRuntime in lib/intake-apply.ts.

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- accepts any Supabase client flavour
type Db = { from: (table: string) => any }

// ── Service areas ────────────────────────────────────────────────────────────

export type ServiceAreaPlace = {
  /** "Plano, TX" as shown to the owner */
  name: string
  /** Two-letter state code when known */
  state?: string | null
  /** Google place id when picked from the dropdown; null when typed by hand */
  placeId?: string | null
  lat?: number | null
  lng?: number | null
  /** locality | county | postal_code | neighborhood | typed */
  kind?: string | null
  /** Bounding box from Google, used to resolve the zip codes inside the area */
  viewport?: { north: number; south: number; east: number; west: number } | null
}

// ── Qualification ────────────────────────────────────────────────────────────

export type QualifyingQuestion = {
  /** Stable key: answers are saved on the lead under metadata.qualification[key] */
  key: string
  /** What the owner wants asked, in plain words */
  question: string
  /** Required = the AI may not book a measure until this is answered */
  required: boolean
  enabled: boolean
  custom?: boolean
}

export type QualificationRules = {
  homeownersOnly: boolean
  requireDecisionMakers: boolean
  minSqft: number | null
  minBudget: number | null
  /** Leads who want the work later than this many months out are not booked */
  maxTimelineMonths: number | null
  excludeRepairsOnly: boolean
  excludeMaterialOnly: boolean
  /** Anything else the owner does not want booked, free text */
  other: string
}

/** The questions a flooring owner can pick from. Order is the order asked. */
export const DEFAULT_QUALIFYING_QUESTIONS: QualifyingQuestion[] = [
  { key: "project_type",    question: "What type of flooring are you looking for?",                         required: true,  enabled: true },
  { key: "project_size",    question: "Which rooms is it for, and roughly how many square feet?",           required: true,  enabled: true },
  { key: "timeline",        question: "When are you hoping to have the new floors in?",                     required: true,  enabled: true },
  { key: "homeowner",       question: "Do you own the home?",                                               required: true,  enabled: true },
  { key: "decision_makers", question: "Will everyone who decides on the floors be home for the measure?",   required: true,  enabled: true },
  { key: "budget",          question: "Do you have a budget in mind for the project?",                      required: false, enabled: false },
  { key: "current_floor",   question: "What flooring is down right now?",                                   required: false, enabled: false },
  { key: "financing",       question: "Are you planning to pay outright or interested in financing?",       required: false, enabled: false },
]

export const DEFAULT_QUALIFICATION_RULES: QualificationRules = {
  homeownersOnly: true,
  requireDecisionMakers: false,
  minSqft: null,
  minBudget: null,
  maxTimelineMonths: null,
  excludeRepairsOnly: false,
  excludeMaterialOnly: true,
  other: "",
}

// ── Offers ───────────────────────────────────────────────────────────────────

export type OfferType =
  | "install_percent_off"
  | "replacement_program"
  | "first_time_discount"
  | "price_per_sqft"
  | "package_price"
  | "refinish"
  | "free_measure"
  | "dollars_off"
  | "percent_off"
  | "free_installation"
  | "free_upgrade"
  | "financing"
  | "free_design"
  | "free_removal"
  | "price_match"
  | "custom"

export type OfferConfig = {
  type: OfferType
  /** The line that goes in the ad, e.g. "$500 off any project over 500 sq ft" */
  headline: string
  /** Number or short value the offer turns on: "500", "10", "12 months" */
  amount?: string
  /** Second value some offers need: how many homeowners, what a package covers, the owner's name */
  detail?: string
  /** Fine print the AI must respect: minimums, exclusions */
  conditions?: string
  /** Free text or a date; empty = no end date */
  expires?: string
  /** How the assistant talks about THIS company's offer (the owner's own words).
   *  Wins over the catalog's generic note and over the default offer rules. */
  note?: string
}

export type OfferCatalogEntry = {
  type: OfferType
  label: string
  description: string
  /** One short line showing the offer in use, so the owner sees what it is */
  example: string
  /** "proven": offers flooring companies have kept running in their ads for months */
  group: "proven" | "more"
  amountLabel?: string
  amountPlaceholder?: string
  detailLabel?: string
  detailPlaceholder?: string
  /** {amount} and {detail} are filled from the owner's entries */
  headlineTemplate: string
  /** How the assistant talks about this offer. Goes into its notes beside the offer line. */
  assistantNote?: string
  /** The offer promises a free visit, so the measure cannot be marked as paid */
  promisesFreeMeasure?: boolean
}

export const OFFER_CATALOG: OfferCatalogEntry[] = [
  // Offers flooring companies have kept running for months (research, 2026-11).
  {
    type: "install_percent_off", group: "proven",
    label: "% off installation, limited spots",
    description: "A big discount on labor for the first group of homeowners. The flooring itself stays full price.",
    example: "60% off installation for the first 50 homeowners in Frisco.",
    amountLabel: "Percent off installation (%)", amountPlaceholder: "50",
    detailLabel: "How many homeowners get it", detailPlaceholder: "50",
    headlineTemplate: "{amount}% off installation for the first {detail} homeowners",
    assistantNote: "The discount is on installation labor only. The flooring itself is regular price.",
  },
  {
    type: "replacement_program", group: "proven",
    label: "Replacement program, ZIP check",
    description: "Your sale run as a local program. Homeowners check if their ZIP code qualifies, and every ZIP in your service area does.",
    example: "Our Flooring Replacement Program is open in select Plano ZIP codes. See if your home qualifies for up to 50% off installation.",
    amountLabel: "What qualifying homes get", amountPlaceholder: "up to 50% off installation",
    headlineTemplate: "Flooring Replacement Program now open in select ZIP codes. See if your home qualifies for {amount}",
    assistantNote: "A home qualifies when its address is inside the service area. Never say it qualifies before the address checks out.",
  },
  {
    type: "first_time_discount", group: "proven",
    label: "First-time customer discount from the owner",
    description: "You, by name, give a discount to people who have never bought from you. Feels personal, not like a store sale.",
    example: "Mike, the owner of Summit Floors, is giving first-time customers 40% off their new floors.",
    amountLabel: "Discount", amountPlaceholder: "40% off",
    detailLabel: "Owner's first name", detailPlaceholder: "Mike",
    headlineTemplate: "{detail}, the owner, is giving first-time customers {amount} their new floors",
    assistantNote: "Only for people who have never bought from the company. Talk about the owner by name; you are not the owner, so never speak as them.",
  },
  {
    type: "price_per_sqft", group: "proven",
    label: "All-in price per sq ft",
    description: "One price per square foot that covers the floor, installation, removal, furniture moving and haul-away.",
    example: "$6.50 per sq ft for luxury vinyl: material, installation, removal, furniture moving and haul-away.",
    amountLabel: "Price per sq ft ($)", amountPlaceholder: "6.50",
    detailLabel: "Which floor, and what is included", detailPlaceholder: "luxury vinyl, with installation, removal and haul-away",
    headlineTemplate: "${amount} per sq ft all in: {detail}",
    assistantNote: "Say the rate exactly as written. Never multiply it into a total for their home: the exact quote comes after the measure.",
  },
  {
    type: "package_price", group: "proven",
    label: "Fixed package price",
    description: "One set price for a clearly defined job, like a staircase or one room.",
    example: "Old carpet stairs to brand new hardwood stairs for $1,850, up to 17 steps.",
    amountLabel: "Price ($)", amountPlaceholder: "1,850",
    detailLabel: "What the price covers", detailPlaceholder: "Brand new stairs, up to 17 steps",
    headlineTemplate: "{detail} for ${amount}",
    assistantNote: "The price covers only what the line says. Anything beyond it is quoted at the measure.",
  },
  {
    type: "free_design", group: "proven",
    label: "Free estimate, showroom comes to you",
    description: "Samples brought to the house, every room measured and a written quote, all free. The usual pick for higher-end shops that don't discount.",
    example: "We bring the showroom to you: samples at your kitchen table, a free measure and a written quote.",
    headlineTemplate: "Free in-home estimate. We bring the showroom to you",
    promisesFreeMeasure: true,
  },
  {
    type: "refinish", group: "proven",
    label: "Refinish instead of replace",
    description: "Sand and refinish the hardwood they already have, for far less than new floors. Hardwood shops only.",
    example: "Don't replace your hardwood. We refinish it in one day for a fraction of the cost of new floors.",
    headlineTemplate: "Refinish your hardwood floors instead of replacing them",
    assistantNote: "Only for existing hardwood floors. Whether a floor can be refinished is decided at the visit.",
  },

  // The classic offers.
  { type: "free_measure",      group: "more", label: "Free in-home measure and quote", description: "We come out, measure every room and leave an exact quote. No charge.", example: "Free in-home measure and a written quote. No obligation.", headlineTemplate: "Free in-home measure and quote", promisesFreeMeasure: true },
  { type: "dollars_off",       group: "more", label: "Dollars off",                    description: "A fixed amount off the project.", example: "$500 off any project over 500 sq ft.", amountLabel: "Amount off ($)", amountPlaceholder: "500", headlineTemplate: "${amount} off your new floors" },
  { type: "percent_off",       group: "more", label: "Percent off",                    description: "A percentage off the whole job or one product line. For labor only, pick % off installation.", example: "15% off all luxury vinyl plank through December 31.", amountLabel: "Percent off (%)", amountPlaceholder: "10", headlineTemplate: "{amount}% off your new floors" },
  { type: "free_installation", group: "more", label: "Free installation",              description: "Installation included when they buy the flooring from you.", example: "Free installation on any carpet over 400 sq ft.", headlineTemplate: "Free installation on select floors" },
  { type: "free_upgrade",      group: "more", label: "Free upgrade",                   description: "Upgraded pad, underlayment or a better product line at no extra cost.", example: "Free premium pad upgrade with every carpet job.", amountLabel: "What is upgraded", amountPlaceholder: "premium pad", headlineTemplate: "Free {amount} upgrade" },
  { type: "financing",         group: "more", label: "Special financing",              description: "0% or low monthly payments on approved credit.", example: "0% for 60 months on approved credit.", amountLabel: "Terms", amountPlaceholder: "0% for 12 months", headlineTemplate: "{amount} financing on approved credit" },
  { type: "free_removal",      group: "more", label: "Free removal and haul away",     description: "Old flooring torn out and hauled off, or furniture moved, at no charge.", example: "We tear out and haul away your old floors for free.", headlineTemplate: "Free removal and haul away of your old floors" },
  { type: "price_match",       group: "more", label: "Price match",                    description: "You match any written quote for the same product and scope.", example: "Bring us any written quote. We'll match it.", headlineTemplate: "We match any written quote" },
  { type: "custom",            group: "more", label: "Something else",                 description: "Write your own offer.", example: "Free stair treads with any whole-home install.", headlineTemplate: "" },
]

export const OFFER_TYPES: OfferType[] = OFFER_CATALOG.map((o) => o.type)

export function offerEntry(type: OfferType | null | undefined): OfferCatalogEntry | undefined {
  return OFFER_CATALOG.find((o) => o.type === type)
}

// ── A2P 10DLC ────────────────────────────────────────────────────────────────

export type A2pStatus =
  | "not_started"
  | "info_collected"
  | "submitted"
  | "brand_pending"
  | "campaign_pending"
  | "approved"
  | "rejected"
  | "error"

export type A2pBusiness = {
  legalName: string
  /** llc | corporation | sole_proprietor | partnership | non_profit */
  businessType: string
  /** EIN, digits only or with the dash. Empty for a sole proprietor. */
  ein: string
  street: string
  city: string
  state: string
  zip: string
  website: string
  repFirstName: string
  repLastName: string
  repTitle: string
  repEmail: string
  repPhone: string
  /** The business's own privacy policy and terms pages. Empty = the FieldBuilt-hosted pages for this company are used. */
  privacyPolicyUrl?: string
  termsUrl?: string
}

export type A2pState = {
  status: A2pStatus
  business?: Partial<A2pBusiness>
  customerProfileSid?: string | null
  trustProductSid?: string | null
  brandSid?: string | null
  messagingServiceSid?: string | null
  campaignSid?: string | null
  /** SIDs of the sub-resources created along the way, so a retry resumes instead of duplicating */
  resources?: Record<string, string>
  /** Twilio's own words for where the brand and the campaign stand */
  brandStatus?: string | null
  campaignStatus?: string | null
  lastError?: string | null
  submittedAt?: string | null
  approvedAt?: string | null
  updatedAt?: string | null
}

// ── The document ─────────────────────────────────────────────────────────────

export type IntakePhoto = {
  url: string
  /** Storage path inside the company-assets bucket, kept so the file can be deleted */
  path: string
  /** before_after | finished | crew | showroom | other */
  kind?: string
  label?: string
}

export type MeasureWindow = { id: string; label: string; start: string; end: string; enabled: boolean }

export type CompanyIntake = {
  version: 1
  progress?: { step: number; completedSteps: number[]; finishedAt?: string | null }
  business?: {
    ownerName?: string
    /** How the assistant names the owner in a hand-off: "Brian, our CEO, will call you". Default "owner". */
    ownerTitle?: string
    ownerEmail?: string
    businessPhone?: string
    state?: string
    website?: string
    yearsInBusiness?: string
    crews?: string
    /** shop_at_home | showroom | installer_led */
    businessModel?: string
  }
  serviceAreas?: ServiceAreaPlace[]
  /** Places the owner does NOT go, free text */
  excludedAreas?: string
  services?: {
    /** Flooring job type keys from lib/job-types.ts */
    flooringTypes: string[]
    /** residential | commercial | both */
    propertyScope: string
    notOffered?: string
  }
  qualification?: { questions: QualifyingQuestion[]; rules: QualificationRules }
  offers?: {
    primary: OfferConfig | null
    secondary: OfferConfig[]
    measureIsFree: boolean
    /** Only when the measure is not free: "$49, credited toward the job" */
    measureFee?: string
  }
  assets?: {
    logoUrl?: string | null
    brandColor?: string | null
    photos: IntakePhoto[]
    /** Image URLs found on the website that the owner approved for ads */
    websiteImages?: string[]
    reviewsUrl?: string
    googleBusinessUrl?: string
    instagram?: string
    facebookPage?: string
  }
  ads?: {
    monthlyBudget?: string
    /** yes | no | unsure */
    hasAdAccount?: string
    hasRunAdsBefore?: string
    /** connected | partner_access | later */
    accessMethod?: string
    notes?: string
  }
  domain?: {
    domain?: string
    registrar?: string
    /** share_login | add_records | fieldbuilt_subdomain | unsure */
    access?: string
    contactName?: string
    notes?: string
  }
  calendar?: {
    days: string[]
    windows: MeasureWindow[]
    /** How many measures can run in the same window */
    capacity: number
    /** 0 = same day allowed, 1 = earliest tomorrow, ... */
    minLeadDays: number
    measureDurationMin: number
    estimatorName?: string
    estimatorPhone?: string
  }
  a2p?: A2pState
  voice?: { enabled: boolean }
  /** Webhook field mapping overrides: { "incoming key": "lead field" } */
  leadFieldMap?: Record<string, string>
  /** Shape of the last payload the lead webhook received, shown on the mapping screen */
  lastWebhookSample?: {
    receivedAt: string
    source: string
    fields: Array<{ key: string; target: string; how: string; sample: string }>
  }
}

export const DEFAULT_MEASURE_WINDOWS: MeasureWindow[] = [
  { id: "morning",   label: "Morning",   start: "09:00", end: "11:00", enabled: true },
  { id: "midday",    label: "Midday",    start: "12:00", end: "14:00", enabled: true },
  { id: "afternoon", label: "Afternoon", start: "15:00", end: "17:00", enabled: true },
  { id: "evening",   label: "Evening",   start: "17:30", end: "19:00", enabled: false },
]

export function emptyIntake(): CompanyIntake {
  return { version: 1 }
}

// ── Storage ──────────────────────────────────────────────────────────────────

// null = not probed yet. Re-probed every 10 minutes while false so the code
// picks the column up on its own after the SQL is run, without a redeploy.
let intakeColumnExists: boolean | null = null
let intakeColumnCheckedAt = 0
const RECHECK_MS = 10 * 60 * 1000

async function hasIntakeColumn(db: Db): Promise<boolean> {
  if (intakeColumnExists === true) return true
  if (intakeColumnExists === false && Date.now() - intakeColumnCheckedAt < RECHECK_MS) return false
  const { error } = await db.from("companies").select("intake").limit(1)
  intakeColumnExists = !error
  intakeColumnCheckedAt = Date.now()
  return intakeColumnExists
}

function asIntake(raw: unknown): CompanyIntake | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null
  if (Object.keys(raw as object).length === 0) return null
  return { ...(raw as CompanyIntake), version: 1 }
}

export async function loadIntake(db: Db, companyId: string): Promise<CompanyIntake> {
  if (await hasIntakeColumn(db)) {
    const { data } = await db.from("companies").select("intake").eq("id", companyId).maybeSingle()
    const fromColumn = asIntake(data?.intake)
    if (fromColumn) return fromColumn
  }
  const { data: kb } = await db.from("knowledge_base").select("scraped_raw").eq("company_id", companyId).maybeSingle()
  const raw = (kb?.scraped_raw ?? null) as { intake?: unknown } | null
  return asIntake(raw?.intake) ?? emptyIntake()
}

/** Shallow-merges `patch` over the stored document, section by section, and saves it. */
export async function saveIntake(db: Db, companyId: string, patch: Partial<CompanyIntake>): Promise<CompanyIntake> {
  const current = await loadIntake(db, companyId)
  const next: CompanyIntake = { ...current, ...patch, version: 1 }

  if (await hasIntakeColumn(db)) {
    const { error } = await db.from("companies").update({ intake: next }).eq("id", companyId)
    if (!error) return next
    console.error(`[intake] companies.intake write failed for ${companyId}, using the fallback store:`, error.message)
  }

  const { data: kb } = await db.from("knowledge_base").select("id, scraped_raw").eq("company_id", companyId).maybeSingle()
  const raw = ((kb?.scraped_raw ?? {}) as Record<string, unknown>) ?? {}
  const scraped_raw = { ...raw, intake: next }
  const { error } = kb?.id
    ? await db.from("knowledge_base").update({ scraped_raw }).eq("id", kb.id)
    : await db.from("knowledge_base").insert({ company_id: companyId, scraped_raw })
  if (error) throw new Error(`Could not save the intake for company ${companyId}: ${error.message}`)
  return next
}

// ── Small readers used outside onboarding ────────────────────────────────────

/** Enabled qualifying questions in the shape ai_agent_config.qualifying_questions stores. */
export function runtimeQualifyingQuestions(intake: CompanyIntake): Array<{ id: string; key: string; question: string; required: boolean }> {
  const questions = intake.qualification?.questions ?? DEFAULT_QUALIFYING_QUESTIONS
  return questions
    .filter((q) => q.enabled && q.question.trim())
    .map((q) => ({ id: q.key, key: q.key, question: q.question.trim(), required: !!q.required }))
}

/**
 * The ad line: the owner's own wording, or the template filled from their
 * entries. Empty while a value the template needs is missing, so a half-filled
 * offer never reaches an ad or the assistant.
 */
export function offerHeadline(offer: OfferConfig | null | undefined): string {
  if (!offer) return ""
  if (offer.headline?.trim()) return offer.headline.trim()
  const template = offerEntry(offer.type)?.headlineTemplate ?? ""
  // "$500" typed into a "${amount}" slot, or "50%" into "{amount}%", must not double the sign.
  let amount = (offer.amount ?? "").trim()
  if (template.includes("${amount}")) amount = amount.replace(/^\$\s*/, "")
  if (template.includes("{amount}%")) amount = amount.replace(/\s*%$/, "")
  const detail = (offer.detail ?? "").trim()
  if ((template.includes("{amount}") && !amount) || (template.includes("{detail}") && !detail)) return ""
  return template.replace("{amount}", amount).replace("{detail}", detail).trim()
}
