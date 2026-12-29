import { createServiceRoleClient } from "@/lib/supabase-server"
import { getHcpClient, HcpClient, HcpCustomer, HcpJob } from "@/lib/housecall"
import { zipFromAddress } from "@/lib/routing"

// ─────────────────────────────────────────────────────────────────────────────
// Housecall Pro synchronization engine — the single code path for all flows.
// See docs/hcp-sync-map.md for the full design.
//
//   Flow A (outbound): pushBookingToHcp()   — AI books → job appears in HCP
//   Flow B (inbound):  upsertJobFromHcp()   — HCP webhooks → our system
//   Flow C (cron):     reconcileCompany()   — periodic truth pass, shares B's logic
//   Flow D:            importTechnicians()  — HCP employees → our technicians
//   Flow E:            findJobsForLead()    — jobs lookup by lead identity
// ─────────────────────────────────────────────────────────────────────────────

const AI_TAG = "FieldBuilt AI"
const DEFAULT_JOB_HOURS = 2
// Bookings are 3-hour ARRIVAL windows (8–11, 10–1, 12–3, 3–6 company-local):
// the HCP job mirrors the promise made to the customer — scheduled_start at
// window open, scheduled_end at window close, arrival window the full 180 min.
const WINDOW_HOURS = 3
const ARRIVAL_WINDOW_MIN = 180

type Db = ReturnType<typeof createServiceRoleClient>

// ── Identity resolution: our lead → their customer ───────────────────────────

function last10(phone: string | null | undefined): string {
  return (phone ?? "").replace(/\D/g, "").slice(-10)
}

// "FieldBuilt AI" as a lead source must exist in the HCP account before it can
// be referenced on customers/jobs. Ensured once per process per company.
const leadSourceReady = new Map<string, boolean>()

async function ensureLeadSource(client: HcpClient, companyId: string): Promise<string | undefined> {
  if (leadSourceReady.get(companyId)) return AI_TAG
  try {
    const res = await client.get<{ lead_sources?: Array<{ id?: string; name?: string }> }>("/lead_sources?page_size=100")
    const exists = (res.lead_sources ?? []).some((s) => (s.name ?? "").toLowerCase() === AI_TAG.toLowerCase())
    if (!exists) await client.post("/lead_sources", { name: AI_TAG })
    leadSourceReady.set(companyId, true)
    return AI_TAG
  } catch {
    // Account may not allow lead-source management — omit rather than fail bookings
    return undefined
  }
}

function customerPhoneMatches(c: HcpCustomer, digits: string): boolean {
  if (!digits) return false
  const fields = [c.mobile_number, (c as Record<string, unknown>).home_number, (c as Record<string, unknown>).work_number]
  return fields.some((f) => typeof f === "string" && f.replace(/\D/g, "").slice(-10) === digits)
}

async function searchCustomers(client: HcpClient, q: string): Promise<HcpCustomer[]> {
  if (!q.trim()) return []
  const res = await client.get<{ customers?: HcpCustomer[] }>(`/customers?q=${encodeURIComponent(q)}&page_size=25`)
  return res.customers ?? []
}

/**
 * Matching rules from the sync map, first hit wins:
 * stored id → phone → email → unambiguous name → create.
 */
export async function resolveOrCreateCustomer(
  db: Db,
  client: HcpClient,
  lead: { id: string; first_name: string | null; last_name: string | null; phone: string; email: string | null; address: string | null; hcp_customer_id: string | null }
): Promise<string> {
  if (lead.hcp_customer_id) return lead.hcp_customer_id

  // Last line of defence before a customer is created in the contractor's CRM:
  // if we still have no name, mine it out of the transcript. Without this the
  // create below falls back to "Unknown", which is what the tech sees.
  if (!lead.first_name) {
    try {
      const { ensureLeadName } = await import("@/lib/lead-name")
      await ensureLeadName(lead.id)
      const { data: refreshed } = await db
        .from("leads").select("first_name, last_name").eq("id", lead.id).maybeSingle()
      if (refreshed?.first_name) {
        lead = { ...lead, first_name: refreshed.first_name, last_name: refreshed.last_name }
      }
    } catch { /* name recovery is best-effort — never block the push */ }
  }

  const digits = last10(lead.phone)
  let found: HcpCustomer | undefined

  // 2. Phone — priority order (finding E28: shared home/work landlines used
  // to attach the booking to whoever matched FIRST — possibly the spouse or a
  // different household on the same office line):
  //   a. mobile match + name match  b. mobile-only match
  //   c. home/work match ONLY when the name also matches — otherwise a shared
  //      landline is not identity; create a fresh customer instead.
  if (digits) {
    const byPhone = (await searchCustomers(client, digits)).filter((c) => customerPhoneMatches(c, digits))
    const nameMatches = (c: HcpCustomer) =>
      !!lead.first_name &&
      (c.first_name ?? "").toLowerCase() === (lead.first_name ?? "").toLowerCase()
    const mobileMatches = (c: HcpCustomer) =>
      typeof c.mobile_number === "string" && c.mobile_number.replace(/\D/g, "").slice(-10) === digits
    found =
      byPhone.find((c) => mobileMatches(c) && nameMatches(c)) ??
      byPhone.find(mobileMatches) ??
      byPhone.find(nameMatches)
  }

  // 3. Email
  if (!found && lead.email) {
    const byEmail = await searchCustomers(client, lead.email)
    found = byEmail.find((c) => (c.email ?? "").toLowerCase() === lead.email!.toLowerCase())
  }

  // 4. Name — only trust an exact single hit
  if (!found && lead.first_name) {
    const name = [lead.first_name, lead.last_name].filter(Boolean).join(" ")
    const byName = await searchCustomers(client, name)
    const exact = byName.filter((c) =>
      (c.first_name ?? "").toLowerCase() === (lead.first_name ?? "").toLowerCase() &&
      (c.last_name ?? "").toLowerCase() === (lead.last_name ?? "").toLowerCase()
    )
    if (exact.length === 1) found = exact[0]
  }

  // 5. Create
  if (!found) {
    const addr = parseAddress(lead.address)
    const leadSource = await ensureLeadSource(client, lead.id)
    found = await client.post<HcpCustomer>("/customers", {
      first_name: lead.first_name ?? "Unknown",
      last_name: lead.last_name ?? "",
      mobile_number: lead.phone,
      email: lead.email || undefined,
      lead_source: leadSource,
      addresses: addr ? [addr] : undefined,
    })
  }

  await db.from("leads").update({ hcp_customer_id: found.id }).eq("id", lead.id)
  return found.id
}

// Best-effort parse of a freeform US address string (exported for tests)
export function parseAddress(address: string | null): { street: string; city?: string; state?: string; zip?: string; country: string } | null {
  if (!address?.trim()) return null
  // Shared last-group extractor (lib/routing) — the local first-match regex
  // took the HOUSE NUMBER as the zip whenever it was 5 digits ("13496 Melanie
  // Dr., ... 48313" created the HCP address with zip 13496, live: Wafaa).
  // Routing, timezones and the SMS engine already extract this way; the HCP
  // address writer was the last first-match holdout.
  const zip = zipFromAddress(address) ?? undefined
  const parts = address.split(",").map((p) => p.trim()).filter(Boolean)
  const street = parts[0] ?? address.trim()
  const city = parts.length > 1 ? parts[1].replace(/\b\d{5}(-\d{4})?\b/, "").trim() || undefined : undefined
  const state = address.match(/\b([A-Z]{2})\b(?=[^a-z]*(\d{5})?\s*$)/)?.[1]
  // HCP rejects address creation with 422 "Country is required" — it is
  // mandatory on their API even for a domestic account. Missing it silently
  // blocked every NEW customer's job from syncing (live: Angela Moten-Seldon).
  return { street, city, state, zip, country: "US" }
}

export async function ensureServiceAddress(
  client: HcpClient,
  customerId: string,
  address: string | null
): Promise<string | null> {
  const { addresses } = await client.get<{ addresses?: Array<{ id: string; street?: string }> }>(
    `/customers/${customerId}/addresses`
  )
  const parsed = parseAddress(address)
  if (!parsed) return addresses?.[0]?.id ?? null

  const streetLower = parsed.street.toLowerCase()
  const existing = addresses?.find((a) => (a.street ?? "").toLowerCase() === streetLower)
  if (existing) return existing.id

  const created = await client.post<{ id: string }>(`/customers/${customerId}/addresses`, {
    ...parsed,
    type: "service",
  })
  return created.id
}

// ── Flow A: push an AI booking into HCP ───────────────────────────────────────

export async function pushBookingToHcp(appointmentId: string): Promise<{ pushed: boolean; reason?: string }> {
  const db = createServiceRoleClient()

  const { data: apt } = await db
    .from("appointments")
    .select("id, company_id, lead_id, scheduled_at, address, notes, status, technician_id, technician_name, hcp_job_id, origin, quoted_amount_cents")
    .eq("id", appointmentId)
    .maybeSingle()
  if (!apt) return { pushed: false, reason: "appointment not found" }
  if (apt.hcp_job_id) return { pushed: false, reason: "already synced" }
  if (apt.origin === "hcp") return { pushed: false, reason: "originated in HCP" }
  if (apt.status !== "scheduled") return { pushed: false, reason: `status ${apt.status}` }

  // Atomic claim (finding C18): booking-path push and the reconcile cron can
  // race; the read-then-write hcp_job_id check let both create a job. Claim
  // the row with a conditional write — only the winner proceeds. A crashed
  // push leaves "pending:<ts>", which reconcile treats as retryable after 1h.
  const claim = `pending:${Date.now()}`
  const { data: claimed } = await db
    .from("appointments")
    .update({ hcp_job_id: claim })
    .eq("id", appointmentId)
    .is("hcp_job_id", null)
    .select("id")
  if (!claimed?.length) return { pushed: false, reason: "another push in flight" }
  const releaseClaim = () => db.from("appointments").update({ hcp_job_id: null }).eq("id", appointmentId).eq("hcp_job_id", claim).then(() => {}, () => {})

  const { data: company } = await db
    .from("companies").select("integration_mode").eq("id", apt.company_id).single()
  if (company?.integration_mode !== "housecall_pro") { await releaseClaim(); return { pushed: false, reason: "standalone mode" } }

  const client = await getHcpClient(apt.company_id)
  if (!client) { await releaseClaim(); return { pushed: false, reason: "no HCP connection" } }

  const { data: lead } = await db
    .from("leads")
    .select("id, first_name, last_name, phone, email, address, job_type, source, hcp_customer_id")
    .eq("id", apt.lead_id)
    .single()
  if (!lead) { await releaseClaim(); return { pushed: false, reason: "lead not found" } }

  // Leads without a REAL phone (msgr:/fbform: placeholders, garbage) never
  // push — HCP requires a valid 10-digit mobile and rejects the create with a
  // 400 anyway (verified live). The old guard only skipped when there was
  // also no email, so placeholder+email leads burned a failing API call every
  // retry. The reconciliation cron re-pushes once the real phone is captured.
  const { isPlaceholderPhone } = await import("@/lib/twilio")
  if (isPlaceholderPhone(lead.phone as string)) {
    await releaseClaim()
    return { pushed: false, reason: "no real phone yet — will push when captured" }
  }

  let customerId: string
  try {
    customerId = await resolveOrCreateCustomer(db, client, lead)
  const addressId = await ensureServiceAddress(client, customerId, apt.address ?? lead.address)

  // Map our assigned tech → HCP employee
  let hcpEmployeeIds: string[] | undefined
  if (apt.technician_id) {
    const { data: tech } = await db
      .from("technicians").select("hcp_employee_id").eq("id", apt.technician_id).maybeSingle()
    if (tech?.hcp_employee_id) hcpEmployeeIds = [tech.hcp_employee_id]
  }

  const start = new Date(apt.scheduled_at)
  const end = new Date(start.getTime() + WINDOW_HOURS * 60 * 60 * 1000)

  const quoted = apt.quoted_amount_cents as number | null
  const priceLine = quoted != null ? `AGREED PRICE: $${(quoted / 100).toFixed(2)}` : null
  const noteLines = [
    `BOOKED BY ${AI_TAG}`,
    // The tech opens the job and sees the number the customer agreed to —
    // HCP's public API has no price/line-item write, so the notes and the
    // description carry it.
    priceLine,
    lead.job_type ? `Job type: ${lead.job_type}` : null,
    lead.source ? `Lead source: ${lead.source}` : null,
    apt.notes ? `Summary: ${apt.notes}` : null,
    `Full conversation transcript in the FieldBuilt dashboard.`,
  ].filter(Boolean)

  const leadSource = await ensureLeadSource(client, apt.company_id)
  const job = await client.post<HcpJob>("/jobs", {
    customer_id: customerId,
    address_id: addressId ?? undefined,
    schedule: {
      scheduled_start: start.toISOString(),
      scheduled_end: end.toISOString(),
      arrival_window: ARRIVAL_WINDOW_MIN,
    },
    assigned_employee_ids: hcpEmployeeIds,
    tags: [AI_TAG, ...(lead.job_type ? [lead.job_type] : [])],
    lead_source: leadSource,
    description: [lead.job_type ?? "Service call", priceLine].filter(Boolean).join(" — "),
    notes: noteLines.join("\n"),
  })

  await db.from("appointments").update({
    hcp_job_id: job.id,
    hcp_synced_at: new Date().toISOString(),
  }).eq("id", apt.id)

  return { pushed: true }
  } catch (err) {
    // Release the claim so the reconcile cron can retry this push
    await releaseClaim()
    throw err
  }
}

// ── Flow B/C shared: bring one HCP job into coherence with our system ─────────

function mapWorkStatus(workStatus: string | undefined): "scheduled" | "completed" | "cancelled" | null {
  const s = (workStatus ?? "").toLowerCase()
  if (/cancel/.test(s)) return "cancelled"
  if (/complet|finish/.test(s)) return "completed"
  if (/schedul|progress|way|started|needs/.test(s)) return "scheduled"
  return null
}

async function jobAmountCents(client: HcpClient, job: HcpJob): Promise<number | null> {
  // Prefer invoice totals; fall back to the job's total_amount (cents)
  try {
    const res = await client.get<{ invoices?: Array<{ amount?: number; status?: string }> }>(
      `/jobs/${job.id}/invoices`
    )
    const sum = (res.invoices ?? []).reduce((s, inv) => s + (Number(inv.amount) || 0), 0)
    if (sum > 0) return Math.round(sum)
  } catch { /* invoices endpoint unavailable → fall through */ }
  return typeof job.total_amount === "number" && job.total_amount > 0 ? Math.round(job.total_amount) : null
}

export async function upsertJobFromHcp(
  companyId: string,
  client: HcpClient,
  job: HcpJob,
  eventType: string
): Promise<"updated" | "imported" | "unmatched"> {
  const db = createServiceRoleClient()
  const jobStatus = mapWorkStatus(job.work_status)
  const customerId = job.customer?.id ?? null
  const scheduledStart = job.schedule?.scheduled_start ?? null

  // Resolve the lead this job belongs to (if any)
  let leadId: string | null = null
  if (customerId) {
    const { data: lead } = await db
      .from("leads").select("id").eq("company_id", companyId).eq("hcp_customer_id", customerId).maybeSingle()
    leadId = lead?.id ?? null

    // Phone fallback (Brittany incident): a lead the AI worked who then booked
    // BY PHONE with the office has no hcp_customer_id — the office's job would
    // never link, the lead sat "active" forever, and the booking earned no
    // "Sourced by AI" attribution. Match the HCP customer's mobile against
    // exactly ONE lead (ambiguity = no link; shared-landline lesson E28) and
    // adopt the link.
    if (!leadId) {
      try {
        const cust = await client.get<HcpCustomer>(`/customers/${customerId}`)
        const digits = last10(cust?.mobile_number as string | undefined)
        if (digits) {
          const { data: byPhone } = await db
            .from("leads")
            .select("id, phone")
            .eq("company_id", companyId)
            .is("deleted_at", null)
            .like("phone", `%${digits}`)
          const matches = (byPhone ?? []).filter((l) => last10(l.phone as string) === digits)
          if (matches.length === 1) {
            leadId = matches[0].id as string
            await db.from("leads").update({ hcp_customer_id: customerId }).eq("id", leadId)
            console.log(`[hcp-sync] linked HCP customer ${customerId} to lead ${leadId} by phone match`)
          }
        }
      } catch { /* lookup is best-effort — an unmatched job stays unattributed */ }
    }
  }

  // 1. Our appointment for this job?
  const { data: ourApt } = await db
    .from("appointments")
    .select("id, lead_id, scheduled_at, status, origin, rescheduled_from")
    .eq("company_id", companyId)
    .eq("hcp_job_id", job.id)
    .maybeSingle()

  let outcome: "updated" | "imported" | "unmatched" = "unmatched"
  let attribution: string = "unattributed"

  if (ourApt) {
    outcome = "updated"
    attribution = ourApt.origin === "ai" ? "booked_by_ai" : "sourced_by_ai"
    leadId = ourApt.lead_id

    const updates: Record<string, unknown> = { hcp_synced_at: new Date().toISOString() }

    if (scheduledStart && new Date(scheduledStart).getTime() !== new Date(ourApt.scheduled_at).getTime()) {
      // Pending local reschedule: the customer moved the time BY PHONE, the
      // HCP job can't be edited through the API, and the office hasn't moved
      // it yet — HCP still shows the PRE-reschedule time. Treating HCP as
      // truth here would silently revert the customer's change (they'd be
      // told one time while the board shows another). Skip until the office
      // moves the job; any OTHER HCP-side time means the office acted, and
      // HCP wins as always.
      const pendingLocalReschedule =
        ourApt.rescheduled_from &&
        new Date(scheduledStart).getTime() === new Date(ourApt.rescheduled_from as string).getTime()
      if (!pendingLocalReschedule) {
        updates.scheduled_at = scheduledStart
        updates.rescheduled_from = ourApt.scheduled_at
        updates.hcp_manually_edited = true
        // Rescheduled in HCP → reminder clocks restart
        Object.assign(updates, {
          reminder_2d_email_sent: false, reminder_2d_sms_sent: false,
          reminder_1d_email_sent: false, reminder_1d_sms_sent: false,
          reminder_2h_email_sent: false, reminder_2h_sms_sent: false,
        })
      }
    }

    if (jobStatus === "cancelled" && ourApt.status !== "cancelled") {
      updates.status = "cancelled"
      updates.cancelled_at = new Date().toISOString()
      updates.cancellation_reason = "Cancelled in Housecall Pro"
      updates.hcp_manually_edited = true
      // Nothing is booked any more: back to the conversation stage, tagged for a person.
      await db.from("leads").update({ status: "active_conversation", needs_attention: true }).eq("id", ourApt.lead_id).eq("status", "appointment_booked")
      await db.from("leads").update({ needs_attention: true }).eq("id", ourApt.lead_id)
    }

    // Sync tech reassignment done by the office
    const hcpTechId = job.assigned_employees?.[0]?.id ?? (job as { schedule?: { appointments?: Array<{ dispatched_employees_ids?: string[] }> } }).schedule?.appointments?.[0]?.dispatched_employees_ids?.[0]
    if (hcpTechId) {
      const { data: tech } = await db
        .from("technicians").select("id, name").eq("company_id", companyId).eq("hcp_employee_id", hcpTechId).maybeSingle()
      if (tech) { updates.technician_id = tech.id; updates.technician_name = tech.name }
    }

    if (/updated|rescheduled/.test(eventType) && !updates.scheduled_at && !updates.status) {
      updates.hcp_manually_edited = true
    }

    await db.from("appointments").update(updates).eq("id", ourApt.id)
  } else if (leadId) {
    // 2. Office-created job for an AI-sourced lead → import it (origin 'hcp').
    // Reminder/confirmation flags pre-set: the office owns this job's comms.
    outcome = "imported"
    attribution = "sourced_by_ai"
    if (scheduledStart && jobStatus !== "cancelled") {
      await db.from("appointments").insert({
        company_id: companyId,
        lead_id: leadId,
        scheduled_at: scheduledStart,
        status: jobStatus ?? "scheduled",
        origin: "hcp",
        hcp_job_id: job.id,
        hcp_synced_at: new Date().toISOString(),
        notes: "Created in Housecall Pro by the office",
        confirmation_status: "confirmed",
        confirmation_sms_sent: true, confirmation_email_sent: true,
        reminder_2d_email_sent: true, reminder_2d_sms_sent: true,
        reminder_1d_email_sent: true, reminder_1d_sms_sent: true,
        reminder_2h_email_sent: true, reminder_2h_sms_sent: true,
      })
      // The office booked this sourced lead themselves: the pipeline must show
      // it, and every pending follow-up must STOP — a nurture text to someone
      // the office already booked by phone is how trust dies (Brittany).
      await db.from("leads")
        .update({ status: "appointment_booked" })
        .eq("id", leadId)
        .not("status", "in", "(closed_won,closed_lost,lost,unqualified)")
      await db.from("sequences")
        .update({ status: "cancelled" })
        .eq("lead_id", leadId)
        .eq("status", "pending")
    }
  }

  // 3. Money: completed job → real closed revenue on the lead
  let amountCents: number | null = null
  if (jobStatus === "completed" && leadId) {
    amountCents = await jobAmountCents(client, job)
    if (amountCents && amountCents > 0) {
      await db.from("leads").update({
        status: "closed_won",
        deal_value: Math.round(amountCents / 100),
        closed_at: new Date().toISOString(),
      }).eq("id", leadId).neq("status", "closed_won")
    }
  }

  // 4. Audit trail (idempotent-ish: skip exact duplicates of same job+event)
  const { count } = await db
    .from("hcp_revenue_events")
    .select("*", { count: "exact", head: true })
    .eq("company_id", companyId)
    .eq("hcp_job_id", job.id)
    .eq("event_type", eventType)
  if ((count ?? 0) === 0) {
    await db.from("hcp_revenue_events").insert({
      company_id: companyId,
      lead_id: leadId,
      hcp_customer_id: customerId,
      hcp_job_id: job.id,
      event_type: eventType,
      amount_cents: amountCents,
      attribution: leadId ? attribution : "unattributed",
      raw_payload: { work_status: job.work_status, scheduled_start: scheduledStart },
    })
  }

  return outcome
}

// ── Flow D: technicians — pull HCP employees into our system ─────────────────

export async function importTechnicians(companyId: string, client: HcpClient): Promise<number> {
  const db = createServiceRoleClient()
  const res = await client.get<{ employees?: Array<{ id: string; first_name?: string; last_name?: string; email?: string; mobile_number?: string; role?: string }> }>(
    "/employees?page_size=100"
  )
  let upserted = 0
  for (const emp of res.employees ?? []) {
    const name = [emp.first_name, emp.last_name].filter(Boolean).join(" ") || "Unnamed tech"
    const { data: existing } = await db
      .from("technicians").select("id").eq("company_id", companyId).eq("hcp_employee_id", emp.id).maybeSingle()
    if (existing) {
      await db.from("technicians").update({ name, email: emp.email ?? null, phone: emp.mobile_number ?? null }).eq("id", existing.id)
    } else {
      // New import: zip codes / specializations stay empty — dispatch config is FieldBuilt-side
      await db.from("technicians").insert({
        company_id: companyId,
        hcp_employee_id: emp.id,
        name,
        email: emp.email ?? null,
        phone: emp.mobile_number ?? null,
        status: "active",
        serves_all_areas: true,
        notes: `Imported from Housecall Pro (${emp.role ?? "employee"})`,
      })
    }
    upserted++
  }
  return upserted
}

// ── Flow E: find HCP jobs by lead identity ────────────────────────────────────

export async function findJobsForLead(companyId: string, leadId: string): Promise<HcpJob[]> {
  const db = createServiceRoleClient()
  const client = await getHcpClient(companyId)
  if (!client) return []

  const { data: lead } = await db
    .from("leads")
    .select("id, first_name, last_name, phone, email, address, hcp_customer_id")
    .eq("id", leadId)
    .single()
  if (!lead) return []

  let customerId = lead.hcp_customer_id
  if (!customerId) {
    // Resolve without creating — read-only lookup
    const digits = last10(lead.phone)
    const candidates = digits ? await searchCustomers(client, digits) : []
    let found = candidates.find((c) => customerPhoneMatches(c, digits))
    if (!found && lead.email) {
      found = (await searchCustomers(client, lead.email)).find(
        (c) => (c.email ?? "").toLowerCase() === lead.email!.toLowerCase()
      )
    }
    if (!found) return []
    customerId = found.id
    await db.from("leads").update({ hcp_customer_id: customerId }).eq("id", leadId)
  }

  const res = await client.get<{ jobs?: HcpJob[] }>(`/jobs?customer_id=${customerId}&page_size=50`)
  return res.jobs ?? []
}

// ── Webhook registration ──────────────────────────────────────────────────────

const WEBHOOK_EVENTS = ["job.created", "job.updated", "job.completed", "job.canceled", "customer.created"]

export async function registerWebhooks(companyId: string, client: HcpClient): Promise<void> {
  const db = createServiceRoleClient()
  const appUrl = process.env.NEXT_PUBLIC_APP_URL
  if (!appUrl) return

  try {
    const res = await client.post<{ id?: string }>("/webhooks", {
      url: `${appUrl}/api/webhooks/housecall?companyId=${companyId}`,
      events: WEBHOOK_EVENTS,
    })
    await db.from("hcp_connections")
      .update({ hcp_webhook_id: res.id ?? "registered" })
      .eq("company_id", companyId)
  } catch (err) {
    // Not fatal — reconciliation cron keeps sync true without webhooks
    console.warn(`[hcp-sync] webhook registration failed for ${companyId}:`, err)
  }
}

// ── Flow C: reconciliation — the periodic truth pass ──────────────────────────

export async function reconcileCompany(companyId: string): Promise<{
  jobsProcessed: number; techsImported: number; pushRetries: number
}> {
  const db = createServiceRoleClient()
  const client = await getHcpClient(companyId)
  if (!client) return { jobsProcessed: 0, techsImported: 0, pushRetries: 0 }

  const { data: conn } = await db
    .from("hcp_connections")
    .select("last_synced_at, hcp_webhook_id")
    .eq("company_id", companyId)
    .single()

  // Ensure webhooks are registered (idempotent from our side)
  if (!conn?.hcp_webhook_id) await registerWebhooks(companyId, client)

  // Keep the tech roster fresh
  const techsImported = await importTechnicians(companyId, client)

  // Walk everything HCP changed since the last pass
  const since = conn?.last_synced_at ?? new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
  let jobsProcessed = 0
  for (let page = 1; page <= 5; page++) {
    const res = await client.get<{ jobs?: HcpJob[]; total_pages?: number }>(
      `/jobs?updated_after=${encodeURIComponent(since)}&page=${page}&page_size=50`
    )
    const jobs = res.jobs ?? []
    for (const job of jobs) {
      await upsertJobFromHcp(companyId, client, job, "reconcile")
      jobsProcessed++
    }
    if (jobs.length < 50 || (res.total_pages && page >= res.total_pages)) break
  }

  // Stale push claims: a crashed push leaves hcp_job_id = "pending:<ts>".
  // Older than 1h = the pusher died — clear so the retry below picks it up.
  const { data: stale } = await db
    .from("appointments")
    .select("id, hcp_job_id")
    .eq("company_id", companyId)
    .like("hcp_job_id", "pending:%")
  for (const s of stale ?? []) {
    const ts = Number(String(s.hcp_job_id).split(":")[1] ?? 0)
    if (Date.now() - ts > 60 * 60 * 1000) {
      await db.from("appointments").update({ hcp_job_id: null }).eq("id", s.id).eq("hcp_job_id", s.hcp_job_id)
    }
  }

  // Retry AI bookings that never made it into HCP (Flow A failures)
  const { data: unpushed } = await db
    .from("appointments")
    .select("id")
    .eq("company_id", companyId)
    .eq("origin", "ai")
    .eq("status", "scheduled")
    .is("hcp_job_id", null)
    .gte("created_at", new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString())
    .limit(20)

  let pushRetries = 0
  for (const apt of unpushed ?? []) {
    const result = await pushBookingToHcp(apt.id).catch(() => ({ pushed: false }))
    if (result.pushed) pushRetries++
  }

  await db.from("hcp_connections")
    .update({ last_synced_at: new Date().toISOString() })
    .eq("company_id", companyId)

  return { jobsProcessed, techsImported, pushRetries }
}

// ── Availability: the tech's REAL day includes jobs booked directly in HCP ────
// The office books jobs in Housecall Pro that never touch our system. Slot
// generation must see them, or the AI double-books technicians.

export type BusyInterval = { technicianId: string; startMs: number; endMs: number; point: { lat: number; lng: number } | null; ours?: boolean }

export async function getHcpBusyIntervals(
  companyId: string,
  fromIso: string,
  toIso: string,
  opts?: { excludeOurJobs?: boolean; markOurJobs?: boolean }
): Promise<BusyInterval[]> {
  const client = await getHcpClient(companyId)
  if (!client) return []

  const db = createServiceRoleClient()
  const { data: techs } = await db
    .from("technicians")
    .select("id, hcp_employee_id")
    .eq("company_id", companyId)
    .not("hcp_employee_id", "is", null)
  const byHcpId = new Map<string, string>()
  for (const t of techs ?? []) byHcpId.set(t.hcp_employee_id as string, t.id)
  if (byHcpId.size === 0) return []

  // Jobs WE pushed are already counted from the local appointments table with
  // window-bucket semantics. Counting their HCP mirror again as a raw time
  // interval would cross-block ADJACENT overlapping arrival windows (our 8–11
  // job spans into the 10–1 window's range) and halve daily capacity.
  let ourJobIds = new Set<string>()
  if (opts?.excludeOurJobs || opts?.markOurJobs) {
    const { data: ours } = await db
      .from("appointments")
      .select("hcp_job_id")
      .eq("company_id", companyId)
      .not("hcp_job_id", "is", null)
      .not("hcp_job_id", "like", "pending:%")
    ourJobIds = new Set((ours ?? []).map((a) => a.hcp_job_id as string))
  }

  const intervals: BusyInterval[] = []
  for (let page = 1; page <= 10; page++) { // 1000-job window (finding D22: 300 was headroom-tight)
    const res = await client.get<{ jobs?: HcpJob[]; total_pages?: number }>(
      `/jobs?scheduled_start_min=${encodeURIComponent(fromIso)}&scheduled_start_max=${encodeURIComponent(toIso)}&page=${page}&page_size=100`
    )
    const jobs = res.jobs ?? []
    for (const job of jobs) {
      if (/cancel/i.test(job.work_status ?? "")) continue
      const isOurs = !!(job.id && ourJobIds.has(job.id))
      if (opts?.excludeOurJobs && isOurs) continue
      const start = job.schedule?.scheduled_start
      if (!start) continue
      const end = job.schedule?.scheduled_end ?? new Date(new Date(start).getTime() + 2 * 60 * 60 * 1000).toISOString()
      const employees = (job.assigned_employees ?? []).map((e) => e.id)
      const jobZip = (job as { address?: { zip?: string } }).address?.zip ?? null
      const { zipToPoint } = await import("@/lib/routing")
      const point = zipToPoint(jobZip)
      for (const empId of employees) {
        const techId = byHcpId.get(empId)
        if (techId) intervals.push({ technicianId: techId, startMs: new Date(start).getTime(), endMs: new Date(end).getTime(), point, ours: isOurs || undefined })
      }
    }
    if (jobs.length < 100 || (res.total_pages && page >= res.total_pages)) break
  }
  return intervals
}
