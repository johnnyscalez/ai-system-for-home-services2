#!/usr/bin/env node
// Reads the first-party traffic we collect in public.site_events and prints a
// report: who landed, where they came from, and how far they got.
//
// Run: node --env-file=.env.local scripts/traffic-report.mjs [options]
//   --days=N            window length, default 7
//   --since=YYYY-MM-DD  explicit start instead of --days
//   --path=/book        restrict every section to one page
//   --include-bots      count rows flagged as crawlers
//   --include-internal  count rows from TRACKING_EXCLUDE_IPS
//
// Bots and our own machines are excluded by default. That is the whole point:
// Railway's edge logs count every scraper, and on 2026-11-04 they outnumbered
// the humans on /book roughly five to one.

const URL_BASE = process.env.NEXT_PUBLIC_SUPABASE_URL;
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!URL_BASE || !KEY) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.");
  console.error("Run with: node --env-file=.env.local scripts/traffic-report.mjs");
  process.exit(1);
}

const arg = (name, fallback) => {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
};
const flag = (name) => process.argv.includes(`--${name}`);

const days = Number(arg("days", 7));
const sinceArg = arg("since", null);
const since = sinceArg
  ? new Date(`${sinceArg}T00:00:00Z`)
  : new Date(Date.now() - days * 86400_000);
const onlyPath = arg("path", null);
const includeBots = flag("include-bots");
const includeInternal = flag("include-internal");

// ── fetch ───────────────────────────────────────────────────────────────────
async function fetchAll() {
  const rows = [];
  const PAGE = 1000;
  for (let from = 0; ; from += PAGE) {
    const qs = new URLSearchParams({
      select: "*",
      created_at: `gte.${since.toISOString()}`,
      order: "created_at.asc",
    });
    if (onlyPath) qs.set("path", `eq.${onlyPath}`);
    const res = await fetch(`${URL_BASE}/rest/v1/site_events?${qs}`, {
      headers: {
        apikey: KEY,
        Authorization: `Bearer ${KEY}`,
        Range: `${from}-${from + PAGE - 1}`,
      },
    });
    if (!res.ok) {
      const body = await res.text();
      if (res.status === 404 || body.includes("site_events")) {
        console.error(`\nCould not read public.site_events (HTTP ${res.status}).`);
        console.error(body.slice(0, 300));
        console.error("\nIf the table does not exist yet, run this in the Supabase SQL editor:");
        console.error("  supabase/migrations/20261105000000_site_events.sql\n");
        process.exit(1);
      }
      console.error(`HTTP ${res.status}: ${body.slice(0, 300)}`);
      process.exit(1);
    }
    const batch = await res.json();
    rows.push(...batch);
    if (batch.length < PAGE) break;
  }
  return rows;
}

// ── helpers ─────────────────────────────────────────────────────────────────
const pad = (s, n) => String(s).padEnd(n);
const rpad = (s, n) => String(s).padStart(n);
const pct = (n, d) => (d ? `${((100 * n) / d).toFixed(0)}%` : "—");

// visitor_id when storage worked, the hashed IP when it did not, so a blocked
// localStorage degrades to coarser grouping instead of inflating the count.
const who = (r) => r.visitor_id || (r.ip_hash ? `ip:${r.ip_hash}` : null);
const sess = (r) => r.session_id || (r.ip_hash ? `ip:${r.ip_hash}:${r.created_at.slice(0, 13)}` : null);

const uniq = (rows, fn) => new Set(rows.map(fn).filter(Boolean)).size;

function table(title, counts, { total = null, limit = 15 } = {}) {
  const entries = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, limit);
  console.log(`\n${title}`);
  console.log("─".repeat(62));
  if (!entries.length) {
    console.log("  (nothing)");
    return;
  }
  const w = Math.max(...entries.map(([k]) => String(k).length), 10);
  for (const [k, v] of entries) {
    const share = total ? `  ${rpad(pct(v, total), 4)}` : "";
    console.log(`  ${pad(k, w)}  ${rpad(v, 5)}${share}`);
  }
}

function tally(rows, fn) {
  const out = {};
  for (const r of rows) {
    const k = fn(r);
    if (k == null || k === "") continue;
    out[k] = (out[k] ?? 0) + 1;
  }
  return out;
}

// Sessions that reached each named stage, in order, so each line is a subset
// of the one above it rather than an independent count.
function funnel(title, rows, stages) {
  console.log(`\n${title}`);
  console.log("─".repeat(62));
  let first = null;
  for (const [label, test] of stages) {
    const n = uniq(rows.filter(test), sess);
    if (first === null) first = n;
    const bar = "█".repeat(first ? Math.round((28 * n) / first) : 0);
    console.log(`  ${pad(label, 26)} ${rpad(n, 5)}  ${rpad(pct(n, first), 4)}  ${bar}`);
  }
  if (!first) console.log("  (no sessions yet)");
}

// ── report ──────────────────────────────────────────────────────────────────
const all = await fetchAll();
const bots = all.filter((r) => r.is_bot).length;
const internal = all.filter((r) => r.is_internal).length;

let rows = all;
if (!includeBots) rows = rows.filter((r) => !r.is_bot);
if (!includeInternal) rows = rows.filter((r) => !r.is_internal);

const views = rows.filter((r) => r.event === "page_view");

console.log("\n" + "═".repeat(62));
console.log("  FIELDBUILT TRAFFIC");
console.log(`  ${since.toISOString().slice(0, 16).replace("T", " ")} UTC → now${onlyPath ? `   path: ${onlyPath}` : ""}`);
console.log("═".repeat(62));

if (!all.length) {
  console.log("\nNo events in this window yet.\n");
  process.exit(0);
}

console.log(`\n  Page views          ${views.length}`);
console.log(`  Unique visitors     ${uniq(views, who)}`);
console.log(`  Sessions            ${uniq(views, sess)}`);
console.log(`  Events of all kinds ${rows.length}`);
console.log(
  `  Excluded            ${bots} bot, ${internal} internal` +
    (includeBots || includeInternal ? "  (included by flag)" : "")
);

table("PAGES  (views)", tally(views, (r) => r.path), { total: views.length });

const visitorsByPath = {};
for (const path of new Set(views.map((r) => r.path))) {
  visitorsByPath[path] = uniq(views.filter((r) => r.path === path), who);
}
table("PAGES  (unique visitors)", visitorsByPath);

table(
  "SOURCE",
  tally(views, (r) => {
    if (r.utm_source) return `utm: ${r.utm_source}${r.utm_medium ? ` / ${r.utm_medium}` : ""}`;
    if (r.click_id) return "paid click (fbclid/gclid)";
    if (r.referrer) {
      try {
        return `ref: ${new URL(r.referrer).host}`;
      } catch {
        return "ref: (unparseable)";
      }
    }
    return "direct / unknown";
  }),
  { total: views.length }
);

table("CAMPAIGN", tally(views, (r) => r.utm_campaign));
table("DEVICE", tally(views, (r) => r.device), { total: views.length });
table("COUNTRY", tally(views, (r) => r.country), { total: views.length, limit: 10 });
table("BY DAY  (views)", tally(views, (r) => r.created_at.slice(0, 10)), { limit: 31 });

funnel("/book FUNNEL", rows, [
  ["Landed on /book", (r) => r.event === "page_view" && r.path === "/book"],
  ["Clicked a book CTA", (r) => r.event === "cta_click" && r.path === "/book"],
  ["Saw the calendar", (r) => r.event === "section_view" && r.value === "calendar"],
]);

// ── /optin quiz ─────────────────────────────────────────────────────────────
// Questions (2026-12-06): company type → team size → revenue → contact form →
// calendar. "Just me" or "Under $250K" ends the quiz on the spot.
const optin = rows.filter((r) => r.path === "/optin");
const isAnswer = (key) => (r) => r.event === "quiz_step" && r.step_key === key;
// The disqualifying answer itself counts too: quiz_disqualified events were
// dropped by /api/track until 2026-12-09, but the answers were stored.
const DQ_ANSWERS = { teamSize: "just-me", revenue: "under-250k" };
const isDq = (r) =>
  (r.event === "quiz_disqualified" && r.step_key !== "returning") ||
  (r.event === "quiz_step" && DQ_ANSWERS[r.step_key] === r.value);
const isLeadSubmit = (r) => r.event === "quiz_submit" && !r.step_key;
const isBooked = (r) => r.event === "quiz_submit" && r.step_key === "cal_booked";

const OPTIN_STAGES = [
  ["Landed on /optin", (r) => r.event === "page_view"],
  ["Saw the quiz", (r) => r.event === "section_view" && r.value === "quiz"],
  ["Q1 company type", isAnswer("companyType")],
  ["Q2 team size", isAnswer("teamSize")],
  ["Q3 revenue", isAnswer("revenue")],
  ["Reached contact form", isAnswer("contact_view")],
  ["Submitted contact info", isLeadSubmit],
  ["Picked a call time", isAnswer("cal_time_picked")],
  ["Booked the call", isBooked],
];
funnel("/optin QUIZ FUNNEL  (sessions)", optin, OPTIN_STAGES);

// Where each session stopped: the furthest stage it reached, or the question
// that disqualified it.
{
  const bySession = new Map();
  for (const r of optin) {
    const k = sess(r);
    if (!k) continue;
    if (!bySession.has(k)) bySession.set(k, []);
    bySession.get(k).push(r);
  }
  const stopped = {};
  for (const evs of bySession.values()) {
    if (evs.some((r) => r.event === "quiz_disqualified" && r.step_key === "returning")) {
      stopped["Returning, already disqualified"] = (stopped["Returning, already disqualified"] ?? 0) + 1;
      continue;
    }
    const dq = evs.find(isDq);
    if (dq) {
      const label = `Disqualified at ${dq.step_key === "teamSize" ? "Q2 team size" : dq.step_key === "revenue" ? "Q3 revenue" : dq.step_key}`;
      stopped[label] = (stopped[label] ?? 0) + 1;
      continue;
    }
    let last = null;
    for (const [label, test] of OPTIN_STAGES) if (evs.some(test)) last = label;
    if (!last) continue;
    const label = last === "Booked the call" ? "Booked (finished)" : `Left after: ${last}`;
    stopped[label] = (stopped[label] ?? 0) + 1;
  }
  const total = Object.values(stopped).reduce((a, b) => a + b, 0);
  table("/optin WHERE SESSIONS STOPPED", stopped, { total, limit: 20 });
}

{
  const answered = uniq(optin.filter((r) => r.event === "quiz_step" && ["companyType", "teamSize", "revenue"].includes(r.step_key)), sess);
  const dqSessions = optin.filter(isDq);
  const dq = uniq(dqSessions, sess);
  const returning = uniq(optin.filter((r) => r.event === "quiz_disqualified" && r.step_key === "returning"), sess);
  console.log("\n/optin QUALIFICATION");
  console.log("─".repeat(62));
  console.log(`  Started the quiz (any answer)    ${rpad(answered, 5)}`);
  console.log(`  Disqualified                     ${rpad(dq, 5)}  ${rpad(pct(dq, answered), 4)} of starters`);
  console.log(`  Returning visitors already DQ'd  ${rpad(returning, 5)}`);
  const reasons = tally(dqSessions, (r) => `${r.step_key}: ${r.value}`);
  if (Object.keys(reasons).length) table("/optin DISQUALIFIED BY ANSWER", reasons, { total: dqSessions.length });
}

for (const [key, title] of [["companyType", "Q1 company type"], ["teamSize", "Q2 team size"], ["revenue", "Q3 revenue"]]) {
  const picks = optin.filter(isAnswer(key));
  table(`/optin ANSWERS  ${title}`, tally(picks, (r) => r.value), { total: picks.length });
}
{
  const backs = optin.filter(isAnswer("back"));
  if (backs.length) {
    table("/optin BACK BUTTON  (from question #)", tally(backs, (r) => `from step ${Number(r.step) + 1}`), { total: backs.length });
  }
}

const ctas = tally(rows.filter((r) => r.event === "cta_click"), (r) => r.value);
table("CTA CLICKS", ctas);

console.log();
