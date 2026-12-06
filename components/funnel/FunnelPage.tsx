import Image from "next/image"
import type { FunnelConfig } from "@/lib/funnels"
import { erode } from "@/app/f/fonts"
import { EstimatorQuiz } from "./EstimatorQuiz"
import { PlankFloor } from "./PlankFloor"
import { StickyQuizBar } from "./StickyQuizBar"
import "./funnel.css"

// Section order follows the flooring playbook's funnel blueprint §3:
// offer headline + quiz + trust above the fold, then real jobs, what happens
// next, the comparison, what's included, financing, review, owner, FAQ, with
// the quiz button repeated every two or three sections. Sections whose facts
// the client hasn't given us (financing, rating) don't render.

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
          <ul className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2.5 text-[13px] leading-snug text-white/85 sm:gap-x-8 sm:text-[14px] lg:-mx-32 lg:flex lg:justify-center lg:gap-x-6">
            {f.trust.map((t) => (
              <li key={t} className="flex items-start gap-2 lg:whitespace-nowrap">
                <BoardMark className="mt-[4px] shrink-0 text-[var(--gold)]" />
                {t}
              </li>
            ))}
          </ul>
          </div>
        </div>
      </header>

      <main>
        {/* ── Real jobs ─────────────────────────────────────────────── */}
        {f.jobs ? (
          <section className="mx-auto max-w-[1120px] px-4 pt-16 sm:px-6 sm:pt-24">
            <h2 className="funnel-display text-[30px] font-bold leading-tight sm:text-[40px]">{f.jobs.title}</h2>
            <div className="-mx-4 mt-6 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:grid-cols-3 sm:gap-5 sm:overflow-visible sm:px-0">
              {f.jobs.photos.map((p) => (
                <figure key={p.src} className="w-[76%] shrink-0 snap-start sm:w-auto">
                  <div className="relative aspect-[3/4] overflow-hidden rounded-[8px] bg-[var(--oak-tint)]">
                    <Image src={p.src} alt={p.alt} fill sizes="(min-width: 640px) 360px, 76vw" className="object-cover" />
                  </div>
                  <figcaption className="mt-2 text-[15px] text-[var(--ink-2)]">{p.caption}</figcaption>
                </figure>
              ))}
            </div>
          </section>
        ) : null}

        {/* ── What happens next ─────────────────────────────────────── */}
        <section className="mx-auto max-w-[1120px] px-4 pt-16 sm:px-6 sm:pt-24">
          <h2 className="funnel-display text-[30px] font-bold leading-tight sm:text-[40px]">{f.next.title}</h2>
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
          <QuizButton label={f.closing.button} />
        </section>

        {/* ── Comparison ────────────────────────────────────────────── */}
        <section className="funnel-grain funnel-dark mt-16 bg-[var(--walnut)] text-white sm:mt-24">
          <div className="mx-auto max-w-[1120px] px-4 py-16 sm:px-6 sm:py-20">
            <h2 className="funnel-display max-w-[760px] text-balance text-[30px] font-bold leading-tight sm:text-[40px]">{f.comparison.title}</h2>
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

        {/* ── What's included ───────────────────────────────────────── */}
        <section className="mx-auto max-w-[1120px] px-4 pt-16 sm:px-6 sm:pt-24">
          <h2 className="funnel-display text-[30px] font-bold leading-tight sm:text-[40px]">{f.included.title}</h2>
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
            <div className="mt-12 rounded-[10px] bg-[var(--oak-tint)] p-6">
              <h3 className="funnel-display text-[24px] font-bold">{f.financing.headline}</h3>
              <p className="mt-1 text-[16px] text-[var(--ink-2)]">{f.financing.body}</p>
            </div>
          ) : null}
          <QuizButton label={f.closing.button} />
        </section>

        {/* ── Review ────────────────────────────────────────────────── */}
        {f.review ? (
          <section className="mx-auto max-w-[1120px] px-4 pt-16 sm:px-6 sm:pt-24">
            <figure className="max-w-[820px]">
              <blockquote className="funnel-display text-[24px] font-semibold leading-[1.3] sm:text-[32px]">
                {f.review.quote}
              </blockquote>
              <figcaption className="mt-4 text-[16px] text-[var(--ink-2)]">
                <span className="font-semibold text-[var(--ink)]">{f.review.name}</span>
                {f.review.detail ? `, ${f.review.detail}` : ""}
                {f.review.moreUrl ? (
                  <>
                    {"  ·  "}
                    <a href={f.review.moreUrl} target="_blank" rel="noopener" className="underline decoration-[var(--chalk)] underline-offset-4 hover:text-[var(--ink)]">
                      More reviews on Google
                    </a>
                  </>
                ) : null}
              </figcaption>
            </figure>
          </section>
        ) : null}

        {/* ── Owner ─────────────────────────────────────────────────── */}
        <section className="mx-auto max-w-[1120px] px-4 pt-16 sm:px-6 sm:pt-24">
          <div className="grid items-center gap-8 md:grid-cols-[1fr_1.1fr] md:gap-14">
            <div className="relative aspect-square overflow-hidden rounded-[10px] bg-[var(--oak-tint)]">
              {f.owner.videoUrl ? (
                <video src={f.owner.videoUrl} controls playsInline preload="metadata" className="h-full w-full object-cover" />
              ) : (
                <Image src={f.owner.image} alt={f.owner.imageAlt} fill sizes="(min-width: 768px) 520px, 100vw" className="object-cover" />
              )}
            </div>
            <div>
              <h2 className="funnel-display text-[30px] font-bold leading-tight sm:text-[40px]">{f.owner.title}</h2>
              <p className="mt-4 text-[17px] leading-relaxed text-[var(--ink-2)]">{f.owner.body}</p>
            </div>
          </div>
        </section>

        {/* ── FAQ ───────────────────────────────────────────────────── */}
        <section className="mx-auto max-w-[1120px] px-4 pb-16 pt-16 sm:px-6 sm:pb-24 sm:pt-24">
          <div className="max-w-[820px]">
          <h2 className="funnel-display text-[30px] font-bold leading-tight sm:text-[40px]">Questions homeowners ask</h2>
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

function QuizButton({ label }: { label: string }) {
  return (
    <a
      href="#quiz"
      className="funnel-cta mt-10 inline-flex h-[56px] items-center gap-2.5 rounded-[6px] bg-[var(--ink)] px-7 text-[17px] font-semibold text-white hover:bg-[#3a281c]"
    >
      {label}
      <UpRight />
    </a>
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
