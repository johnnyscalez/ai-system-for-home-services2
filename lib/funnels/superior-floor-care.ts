import { FUNNEL_ROOT_DOMAIN, type FunnelConfig } from "./types"

// Superior Floor Care (Brian Loveless, Cincinnati). Built Dec 5, 2026, rebuilt Dec 6.
//
// Sources:
//   - Brian's onboarding (companies, knowledge_base, ai_agent_config, intake).
//   - The flooring playbook (funnel blueprint) and the whiteboard "Flooring
//     client playbook: ads to booked estimates", Part 3: the 13 page blocks,
//     the 7-screen quiz in its order, and the 4 fears every block has to kill.
//   - His Google Business Profile, read Dec 6, 2026 and checked against the
//     onboarding (same name, 10265 Spartan Dr, (513) 266-6515, same website):
//     5.0 from 9 reviews, all 5 stars. Reviews are quoted word for word, some
//     cut short, never reworded. Photos are the ones posted there by the
//     business itself, including the two before/after pictures and the
//     Enhancify financing flyer the financing FAQ answer is taken from.
//
// Funnel type D (estimator quiz), shop type "premium / shop-at-home": the offer
// is his own, free measure + 10% off + free tear-out on projects over 500 sq ft.
//
// Still NOT on the page because Brian hasn't given it to us:
//   - a photo or video of Brian           (owner block removed Dec 9 anyway)
//   - a monthly payment figure            → financing says what his flyer says
//   - the town of each reviewer           → reviews show name and date only
// No prices anywhere: playbook rule (no pricing on flooring pages) and Brian's
// own rule ("never mention price by text, an estimate must be booked first").

const COMPANY_ID = "f01430c2-a05e-46bb-ac4c-f16822787364"
const IMG = "/funnels/superior-floor-care"

// USPS town for each ZIP Brian serves (looked up Dec 6, 2026), for the quiz's
// "good news" line. A ZIP he adds later that isn't here gets the fallback line.
const CINCINNATI_ZIPS =
  "45202 45203 45204 45205 45206 45207 45208 45209 45211 45212 45213 45214 45215 45216 45217 45218 45219 45220 45223 45224 45225 45226 45227 45229 45230 45232 45233 45236 45237 45238 45239 45240 45241 45242 45243 45244 45245 45246 45247 45248 45249 45251 45252 45255"
const ZIP_TOWNS: Record<string, string> = {
  ...Object.fromEntries(CINCINNATI_ZIPS.split(" ").map((z) => [z, "Cincinnati"])),
  "41011": "Covington", "41014": "Covington", "41015": "Latonia", "41016": "Covington",
  "41017": "Fort Mitchell", "41018": "Erlanger", "41042": "Florence", "41048": "Hebron",
  "41059": "Melbourne", "41071": "Newport", "41073": "Bellevue", "41074": "Dayton, KY",
  "41075": "Fort Thomas", "41085": "Silver Grove", "41099": "Newport",
  "45001": "Addyston", "45014": "Fairfield", "45015": "Hamilton", "45034": "Kings Mills",
  "45036": "Lebanon", "45039": "Maineville", "45040": "Mason", "45041": "Miamitown",
  "45051": "Mount Saint Joseph", "45065": "South Lebanon", "45069": "West Chester",
  "45111": "Camp Dennison", "45140": "Loveland", "45147": "Miamiville", "45150": "Milford",
  "45174": "Terrace Park",
}

export const superiorFloorCare: FunnelConfig = {
  slug: "superior-floor-care",
  domains: [`superiorfloorcare.${FUNNEL_ROOT_DOMAIN}`],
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
  // Brian's own pixel (dataset) "superior floor care (fieldbuilt)" in his
  // Events Manager (business 832823595779409), read Dec 9, 2026.
  metaPixelId: "1496465730214555",
  metaCapiTokenEnv: "META_CAPI_TOKEN_SUPERIOR_FLOOR_CARE",

  hero: {
    image: `${IMG}/job-kitchen-oak.jpg`,
    imageAlt: "Dark oak hardwood running through a kitchen and hall, refinished by Superior Floor Care",
    banner: null,
    headline: ["New floors in Cincinnati.", "Get 10% Off, Free Tear-Out & Free Quote"],
    subline:
      "On projects over 500\u00a0sq\u00a0ft. Brian, the owner, brings samples to your home for a free measure. Monthly payments available.",
    quizNote: "takes 30 seconds",
  },
  trust: [
    { icon: "years", text: "30 years laying floors" },
    { icon: "shield", text: "Licensed and insured" },
    { icon: "warranty", text: "Lifetime workmanship warranty" },
  ],
  rating: { score: "5.0", count: 9, source: "Google", allFiveStar: true, url: "https://maps.app.goo.gl/wYaHd6zvuGwhLrSaA" },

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
        kind: "single",
        id: "floor",
        field: "flooring_type",
        question: "What kind of floor do you want?",
        note: "Tap your favorite. Brian brings samples of it.",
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
      {
        kind: "zip",
        id: "zip",
        field: "zip",
        question: "What's the ZIP code of the home?",
        note: "We'll check that Brian measures in your area.",
        inArea: "Good news. Brian measures in {town}.",
        inAreaFallback: "Good news. Brian measures in your area.",
        zipTowns: ZIP_TOWNS,
        outOfArea: {
          title: "We're not in your area yet.",
          body: "Brian installs in Cincinnati and the towns around it: Blue Ash, Mason, West Chester, Loveland, Milford, Anderson, Montgomery, Fairfield, Lebanon, Florence, Covington and nearby.",
          backLabel: "Try another ZIP",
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

  // One "Our work" section (Jonathan, Dec 9, 2026): the before/afters on top,
  // then every job photo. All are Brian's own jobs (his iCloud photos, texts and
  // Google profile), the same jobs as his project clips.
  work: {
    title: "Our work",
    featured: [
      { src: `${IMG}/ba-refinish-1.jpg`, alt: "Before and after: a worn, scratched oak floor on the left, the same floor refinished to a deep gloss on the right", caption: "Worn oak, sanded and refinished", w: 1200, h: 800 },
      { src: `${IMG}/ba-refinish-2.jpg`, alt: "Before and after: a faded hardwood floor on the left, the same room with a rich dark finish on the right", caption: "Faded hardwood, brought back with a new stain", w: 1341, h: 1341 },
    ],
    // 10 photos so the grid fills evenly: 5 across on desktop, 2 on phones.
    // job-room.jpg (500px, too soft) is left out.
    photos: [
      { src: `${IMG}/job-kitchen-oak.jpg`, alt: "Dark oak hardwood floor running from a hall into a white kitchen", w: 1050, h: 1400 },
      { src: `${IMG}/job-herringbone.jpg`, alt: "Hardwood floor laid in a herringbone pattern", w: 1050, h: 1400 },
      { src: `${IMG}/job-stairs-iron.jpg`, alt: "Hardwood stair treads with white risers and an iron railing", w: 1050, h: 1400 },
      { src: `${IMG}/job-inlay.jpg`, alt: "Light hardwood floor with a dark border inlay around a bay window", w: 1060, h: 1413 },
      { src: `${IMG}/job-living-refinished.jpg`, alt: "Glossy refinished oak floor in a living room with a brick fireplace", w: 1050, h: 1400 },
      { src: `${IMG}/job-stairs.jpg`, alt: "Oak winder stair treads with white risers", w: 1070, h: 1427 },
      { src: `${IMG}/job-bedroom-hardwood.jpg`, alt: "Dark stained hardwood floor in a bedroom", w: 1400, h: 1050 },
      { src: `${IMG}/job-wide-plank.jpg`, alt: "Light wide-plank floor in an empty room", w: 1050, h: 1400 },
      { src: `${IMG}/job-carpet-stairs.jpg`, alt: "Gray carpet fitted on a staircase with black railings", w: 1050, h: 1400 },
      { src: `${IMG}/mid-refinish.jpg`, alt: "A hardwood floor mid-job: bare sanded oak in front and dark stained floor behind", w: 1050, h: 1400 },
    ],
  },
  // Removed from the page Dec 9, 2026 (Jonathan): the showroom block, the
  // comparison, "Every install includes" with financing, and the owner block.
  // The page is now: headline + quiz, trust badges + Google reviews, our work,
  // more reviews, FAQ. Financing is still answered in the FAQ.
  samples: null,
  afterOptIn: {
    steps: [
      { title: "A text in under a minute", body: "Two real times for your measure. Pick one, done. No phone tag." },
      { title: "Brian comes to you", body: "About an hour. He measures, checks the subfloor and brings samples to see in your own light." },
      { title: "One written quote", body: "Everything spelled out before any work starts. No pressure to sign on the spot." },
    ],
  },
  comparison: null,
  included: null,
  financing: null,
  reviews: {
    title: "What our customers say",
    bandCount: 4,
    items: [
      {
        quote: "Brian is extremely knowledgeable and efficient. He takes pride in his work and will ensure your needs are met!",
        name: "Jacey R.",
        date: "December 2025",
        tag: null,
      },
      {
        quote: "They were great and made sure I was 100% satisfied with their work before they left. I would absolutely recommend them again",
        name: "Jody M.",
        date: "November 2026",
        tag: null,
      },
      {
        quote: "Brian and Superior Flooring did an excellent job installing both tiles and carpet in our basement.",
        name: "Dan M.",
        date: "May 2026",
        tag: "Tile and carpet, basement",
      },
      {
        quote:
          "Thank you, Superior Floor Care, for refinishing my hard wood floors. They look better now than they did when I moved in! Simply gorgeous! Polite and professional team members. I highly recommend them and will use for any of my future needs.",
        name: "Colleen F.",
        date: "March 2026",
        tag: "Hardwood refinishing",
      },
      {
        quote:
          "We were looking to replace some of our wood flooring. We met with several flooring companies and the experience was let's say eye opening. Our cousin told us about Superior Floor Care, the owner Brian came out and the experience it was night and day. We got exactly what we wanted with the price that was within our budget. The installation went without any issues. We would highly recommend Superior Floor Care without hesitation.",
        name: "Paul S.",
        date: "November 2026",
        tag: "Wood flooring",
      },
      {
        quote:
          "Brian is the best. I've used him on more jobs than I can count over the past 25 years (probably more than 50). I've used him for hardwood floor installs, sanding, vinyl plank, and carpet installation. I've been happy with all jobs. Not all jobs go perfect but Brian has a ton of experience and can solve all flooring issues that may come up. He is a good person and someone you would definitely want to do business with.",
        name: "Nate F.",
        date: "February 2026",
        tag: "Hardwood, vinyl plank, carpet",
      },
      {
        quote:
          "We have used superior floor Care for 3 separate installations and they have been professional, courteous and did a beautiful job each time. They were willing to work around our schedule and even did the installation over a holiday week to ensure the work was completed on time. We trust superior Floor care so much that we left them our house while we went on vacation!",
        name: "Kellie M.",
        date: "January 2026",
        tag: "3 installations",
      },
      {
        quote:
          "Superior Floor Care is truly top-notch. The floors he did for me look amazing, and I\u2019ve personally seen the beautiful work he\u2019s done for others as well. Everything was done on time, with great care and craftsmanship. He is friendly, honest, and very thorough, making sure every detail was right before finishing.",
        name: "Misti L.",
        date: "January 2026",
        tag: null,
      },
      // His 9th Google review: 5 stars, no written text (Google, Dec 12, 2025).
      {
        quote: null,
        name: "Geoff R.",
        date: "December 2025",
        tag: null,
      },
    ],
  },
  owner: null,
  faq: [
    { q: "Is the measure really free?", a: "Yes. No cost and no obligation. Brian measures, checks the subfloor, shows you samples and leaves you one written quote. It takes about an hour, on a weekday, and is booked at least 2 days ahead." },
    { q: "What will my floors cost?", a: "It depends on the floor you pick, the size of the area and the shape your subfloor is in. That's why Brian measures first: you get one written number instead of a guess." },
    { q: "Can I pay monthly?", a: "Yes. Financing is available through Enhancify, including 0% APR promotional offers. It's subject to credit approval. Ask about it at your measure." },
    { q: "How long until my floors go in?", a: "Most installs start within 2 to 3 weeks of signing. Brian gives you the date with the quote." },
    { q: "What happens to my old floor?", a: "We tear it out and haul it away. On projects over 500\u00a0sq\u00a0ft that's free, along with 10% off your new floors." },
    { q: "What if my subfloor has problems?", a: "Brian checks it at every measure. Anything that needs fixing is fixed before the new floor goes down, and it's in the quote." },
    { q: "Is there a warranty?", a: "Every install has a lifetime warranty on our workmanship. Superior Floor Care is licensed and insured." },
    { q: "Which towns do you serve?", a: "Cincinnati, Blue Ash, Mason, West Chester, Loveland, Milford, Anderson, Evendale, Fairfield, Wyoming, Hyde Park, Mariemont, Madeira, Montgomery, Sharonville, Norwood, White Oak, Colerain, Lebanon, and Florence and Covington in Kentucky." },
  ],
  closing: {
    title: "Thirty seconds to your free measure",
    body: "10% off and free tear-out on projects over 500\u00a0sq\u00a0ft.",
    button: "See my measure times",
  },
  thanks: {
    title: "Check your phone",
    body: "Mia, Superior Floor Care's AI assistant, is texting you now with two times for Brian's free measure.",
    fallback: "No text within 5 minutes? Call or text Brian at",
  },
}
