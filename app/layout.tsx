import type { Metadata } from "next"
import { Inter, Plus_Jakarta_Sans, JetBrains_Mono } from "next/font/google"
import { MetaPixel } from "@/components/site/MetaPixel"
import { Tracker } from "@/components/site/Tracker"
import "./globals.css"

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  display: "swap",
})

const jakarta = Plus_Jakarta_Sans({
  variable: "--font-jakarta",
  subsets: ["latin"],
  display: "swap",
})

const jetbrains = JetBrains_Mono({
  variable: "--font-jetbrains",
  subsets: ["latin"],
  display: "swap",
})

export const metadata: Metadata = {
  title: "FieldBuilt AI | Client Acquisition Systems for Flooring Contractors",
  description: "We install a client acquisition system in your flooring business: a back office that runs every lead, connected to a demand pipe of exclusive homeowners. Guaranteed 20 in-home measures in 60 days, and every quote chased until it signs or says no.",
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      className={`${inter.variable} ${jakarta.variable} ${jetbrains.variable} h-full antialiased`}
    >
      <body className="min-h-full bg-background text-foreground">
        <MetaPixel />
        {/* First-party traffic tracking. No-ops outside the marketing pages. */}
        <Tracker />
        {children}
      </body>
    </html>
  )
}
