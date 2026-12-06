import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { getFunnel } from "@/lib/funnels"
import { ThanksView } from "@/components/funnel/ThanksView"

type Params = { slug: string }

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { slug } = await params
  const f = getFunnel(slug)
  return f ? { title: `Check your phone | ${f.businessName}`, robots: { index: false } } : {}
}

export default async function Page({ params }: { params: Promise<Params> }) {
  const { slug } = await params
  const funnel = getFunnel(slug)
  if (!funnel) notFound()
  return <ThanksView funnel={funnel} />
}
