import Image from "next/image"
import type { FunnelConfig } from "@/lib/funnels"
import { funnelDisplay } from "@/app/f/fonts"
import { EstimatorQuiz } from "./EstimatorQuiz"
import { FunnelPixel } from "./FunnelPixel"
import { PlankFloor } from "./PlankFloor"
import { StickyQuizBar } from "./StickyQuizBar"
import "./funnel.css"

// Section order (Jonathan, Dec 9, 2026): offer headline + quiz above the
// fold, then the trust badges and the Google rating band, the client's work
// (before/afters + job photos in one section), the rest of the reviews and the
// FAQ. The showroom, comparison, what's-included/financing and owner blocks
// still exist for clients who want them, but render only when their config
// isn't null. Blocks whose facts the client hasn't given us don't render.
//
// Never on this page: a "what happens after you tap" / "how it works" block.
// The next steps belong on the thank-you page, after the opt-in (Jonathan,
// Dec 6, 2026). They live in config.afterOptIn and only ThanksView reads them.

export function FunnelPage({ funnel, serviceZips }: { funnel: FunnelConfig; serviceZips: string[] }) {
  const f = funnel
  return (
    <div className={`${funnelDisplay.variable} funnel-root`}>
      <FunnelPixel pixelId={f.metaPixelId} />
      {/* ── Above the fold ─────────────────────────────────────────── */}
      <header className="funnel-grain funnel-dark relative overflow-hidden bg-[var(--walnut)] text-white">
        <Image
          src={f.hero.image}
          alt=""
          fill
          priority
          sizes="100vw"
          className="-z-20 object-cover object-[50%_40%] opacity-45"
        />
        <div
          aria-hidden
          className="absolute inset-0 -z-10"
          style={{ background: "linear-gradient(180deg, rgba(31,21,14,0.55) 0%, rgba(31,21,14,0.82) 45%, rgba(31,21,14,0.97) 100%)" }}
        />
        <div className="mx-auto flex min-h-[100svh] max-w-[680px] flex-col px-4 pb-8 pt-4 sm:px-6 sm:pb-14 sm:pt-6">
          <div className="flex justify-center">
            <Image src={f.logo.src} alt={f.logo.alt} width={f.logo.width} height={f.logo.height} className="h-[46px] w-auto sm:h-[54px]" priority />
          </div>
          <div className="flex flex-1 flex-col justify-center">
          {f.hero.banner ? <p className="mt-4 text-center text-[14px] font-semibold text-[var(--gold)]">{f.hero.banner}</p> : null}
          <h1 className="funnel-display mt-4 text-balance text-center text-[34px] font-bold leading-[1.1] tracking-[-0.015em] sm:-mx-24 sm:mt-8 sm:text-[58px]">
            <span className="mb-2 block text-[22px] leading-[1.2] tracking-normal sm:mb-3 sm:text-[32px]">{f.hero.headline[0]}</span>
            <span className="block text-[var(--gold)]">{f.hero.headline[1]}</span>
          </h1>
          <p className="mx-auto mt-3 max-w-[520px] text-balance text-center text-[16px] leading-snug text-white/85 sm:mt-4 sm:text-[18px]">
            {f.hero.subline}
          </p>
          <div className="mt-5 sm:mt-7">
            <EstimatorQuiz funnel={f} serviceZips={serviceZips} />
          </div>
          </div>
        </div>
      </header>

      <main>
        {/* ── Trust badges + Google rating band, right under the quiz ── */}
        {f.rating ? (
          <ReviewBand funnel={f} />
        ) : f.trust.length ? (
          <section className="border-b border-[var(--chalk)] bg-[var(--oak-tint)]">
            <div className="mx-auto max-w-[1120px] px-4 py-8 sm:px-6">
              <TrustStrip items={f.trust} />
            </div>
          </section>
        ) : null}

        {/* ── Our work: before/afters on top, then every job photo ───── */}
        {f.work ? (
          <section className="mx-auto max-w-[1120px] px-4 pt-14 sm:px-6 sm:pt-20">
            <h2 className={H2}>{f.work.title}</h2>
            {f.work.featured.length ? (
              <div className="mt-6 grid gap-3 sm:flex sm:gap-4">
                {f.work.featured.map((it) => (
                  <figure key={it.src} className="min-w-0" style={{ flex: `${it.w / it.h} 1 0%` }}>
                    <div className="relative overflow-hidden rounded-[8px] bg-[var(--oak-tint)]" style={{ aspectRatio: `${it.w} / ${it.h}` }}>
                      <Image src={it.src} alt={it.alt} fill sizes="(min-width: 640px) 560px, 100vw" className="object-cover" />
                    </div>
                  </figure>
                ))}
              </div>
            ) : null}
            <div className="mt-3 grid grid-cols-2 gap-3 sm:mt-4 sm:grid-cols-5 sm:gap-4">
              {f.work.photos.map((p) => (
                <div key={p.src} className="relative aspect-[3/4] overflow-hidden rounded-[8px] bg-[var(--oak-tint)]">
                  <Image src={p.src} alt={p.alt} fill sizes="(min-width: 640px) 216px, 50vw" className="object-cover" />
                </div>
              ))}
            </div>
            <QuizButton label={f.closing.button} />
          </section>
        ) : null}

        {/* ── The showroom comes to you ─────────────────────────────── */}
        {f.samples ? (
          <section className="mx-auto max-w-[1120px] px-4 pt-16 sm:px-6 sm:pt-24">
            <div className="grid items-center gap-8 md:grid-cols-[1fr_1.05fr] md:gap-14">
              <div>
                <h2 className={H2}>{f.samples.title}</h2>
                <p className="mt-4 text-[17px] leading-relaxed text-[var(--ink-2)]">{f.samples.body}</p>
                <p className="mt-5 text-[14px] font-semibold text-[var(--ink-2)]">{f.samples.brandsLabel}</p>
                <ul className="mt-2 flex flex-wrap gap-2">
                  {f.samples.brands.map((b) => (
                    <li key={b} className="rounded-[6px] bg-[var(--oak-tint)] px-3 py-1.5 text-[15px] font-medium">
                      {b}
                    </li>
                  ))}
                </ul>
                <QuizButton label={f.closing.button} tight />
              </div>
              <div className="grid grid-cols-2 gap-3 sm:gap-4">
                {f.samples.photos.map((p) => (
                  <figure key={p.src}>
                    <div className="relative aspect-[3/4] overflow-hidden rounded-[8px] bg-[var(--oak-tint)]">
                      <Image src={p.src} alt={p.alt} fill sizes="(min-width: 768px) 280px, 46vw" className="object-cover" />
                    </div>
                    <figcaption className="mt-2 text-[14px] leading-snug text-[var(--ink-2)]">{p.caption}</figcaption>
                  </figure>
                ))}
              </div>
            </div>
          </section>
        ) : null}

        {/* ── Comparison ────────────────────────────────────────────── */}
        {f.comparison ? (
        <section className="funnel-grain funnel-dark mt-16 bg-[var(--walnut)] text-white sm:mt-24">
          <div className="mx-auto max-w-[1120px] px-4 py-16 sm:px-6 sm:py-20">
            <h2 className={`${H2} max-w-[760px] text-balance`}>{f.comparison.title}</h2>
            <div role="table" aria-label={f.comparison.title} className="mt-8">
              <div role="row" className="hidden grid-cols-[180px_1fr_1fr] gap-6 pb-3 text-[14px] sm:grid">
                <span role="columnheader" />
                <span role="columnheader" className="text-white/60">{f.comparison!.left}</span>
                <span role="columnheader" className="font-semibold text-[var(--gold)]">{f.comparison!.right}</span>
              </div>
              {f.comparison.rows.map((r) => (
                <div
                  key={r.topic}
                  role="row"
                  className="grid grid-cols-2 gap-x-4 gap-y-1 border-t border-white/12 py-4 sm:grid-cols-[180px_1fr_1fr] sm:gap-6"
                >
                  <span role="rowheader" className="col-span-2 text-[13px] font-semibold text-white/60 sm:col-span-1 sm:text-[15px] sm:text-white/80">
                    {r.topic}
                  </span>
                  <span role="cell" className="text-[16px] text-white/60">
                    <span className="sr-only">{f.comparison!.left}: </span>
                    {r.left}
                  </span>
                  <span role="cell" className="text-[16px] font-semibold">
                    <span className="sr-only">{f.comparison!.right}: </span>
                    {r.right}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </section>
        ) : null}

        {/* ── What's included + financing ───────────────────────────── */}
        {f.included || f.financing ? (
        <section className="mx-auto max-w-[1120px] px-4 pt-16 sm:px-6 sm:pt-24">
          {f.included ? (
          <>
          <h2 className={H2}>{f.included.title}</h2>
          <ul className="mt-7 grid gap-x-10 gap-y-7 sm:grid-cols-2">
            {f.included.items.map((it) => (
              <li key={it.title} className="flex gap-4">
                <BoardMark className="mt-2 shrink-0 text-[var(--ochre)]" large />
                <div>
                  <h3 className="funnel-display text-[21px] font-bold leading-snug">{it.title}</h3>
                  <p className="mt-1 text-[16px] leading-relaxed text-[var(--ink-2)]">{it.body}</p>
                </div>
              </li>
            ))}
          </ul>
          </>
          ) : null}

          {f.financing ? (
            <div className="mt-12 rounded-[10px] bg-[var(--oak-tint)] p-6 sm:p-8">
              <div className="grid gap-6 md:grid-cols-[1.1fr_1fr] md:gap-12">
                <div>
                  <h3 className="funnel-display text-[26px] font-bold leading-tight sm:text-[30px]">{f.financing.headline}</h3>
                  <p className="mt-2 text-[16px] leading-relaxed text-[var(--ink-2)]">{f.financing.body}</p>
                </div>
                <ul className="grid content-center gap-3">
                  {f.financing.points.map((pt) => (
                    <li key={pt} className="flex items-start gap-3 text-[16px] font-semibold">
                      <BoardMark className="mt-[6px] shrink-0 text-[var(--ochre)]" />
                      {pt}
                    </li>
                  ))}
                </ul>
              </div>
              <p className="mt-5 text-[13px] leading-relaxed text-[var(--ink-2)]">{f.financing.footnote}</p>
            </div>
          ) : null}
          <QuizButton label={f.closing.button} />
        </section>
        ) : null}

        {/* ── Reviews ───────────────────────────────────────────────── */}
        {f.reviews ? (
          <section className="mx-auto max-w-[1120px] px-4 pt-16 sm:px-6 sm:pt-24">
            <h2 className={H2}>{f.reviews.title}</h2>
            <div className="-mx-4 mt-7 flex snap-x snap-mandatory items-start gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:block sm:columns-2 sm:gap-5 sm:overflow-visible sm:px-0 lg:columns-3">
              {f.reviews.items.slice(f.rating ? f.reviews.bandCount : 0).map((r) => (
                <figure
                  key={r.name + r.date}
                  className="w-[84%] shrink-0 snap-start break-inside-avoid rounded-[10px] bg-[var(--oak-tint)] p-5 sm:mb-5 sm:w-auto sm:p-6"
                >
                  <Stars className="text-[var(--ochre)]" />
                  {r.quote ? (
                    <blockquote className="mt-3 text-[16px] leading-relaxed">{r.quote}</blockquote>
                  ) : (
                    <p className="mt-3 text-[16px] leading-relaxed text-[var(--ink-2)]">Left a 5-star rating{f.rating ? ` on ${f.rating.source}` : ""}.</p>
                  )}
                  <figcaption className="mt-4 text-[14px] text-[var(--ink-2)]">
                    <span className="block text-[15px] font-semibold text-[var(--ink)]">{r.name}</span>
                    {f.rating ? <GoogleG className="mr-1.5 inline-block align-[-2px]" size={13} /> : null}
                    {f.rating ? `${f.rating.source} review · ` : ""}
                    {r.date}
                    {r.tag ? <span className="block">{r.tag}</span> : null}
                  </figcaption>
                </figure>
              ))}
            </div>
          </section>
        ) : null}

        {/* ── Owner ─────────────────────────────────────────────────── */}
        {f.owner ? (
        <section className="mx-auto max-w-[1120px] px-4 pt-16 sm:px-6 sm:pt-24">
          <div className="grid items-center gap-8 md:grid-cols-[1.1fr_1fr] md:gap-14">
            <figure>
              <div className="relative aspect-[4/3] overflow-hidden rounded-[10px] bg-[var(--oak-tint)]">
                {f.owner.videoUrl ? (
                  <video src={f.owner.videoUrl} controls playsInline preload="metadata" className="h-full w-full object-cover" />
                ) : (
                  <Image src={f.owner.image} alt={f.owner.imageAlt} fill sizes="(min-width: 768px) 560px, 100vw" className="object-cover" />
                )}
              </div>
              {f.owner.imageCaption && !f.owner.videoUrl ? (
                <figcaption className="mt-2 text-[14px] text-[var(--ink-2)]">{f.owner.imageCaption}</figcaption>
              ) : null}
            </figure>
            <div>
              <h2 className={H2}>{f.owner.title}</h2>
              <p className="mt-4 text-[17px] leading-relaxed text-[var(--ink-2)]">{f.owner.body}</p>
              <ul className="mt-5 grid gap-2.5">
                {f.owner.facts.map((t) => (
                  <li key={t} className="flex items-start gap-3 text-[16px] font-medium">
                    <BoardMark className="mt-[6px] shrink-0 text-[var(--ochre)]" />
                    {t}
                  </li>
                ))}
              </ul>
              <QuizButton label={f.closing.button} tight />
            </div>
          </div>
        </section>
        ) : null}

        {/* ── FAQ ───────────────────────────────────────────────────── */}
        <section className="mx-auto max-w-[1120px] px-4 pb-16 pt-16 sm:px-6 sm:pb-24 sm:pt-24">
          <div className="max-w-[820px]">
          <h2 className={H2}>Questions homeowners ask</h2>
          <div className="mt-6">
            {f.faq.map((q) => (
              <details key={q.q} className="funnel-faq border-b border-[var(--chalk)]">
                <summary className="flex items-center justify-between gap-4 py-4 text-[18px] font-semibold">
                  {q.q}
                  <svg className="funnel-faq-mark shrink-0" width="16" height="16" viewBox="0 0 16 16" aria-hidden>
                    <path d="M8 2v12M2 8h12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                  </svg>
                </summary>
                <p className="pb-5 pr-8 text-[16px] leading-relaxed text-[var(--ink-2)]">{q.a}</p>
              </details>
            ))}
          </div>
          </div>
        </section>
      </main>

      {/* ── Closing + footer ─────────────────────────────────────────── */}
      <footer className="funnel-grain funnel-dark bg-[var(--walnut)] text-white">
        <div className="mx-auto max-w-[680px] px-4 pb-10 pt-16 text-center sm:px-6 sm:pt-20">
          <div className="mx-auto max-w-[360px]">
            <PlankFloor progress={1} tone="dark" label="A finished floor" />
          </div>
          <h2 className="funnel-display mt-8 text-balance text-[32px] font-bold leading-tight sm:text-[44px]">{f.closing.title}</h2>
          <p className="mt-3 text-[17px] text-white/80">{f.closing.body}</p>
          <a
            id="funnel-closing"
            href="#quiz"
            className="funnel-cta mt-7 inline-flex h-[56px] items-center gap-2.5 rounded-[6px] bg-white px-7 text-[17px] font-semibold text-[var(--ink)] hover:bg-[var(--gold)]"
          >
            {f.closing.button}
            <UpRight />
          </a>
        </div>
        <div className="mx-auto max-w-[1120px] px-4 pb-24 pt-6 sm:px-6 sm:pb-10">
          <div className="flex flex-col items-center gap-2 border-t border-white/12 pt-8 text-center text-[14px] text-white/65">
            <Image src={f.logo.src} alt={f.logo.alt} width={f.logo.width} height={f.logo.height} className="h-[38px] w-auto" />
            <p className="mt-2">{f.address}</p>
            <p>
              <a href={f.phoneHref} className="font-semibold text-white hover:text-[var(--gold)]">
                {f.phoneDisplay}
              </a>
            </p>
            <p className="mt-2">
              <a href={`/legal/${f.companyId}/privacy`} className="hover:text-white">Privacy</a>
              {"  ·  "}
              <a href={`/legal/${f.companyId}/terms`} className="hover:text-white">Terms</a>
            </p>
          </div>
        </div>
      </footer>
      <StickyQuizBar label={f.closing.button} note={f.hero.quizNote} />
    </div>
  )
}

const H2 = "funnel-display text-[30px] font-bold leading-tight sm:text-[40px]"

function QuizButton({ label, tight = false }: { label: string; tight?: boolean }) {
  return (
    <a
      href="#quiz"
      className={`funnel-cta ${tight ? "mt-7" : "mt-10"} inline-flex h-[56px] items-center gap-2.5 rounded-[6px] bg-[var(--ink)] px-7 text-[17px] font-semibold text-white hover:bg-[#3a281c]`}
    >
      {label}
      <UpRight />
    </a>
  )
}

// The rating band (whiteboard block 4 "trust strip touching the quiz" and block
// 10 "reviews"): the Google rating big and clean, then real 5-star reviews,
// word for word, with a link to every review on Google.
function ReviewBand({ funnel: f }: { funnel: FunnelConfig }) {
  const r = f.rating!
  const band = f.reviews ? f.reviews.items.slice(0, f.reviews.bandCount) : []
  return (
    <section aria-label={`${r.score} stars on ${r.source}`} className="border-b border-[var(--chalk)] bg-[var(--oak-tint)]">
      <div className="mx-auto max-w-[1120px] px-4 pb-10 pt-9 sm:px-6 sm:pb-12 sm:pt-11">
        {f.trust.length ? <TrustStrip items={f.trust} className="mb-7 sm:mb-8" /> : null}
        <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-3 text-center sm:justify-start sm:text-left">
          <div className="flex items-center gap-3 rounded-[12px] bg-white px-4 py-3 shadow-[0_1px_3px_rgba(36,24,17,0.12)]">
            <GoogleG size={30} />
            <div className="text-left">
              <div className="flex items-center gap-2">
                <span className="text-[24px] font-bold leading-none">{r.score}</span>
                <Stars className="text-[#FBBC04]" large />
              </div>
              <p className="mt-1 text-[13px] text-[var(--ink-2)]">
                {r.count} {r.source} reviews{r.allFiveStar ? " · all 5 stars" : ""}
              </p>
            </div>
          </div>
          {r.url ? (
            <a href={r.url} target="_blank" rel="noopener" className="text-[15px] font-semibold underline decoration-[var(--chalk)] underline-offset-4 hover:decoration-[var(--ink)]">
              Read them all on Google
            </a>
          ) : null}
        </div>

        {band.length ? (
          <div className="-mx-4 mt-6 flex snap-x snap-mandatory items-start gap-3 overflow-x-auto px-4 pb-1 sm:mx-0 sm:grid sm:items-stretch sm:grid-cols-2 sm:gap-4 sm:overflow-visible sm:px-0 lg:grid-cols-4">
            {band.map((rv) => (
              <figure key={rv.name + rv.date} className="flex w-[78%] shrink-0 snap-start flex-col rounded-[10px] bg-white p-5 shadow-[0_1px_3px_rgba(36,24,17,0.1)] sm:w-auto">
                <div className="flex items-center justify-between">
                  <Stars className="text-[#FBBC04]" />
                  <GoogleG size={16} />
                </div>
                <blockquote className="mt-3 flex-1 text-[15px] leading-relaxed">&ldquo;{rv.quote}&rdquo;</blockquote>
                <figcaption className="mt-4 text-[13px] text-[var(--ink-2)]">
                  <span className="font-semibold text-[var(--ink)]">{rv.name}</span> · {rv.date}
                </figcaption>
              </figure>
            ))}
          </div>
        ) : null}
      </div>
    </section>
  )
}

// The trust badges: one white strip, the client's checkable facts side by side
// with a mark each. Stacked icon-over-text on phones so all three fit one row.
function TrustStrip({ items, className = "" }: { items: FunnelConfig["trust"]; className?: string }) {
  return (
    <ul
      className={`grid divide-x divide-[var(--chalk)] rounded-[12px] bg-white py-4 shadow-[0_1px_3px_rgba(36,24,17,0.12)] sm:py-5 ${className}`}
      style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}
    >
      {items.map((t) => (
        <li key={t.text} className="flex flex-col items-center gap-2 px-2 text-center sm:flex-row sm:justify-center sm:gap-3 sm:px-4 sm:text-left">
          <TrustMark icon={t.icon} />
          <span className="text-balance text-[14px] font-semibold leading-tight sm:text-[16px]">{t.text}</span>
        </li>
      ))}
    </ul>
  )
}

function TrustMark({ icon }: { icon: FunnelConfig["trust"][number]["icon"] }) {
  const common = { width: 28, height: 28, viewBox: "0 0 28 28", "aria-hidden": true, className: "shrink-0 text-[var(--ochre)]" } as const
  if (icon === "shield")
    return (
      <svg {...common}>
        <path d="M14 3 5 6.5v6.3c0 5.6 3.8 10.3 9 12.2 5.2-1.9 9-6.6 9-12.2V6.5z" fill="currentColor" opacity="0.16" />
        <path d="M14 3 5 6.5v6.3c0 5.6 3.8 10.3 9 12.2 5.2-1.9 9-6.6 9-12.2V6.5z" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
        <path d="m9.8 14 3 3 5.6-6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    )
  if (icon === "warranty")
    return (
      <svg {...common}>
        <circle cx="14" cy="11" r="7.5" fill="currentColor" opacity="0.16" />
        <circle cx="14" cy="11" r="7.5" fill="none" stroke="currentColor" strokeWidth="2" />
        <path d="m10.4 17.4-1.9 8 5.5-2.6 5.5 2.6-1.9-8" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
        <path d="m11 11.2 2.1 2.1 4-4.3" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    )
  // "years": three offset boards, the page's own floor mark, drawn larger.
  return (
    <svg {...common}>
      <rect x="2" y="5" width="16" height="5" rx="1" fill="currentColor" />
      <rect x="9" y="11.5" width="17" height="5" rx="1" fill="currentColor" opacity="0.7" />
      <rect x="2" y="18" width="14" height="5" rx="1" fill="currentColor" opacity="0.45" />
    </svg>
  )
}

// Google's "G", in its own four colors, marking reviews that come from Google.
export function GoogleG({ size = 20, className = "" }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-label="Google" role="img" className={className}>
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  )
}

// Five stars, read once by screen readers.
export function Stars({ className = "", large = false }: { className?: string; large?: boolean }) {
  const s = large ? 20 : 15
  return (
    <span role="img" aria-label="5 out of 5 stars" className={`inline-flex gap-[2px] ${className}`}>
      {[0, 1, 2, 3, 4].map((i) => (
        <svg key={i} width={s} height={s} viewBox="0 0 20 20" aria-hidden>
          <path d="M10 1.6l2.6 5.4 5.9.8-4.3 4.1 1 5.9L10 15l-5.2 2.8 1-5.9L1.5 7.8l5.9-.8z" fill="currentColor" />
        </svg>
      ))}
    </span>
  )
}

// Up-and-out arrow, matched to the 2px rounded strokes used across the page.
function UpRight() {
  return (
    <svg className="funnel-cta-mark" width="14" height="14" viewBox="0 0 14 14" aria-hidden>
      <path d="M3.5 10.5 10.5 3.5M5 3.5h5.5V9" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

// The page's bullet: two offset boards, a tiny piece of floor.
function BoardMark({ className = "", large = false }: { className?: string; large?: boolean }) {
  const s = large ? 1.4 : 1
  return (
    <svg className={className} width={14 * s} height={10 * s} viewBox="0 0 14 10" aria-hidden>
      <rect x="0" y="0.5" width="9" height="4" rx="0.8" fill="currentColor" />
      <rect x="4" y="5.5" width="10" height="4" rx="0.8" fill="currentColor" opacity="0.6" />
    </svg>
  )
}

// Step markers: one, two, three boards down.
function StepBoards({ count }: { count: number }) {
  return (
    <div aria-hidden className="flex gap-[3px]">
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className="block h-[8px] w-[34px] rounded-[1.5px]"
          style={{ backgroundColor: i < count ? ["#B8834A", "#A87440", "#C39058"][i] : "transparent", boxShadow: i < count ? "none" : "inset 0 0 0 1px rgba(36,24,17,0.18)" }}
        />
      ))}
    </div>
  )
}
