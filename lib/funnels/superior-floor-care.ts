import type { FunnelConfig } from "./types"

// Superior Floor Care (Brian Loveless, Cincinnati). Built Dec 5, 2026.
//
// Sources: Brian's onboarding (companies, knowledge_base, ai_agent_config,
// settings, intake) and the flooring playbook. Funnel type D (estimator quiz),
// shop type "premium / shop-at-home" (blueprint §7): the offer is his own,
// free measure + 10% off + free tear-out on projects over 500\u00a0sq\u00a0ft.
//
// Deliberately NOT on the page because Brian hasn't given it to us:
//   - star rating and review count       → trust strip shows none
//   - financing / lender monthly figure  → financing section hidden
//   - a photo or video of Brian          → owner section uses his sample boards
//   - before/after pairs                 → real finished jobs only
// No prices anywhere: playbook rule (no pricing on flooring pages) and Brian's
// own rule ("never mention price by text, an estimate must be booked first").

const COMPANY_ID = "f01430c2-a05e-46bb-ac4c-f16822787364"
const IMG = "/funnels/superior-floor-care"

export const superiorFloorCare: FunnelConfig = {
  slug: "superior-floor-care",
  companyId: COMPANY_ID,
  businessName: "Superior Floor Care",
  ownerFirstName: "Brian",
  assistantName: "Mia",
  phoneDisplay: "(513) 266-6515",
  phoneHref: "tel:+15132666515",
  address: "10265 Spartan Dr, Suite D, Cincinnati, OH 45215",
  logo: { src: `${IMG}/logo.png`, width: 144, height: 93, alt: "Superior Floor Care" },
  meta: {
    title: "New Floors in Cincinnati: 10% Off + Free Tear-Out | Superior Floor Care",
    description:
      "Brian brings the samples to your home for a free measure. 10% off and free tear-out and haul-away on projects over 500\u00a0sq\u00a0ft.",
  },
  metaPixelId: null,

  hero: {
    image: `${IMG}/job-inlay.jpg`,
    imageAlt: "Hardwood floor with a contrasting border inlay, installed by Superior Floor Care",
    banner: null,
    headline: ["New floors in Cincinnati.", "10% off and free tear-out."],
    subline:
      "Brian, the owner, brings the samples to your home for a free measure. On projects over 500\u00a0sq\u00a0ft.",
    quizNote: "takes 30 seconds",
  },
  trust: ["30 years laying floors", "Licensed and insured", "Lifetime workmanship warranty", "The owner does every measure"],

  quiz: {
    formId: "superior-floor-care-estimator",
    steps: [
      {
        kind: "single",
        id: "rooms",
        field: "rooms",
        question: "Which rooms are you updating?",
        options: [
          { value: "Living room", label: "Living room" },
          { value: "Kitchen", label: "Kitchen" },
          { value: "Bedrooms", label: "Bedrooms" },
          { value: "Stairs", label: "Stairs" },
          { value: "Basement", label: "Basement" },
          { value: "Several rooms or the whole home", label: "Several rooms", hint: "Or the whole home" },
        ],
      },
      {
        kind: "zip",
        id: "zip",
        field: "zip",
        question: "What's the ZIP code of the home?",
        note: "We'll check that Brian measures in your area.",
        outOfArea: {
          title: "We're not in your area yet.",
          body: "Brian installs in Cincinnati and the towns around it: Blue Ash, Mason, West Chester, Loveland, Milford, Anderson, Montgomery, Fairfield, Lebanon, Florence, Covington and nearby.",
          backLabel: "Try another ZIP",
        },
      },
      {
        kind: "single",
        id: "floor",
        field: "flooring_type",
        question: "What kind of floor do you want?",
        options: [
          { value: "Hardwood", label: "Hardwood" },
          { value: "Engineered hardwood", label: "Engineered hardwood" },
          { value: "Luxury vinyl plank", label: "Luxury vinyl plank", hint: "Waterproof" },
          { value: "Laminate", label: "Laminate" },
          { value: "Carpet", label: "Carpet" },
          { value: "Tile", label: "Tile" },
          { value: "Refinish my hardwood", label: "Refinish my hardwood" },
          { value: "Not sure, bring me samples", label: "Not sure yet", hint: "Brian brings samples" },
        ],
      },
      {
        kind: "single",
        id: "size",
        field: "square_footage",
        question: "About how big is the area?",
        note: "A rough guess is fine. Brian measures it exactly.",
        options: [
          { value: "Under 500 sq ft", label: "Under 500\u00a0sq\u00a0ft", hint: "About 1 or 2 rooms" },
          { value: "500 to 1,000 sq ft", label: "500 to 1,000\u00a0sq\u00a0ft", hint: "2 to 4 rooms · 10% off" },
          { value: "Over 1,000 sq ft", label: "Over 1,000\u00a0sq\u00a0ft", hint: "Most of a home · 10% off" },
          { value: "Not sure", label: "Not sure", hint: "Brian measures it" },
        ],
      },
      {
        kind: "single",
        id: "timeline",
        field: "timeline",
        question: "When do you want them installed?",
        options: [
          { value: "As soon as possible", label: "As soon as possible" },
          { value: "Within 30 days", label: "Within 30 days" },
          { value: "In 1 to 3 months", label: "In 1 to 3 months" },
          { value: "In 3 months or more", label: "In 3 months or more" },
          { value: "Just researching", label: "Just researching" },
        ],
      },
      {
        kind: "single",
        id: "own",
        field: "own_or_rent",
        question: "Do you own the home?",
        options: [
          { value: "Yes, I own it", label: "Yes, I own it" },
          { value: "I rent", label: "I rent" },
        ],
        disqualify: {
          "I rent": {
            title: "Thanks for checking.",
            body: "Brian only measures for homeowners, because the owner signs off on the floors. If your landlord is planning new floors, send them this page.",
            backLabel: "Go back",
          },
        },
      },
    ],
    firstStepFootnote: "Free, no-obligation measure · No pressure to sign",
    contact: {
      question: "Where should we text your measure times?",
      promise: "Mia, Brian's assistant, texts you two real measure times within a minute.",
      offerBadge: {
        field: "square_footage",
        values: ["500 to 1,000 sq ft", "Over 1,000 sq ft"],
        text: "10% off + free tear-out",
      },
      submitLabel: "Text me my measure times",
      consent:
        "By tapping the button, you agree that Superior Floor Care may call and text you at this number about your flooring project, including automated texts from its AI assistant. Consent isn't a condition of purchase. Message frequency varies. Msg and data rates may apply. Reply STOP to opt out, HELP for help.",
    },
  },

  jobs: {
    title: "Floors Brian has laid",
    photos: [
      { src: `${IMG}/job-inlay.jpg`, alt: "Light hardwood floor with a dark border inlay around a bay window", caption: "Hardwood with a border inlay", w: 1060, h: 1413 },
      { src: `${IMG}/job-stairs.jpg`, alt: "Hardwood stair treads with white risers", caption: "Hardwood stairs, white risers", w: 1070, h: 1427 },
      { src: `${IMG}/job-room.jpg`, alt: "Hardwood floor running through an empty room toward French doors", caption: "Hardwood through the whole room", w: 500, h: 667 },
    ],
  },
  next: {
    title: "What happens after you tap",
    exampleLabel: "The first text looks like this",
    exampleText:
      "Hi Karen, it's Mia, Superior Floor Care's AI assistant. Thanks for the details: luxury vinyl in 2 bedrooms, about 600\u00a0sq\u00a0ft. Brian has Tuesday 10 to 11am or Thursday 3 to 6pm open for your free measure. Which works better?",
    steps: [
      { title: "A text in under a minute", body: "Two real times for your measure. Pick one, done. No phone tag." },
      { title: "Brian comes to you", body: "About an hour. He measures, checks the subfloor and brings samples to see in your own light." },
      { title: "One written quote", body: "Everything spelled out before any work starts. No pressure to sign on the spot." },
    ],
  },
  comparison: {
    title: "A floor store, or Brian at your kitchen table",
    left: "Typical floor store",
    right: "Superior Floor Care",
    rows: [
      { topic: "Samples", left: "Under store lights", right: "In your home, in your light" },
      { topic: "Who you talk to", left: "Whoever is on the floor that day", right: "Brian, the owner, 30 years in" },
      { topic: "Your old floor", left: "Often your problem", right: "Torn out and hauled away" },
      { topic: "The subfloor", left: "A surprise on install day", right: "Checked at the measure" },
      { topic: "The quote", left: "A ballpark", right: "One written quote" },
    ],
  },
  included: {
    title: "Every install includes",
    items: [
      { title: "Tear-out and haul-away", body: "Your old floor leaves with us. Free on projects over 500\u00a0sq\u00a0ft." },
      { title: "Subfloor checked and fixed", body: "Problems found at the measure are fixed before a single board goes down." },
      { title: "Lifetime workmanship warranty", body: "On every install, from a licensed and insured company." },
      { title: "A start date in 2 to 3 weeks", body: "Most installs start within 2 to 3 weeks of signing." },
    ],
  },
  financing: null,
  review: {
    quote:
      "The floors he did for me look amazing. Everything was done on time, with great care and craftsmanship. He is friendly, honest, and very thorough, making sure every detail was right before finishing.",
    name: "Misti L.",
    detail: null,
    moreUrl: "https://maps.app.goo.gl/wYaHd6zvuGwhLrSaA",
  },
  owner: {
    title: "Brian does every measure himself",
    body: "Superior Floor Care is owner-operated. For 30 years Brian has been measuring, installing and refinishing floors around Cincinnati, from historic homes to new builds. He books one measure at a time and brings the sample boards with him.",
    image: `${IMG}/samples-boards.jpg`,
    imageAlt: "Hardwood and vinyl sample boards Brian brings to the measure",
    videoUrl: null,
  },
  faq: [
    { q: "Is the measure really free?", a: "Yes. No cost and no obligation. Brian measures, checks the subfloor, shows you samples and leaves you one written quote." },
    { q: "What will my floors cost?", a: "It depends on the floor you pick, the size of the area and the shape your subfloor is in. That's why Brian measures first: you get one written number instead of a guess." },
    { q: "How long until my floors go in?", a: "Most installs start within 2 to 3 weeks of signing. Brian gives you the date with the quote." },
    { q: "What happens to my old floor?", a: "We tear it out and haul it away. On projects over 500\u00a0sq\u00a0ft that's free, along with 10% off your new floors." },
    { q: "What if my subfloor has problems?", a: "Brian checks it at every measure. Anything that needs fixing is fixed before the new floor goes down, and it's in the quote." },
    { q: "Is there a warranty?", a: "Every install has a lifetime warranty on our workmanship. Superior Floor Care is licensed and insured." },
    { q: "How long is the visit?", a: "About an hour, on a weekday. Measures are booked at least 2 days ahead." },
    { q: "Which towns do you serve?", a: "Cincinnati, Blue Ash, Mason, West Chester, Loveland, Milford, Anderson, Evendale, Fairfield, Wyoming, Hyde Park, Mariemont, Madeira, Montgomery, Sharonville, Norwood, White Oak, Colerain, Lebanon, and Florence and Covington in Kentucky." },
  ],
  closing: {
    title: "Six taps to your free measure",
    body: "10% off and free tear-out on projects over 500\u00a0sq\u00a0ft.",
    button: "See my measure times",
  },
  thanks: {
    title: "Check your phone",
    body: "Mia, Superior Floor Care's AI assistant, is texting you now with two times for Brian's free measure.",
    fallback: "No text within 5 minutes? Call or text Brian at",
  },
}
