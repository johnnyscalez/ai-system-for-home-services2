import Image from "next/image"
import type { FunnelConfig } from "@/lib/funnels"
import { erode } from "@/app/f/fonts"
import { EstimatorQuiz } from "./EstimatorQuiz"
import { PlankFloor } from "./PlankFloor"
import { StickyQuizBar } from "./StickyQuizBar"
import "./funnel.css"

// Section order follows the flooring playbook's funnel blueprint §3 and the
// whiteboard's 13 page blocks: offer headline + quiz + trust above the fold,
// then before/afters and real jobs, what happens next, the showroom that comes
// to you, the store comparison, what's included, financing, reviews, the owner
// and the FAQ, with the quiz button repeated every two or three sections.
// Each block answers one of the homeowner's four fears (price, hassle,
// distrust, putting it off). Blocks whose facts the client hasn't given us
// (rating, financing, reviews, before/afters) don't render.

export function FunnelPage({ funnel, serviceZips }: { funnel: FunnelConfig; serviceZips: string[] }) {
  const f = funnel
  return (
    <div className={`${erode.variable} funnel-root`}>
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
          <h1 className="funnel-display mt-4 text-center text-[31px] font-bold leading-[1.08] sm:mt-8 sm:text-[50px]">
            <span className="block">{f.hero.headline[0]}</span>
            <span className="block text-[var(--gold)]">{f.hero.headline[1]}</span>
          </h1>
          <p className="mx-auto mt-3 max-w-[520px] text-balance text-center text-[16px] leading-snug text-white/85 sm:mt-4 sm:text-[18px]">
            {f.hero.subline}
          </p>
          <div className="mt-5 sm:mt-7">
            <EstimatorQuiz funnel={f} serviceZips={serviceZips} />
          </div>
          {f.rating ? (
            <p className="mt-4 flex items-center justify-center gap-2 text-[14px] text-white/90 sm:text-[15px]">
              <Stars className="text-[var(--gold)]" />
              <span>
                <span className="font-semibold text-white">{f.rating.score}</span> on {f.rating.source} · {f.rating.count} reviews
              </span>
            </p>
          ) : null}
          <ul className="mt-3 flex flex-wrap justify-center gap-x-5 gap-y-2 text-[13px] leading-snug text-white/85 sm:gap-x-7 sm:text-[14px]">
            {f.trust.map((t) => (
              <li key={t} className="flex items-start gap-2 whitespace-nowrap">
                <BoardMark className="mt-[4px] shrink-0 text-[var(--gold)]" />
                {t}
              </li>
            ))}
          </ul>
          </div>
        </div>
      </header>

      <main>
        {/* ── Before and after ──────────────────────────────────────── */}
        {f.beforeAfter ? (
          <section className="mx-auto max-w-[1120px] px-4 pt-16 sm:px-6 sm:pt-24">
            <h2 className={H2}>{f.beforeAfter.title}</h2>
            <p className="mt-2 max-w-[560px] text-[17px] leading-relaxed text-[var(--ink-2)]">{f.beforeAfter.intro}</p>
            <div className="mt-6 grid gap-5 sm:flex sm:gap-5">
              {f.beforeAfter.items.map((it) => (
                <figure key={it.src} className="min-w-0" style={{ flex: `${it.w / it.h} 1 0%` }}>
                  <div className="relative overflow-hidden rounded-[8px] bg-[var(--oak-tint)]" style={{ aspectRatio: `${it.w} / ${it.h}` }}>
                    <Image src={it.src} alt={it.alt} fill sizes="(min-width: 640px) 560px, 100vw" className="object-cover" />
                  </div>
                  <figcaption className="mt-2 text-[15px] text-[var(--ink-2)]">{it.caption}</figcaption>
                </figure>
              ))}
            </div>
          </section>
        ) : null}

        {/* ── Real jobs ─────────────────────────────────────────────── */}
        {f.jobs ? (
          <section className="mx-auto max-w-[1120px] px-4 pt-14 sm:px-6 sm:pt-20">
            <h2 className={H2}>{f.jobs.title}</h2>
            <div className="-mx-4 mt-6 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:grid-cols-4 sm:gap-x-4 sm:gap-y-7 sm:overflow-visible sm:px-0">
              {f.jobs.photos.map((p) => (
                <figure key={p.src} className="w-[68%] shrink-0 snap-start sm:w-auto">
                  <div className="relative aspect-[3/4] overflow-hidden rounded-[8px] bg-[var(--oak-tint)]">
                    <Image src={p.src} alt={p.alt} fill sizes="(min-width: 640px) 270px, 68vw" className="object-cover" />
                  </div>
                  <figcaption className="mt-2 text-[15px] leading-snug text-[var(--ink-2)]">{p.caption}</figcaption>
                </figure>
              ))}
            </div>
            <QuizButton label={f.closing.button} />
          </section>
        ) : null}

        {/* ── What happens next ─────────────────────────────────────── */}
        <section className="mx-auto max-w-[1120px] px-4 pt-16 sm:px-6 sm:pt-24">
          <h2 className={H2}>{f.next.title}</h2>
          <div className="mt-7 grid gap-8 lg:grid-cols-[minmax(0,420px)_1fr] lg:gap-14">
            <div className="rounded-[10px] bg-[var(--oak-tint)] p-5 sm:p-6">
              <p className="text-[13px] font-semibold text-[var(--ink-2)]">{f.next.exampleLabel}</p>
              <p className="mt-1 text-[13px] text-[var(--ink-2)]">{f.businessName}</p>
              <p className="mt-3 max-w-[340px] rounded-[16px] rounded-bl-[4px] bg-white px-4 py-3 text-[16px] leading-snug shadow-[0_1px_2px_rgba(36,24,17,0.12)]">
                {f.next.exampleText}
              </p>
            </div>
            <ol className="grid content-start gap-7 sm:grid-cols-3 sm:gap-6">
              {f.next.steps.map((s, i) => (
                <li key={s.title}>
                  <StepBoards count={i + 1} />
                  <h3 className="funnel-display mt-3 text-[21px] font-bold leading-snug">{s.title}</h3>
                  <p className="mt-1.5 text-[16px] leading-relaxed text-[var(--ink-2)]">{s.body}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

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
        <section className="funnel-grain funnel-dark mt-16 bg-[var(--walnut)] text-white sm:mt-24">
          <div className="mx-auto max-w-[1120px] px-4 py-16 sm:px-6 sm:py-20">
            <h2 className={`${H2} max-w-[760px] text-balance`}>{f.comparison.title}</h2>
            <div role="table" aria-label={f.comparison.title} className="mt-8">
              <div role="row" className="hidden grid-cols-[180px_1fr_1fr] gap-6 pb-3 text-[14px] sm:grid">
                <span role="columnheader" />
                <span role="columnheader" className="text-white/60">{f.comparison.left}</span>
                <span role="columnheader" className="font-semibold text-[var(--gold)]">{f.comparison.right}</span>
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
                    <span className="sr-only">{f.comparison.left}: </span>
                    {r.left}
                  </span>
                  <span role="cell" className="text-[16px] font-semibold">
                    <span className="sr-only">{f.comparison.right}: </span>
                    {r.right}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* ── What's included + financing ───────────────────────────── */}
        <section className="mx-auto max-w-[1120px] px-4 pt-16 sm:px-6 sm:pt-24">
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

        {/* ── Reviews ───────────────────────────────────────────────── */}
        {f.reviews ? (
          <section className="mx-auto max-w-[1120px] px-4 pt-16 sm:px-6 sm:pt-24">
            <h2 className={H2}>{f.reviews.title}</h2>
            {f.rating ? (
              <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1">
                <span className="funnel-display text-[44px] font-bold leading-none">{f.rating.score}</span>
                <div>
                  <Stars className="text-[var(--ochre)]" large />
                  <p className="mt-1 text-[15px] text-[var(--ink-2)]">
                    {f.rating.count} {f.rating.source} reviews{f.rating.allFiveStar ? ", every one 5 stars" : ""}
                  </p>
                </div>
              </div>
            ) : null}
            <div className="-mx-4 mt-7 flex snap-x snap-mandatory items-start gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:block sm:columns-2 sm:gap-5 sm:overflow-visible sm:px-0 lg:columns-3">
              {f.reviews.items.map((r) => (
                <figure
                  key={r.name + r.date}
                  className="w-[84%] shrink-0 snap-start break-inside-avoid rounded-[10px] bg-[var(--oak-tint)] p-5 sm:mb-5 sm:w-auto sm:p-6"
                >
                  <Stars className="text-[var(--ochre)]" />
                  <blockquote className="mt-3 text-[16px] leading-relaxed">{r.quote}</blockquote>
                  <figcaption className="mt-4 text-[14px] text-[var(--ink-2)]">
                    <span className="block text-[15px] font-semibold text-[var(--ink)]">{r.name}</span>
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
              <a href={`/legal/${f.companyId}/terms`} className="hover:text-white">Messaging terms</a>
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
