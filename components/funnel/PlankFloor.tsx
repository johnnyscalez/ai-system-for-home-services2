// The quiz progress bar, drawn as a floor being laid: two staggered courses of
// boards, filled left to right as the homeowner answers. Finished = a whole floor.
// Boards that are not down yet show as faint chalk outlines on the subfloor.

const COURSES: number[][] = [
  [13, 19, 15, 21, 17, 15],
  [7, 18, 16, 20, 14, 25],
]

// Laying order: by where each board starts, so the floor grows left to right
// across both courses the way an installer works.
const ORDER: Array<[number, number]> = (() => {
  const boards: Array<{ c: number; i: number; start: number }> = []
  COURSES.forEach((row, c) => {
    let x = 0
    row.forEach((w, i) => {
      boards.push({ c, i, start: x })
      x += w
    })
  })
  return boards.sort((a, b) => a.start - b.start || a.c - b.c).map((b) => [b.c, b.i] as [number, number])
})()

const TONES = ["#B8834A", "#A87440", "#C39058", "#9E6B3A", "#B37C45", "#C9995F"]
const TOTAL = ORDER.length

export function PlankFloor({ progress, tone = "light", label }: { progress: number; tone?: "light" | "dark"; label?: string }) {
  const laid = Math.round(Math.max(0, Math.min(1, progress)) * TOTAL)
  const rank = new Map(ORDER.map(([c, i], n) => [`${c}-${i}`, n]))
  const chalk = tone === "dark" ? "rgba(255,255,255,0.22)" : "rgba(36,24,17,0.18)"

  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(progress * 100)}
      aria-label={label ?? "Progress"}
      className="flex flex-col gap-[3px]"
    >
      {COURSES.map((row, c) => (
        <div key={c} className="flex gap-[3px]">
          {row.map((w, i) => {
            const n = rank.get(`${c}-${i}`) ?? 0
            const down = n < laid
            return (
              <span
                key={i}
                className="relative block h-[9px] overflow-hidden rounded-[1.5px]"
                style={{ flexGrow: w, flexBasis: 0, boxShadow: `inset 0 0 0 1px ${chalk}` }}
              >
                <span
                  className="funnel-plank absolute inset-0 origin-left"
                  style={{
                    transform: down ? "scaleX(1)" : "scaleX(0)",
                    transitionDelay: down ? `${Math.max(0, n - laid + 3) * 45}ms` : "0ms",
                    backgroundColor: TONES[(c * 3 + i) % TONES.length],
                  }}
                />
              </span>
            )
          })}
        </div>
      ))}
    </div>
  )
}
