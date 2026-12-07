import type { Metadata } from "next"

// Route-scoped metadata for the opt-in page, so ad and content link previews
// match the on-page offer (docs/flooring-pivot.md).
export const metadata: Metadata = {
  title: "Get 10+ Flooring Measures Booked In 30 Days, Or Pay Nothing | FieldBuilt AI",
  description:
    "For flooring showrooms and shop-at-home companies with their own install crews. Get 10+ qualified in-home measures booked in the next 30 days, or you pay nothing. Pay per appointment.",
}

export default function OptinLayout({ children }: { children: React.ReactNode }) {
  return children
}
