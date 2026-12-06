import localFont from "next/font/local"

// Erode (Indian Type Foundry, via Fontshare; free for commercial use), self-hosted.
// The display voice for client funnels: a sturdy, warm serif that reads as
// craftsmanship rather than tech. Body text stays on the system UI font.
export const erode = localFont({
  src: [
    { path: "./_fonts/erode-500.woff2", weight: "500", style: "normal" },
    { path: "./_fonts/erode-600.woff2", weight: "600", style: "normal" },
    { path: "./_fonts/erode-700.woff2", weight: "700", style: "normal" },
  ],
  variable: "--font-funnel-display",
  display: "swap",
})
