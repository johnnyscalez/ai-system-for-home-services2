import { Poppins } from "next/font/google"

// Poppins: the headline font of the flooring funnels running now (every Floor
// Launch get-estimate.com page sets --headlinefont: 'Poppins'; Empire Today
// uses Poppins and Montserrat). A clean, heavy geometric sans reads as a
// contractor's page. Dec 9, 2026: replaced Erode (serif). Body text stays on
// the system UI font.
export const funnelDisplay = Poppins({
  subsets: ["latin"],
  weight: ["600", "700", "800"],
  variable: "--font-funnel-display",
  display: "swap",
})
