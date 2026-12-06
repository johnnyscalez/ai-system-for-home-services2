"use client"

import { useEffect, useState } from "react"

// Phone-only bar that keeps the quiz one tap away once it has scrolled off the
// top of the screen (Refloor's quiz, GO Flooring and Langan all keep a start
// button on screen). Hidden while the quiz or the closing button is in view.
export function StickyQuizBar({ label, note }: { label: string; note: string }) {
  const [show, setShow] = useState(false)

  useEffect(() => {
    const quiz = document.getElementById("quiz")
    const closing = document.getElementById("funnel-closing")
    if (!quiz) return
    let quizAbove = false
    let closingVisible = false
    const update = () => setShow(quizAbove && !closingVisible)
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (e.target === quiz) quizAbove = !e.isIntersecting && e.boundingClientRect.top < 0
        if (e.target === closing) closingVisible = e.isIntersecting
      }
      update()
    })
    io.observe(quiz)
    if (closing) io.observe(closing)
    return () => io.disconnect()
  }, [])

  return (
    <div
      aria-hidden={!show}
      className="fixed inset-x-0 bottom-0 z-40 px-3 pb-[max(12px,env(safe-area-inset-bottom))] pt-3 transition-transform duration-300 ease-out sm:hidden"
      style={{ transform: show ? "translateY(0)" : "translateY(110%)", background: "linear-gradient(180deg, rgba(31,21,14,0) 0%, rgba(31,21,14,0.55) 40%)" }}
    >
      <a
        href="#quiz"
        tabIndex={show ? 0 : -1}
        className="funnel-cta flex h-[54px] items-center justify-between rounded-[8px] bg-[var(--ink)] px-5 text-white shadow-[0_2px_6px_rgba(15,9,5,0.35)]"
      >
        <span className="text-[16px] font-semibold">{label}</span>
        <span className="text-[13px] text-[var(--gold)]">{note}</span>
      </a>
    </div>
  )
}
