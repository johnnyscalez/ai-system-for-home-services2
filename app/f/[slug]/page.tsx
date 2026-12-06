import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { getFunnel } from "@/lib/funnels"
import { createServiceRoleClient } from "@/lib/supabase-server"
import { FunnelPage } from "@/components/funnel/FunnelPage"

// A client's homeowner estimator page: fieldbuiltai.com/f/<slug>.
// Service ZIPs are read live from the client's account, so the quiz's
// "do we serve you" check follows whatever they set in Settings.

export const revalidate = 300

type Params = { slug: string }

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { slug } = await params
  const f = getFunnel(slug)
  if (!f) return {}
  return {
    title: f.meta.title,
    description: f.meta.description,
    robots: { index: false },
    openGraph: { title: f.meta.title, description: f.meta.description, images: [f.hero.image] },
  }
}

export default async function Page({ params }: { params: Promise<Params> }) {
  const { slug } = await params
  const funnel = getFunnel(slug)
  if (!funnel) notFound()

  const db = createServiceRoleClient()
  const { data } = await db.from("companies").select("service_area_zips").eq("id", funnel.companyId).maybeSingle()
  const zips = Array.isArray(data?.service_area_zips) ? (data!.service_area_zips as string[]) : []

  return <FunnelPage funnel={funnel} serviceZips={zips} />
}
