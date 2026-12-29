// A lead who was handed to the owner answers a follow-up ("did you manage to
// reach Brian?"). The fixed holding line, "Brian has your message and will call
// you today", is wrong for most of those answers: it was sent to a homeowner who
// had just written "I just talked to him". This reads which answer it is, with one
// small model call and no tools, and the reply to each is fixed text built here.

import { anthropic } from "@/lib/claude"
import { logUsage } from "@/lib/usage-log"
import type { OwnerRef } from "@/lib/owner-call"

const MODEL = "claude-sonnet-4-6"

export type OwnerContact = "arranged" | "talked" | "missed" | "none"

/** What the homeowner's newest message says about their contact with the owner. "none" on any doubt or error. */
export async function readOwnerContact(opts: {
  owner: OwnerRef; transcript: string; inbound: string; companyId: string; leadId: string
}): Promise<{ contact: OwnerContact; bestTime: string }> {
  const none = { contact: "none" as const, bestTime: "" }
  const name = opts.owner.first || "the team"
  try {
    const res = await anthropic.messages.create({
      model: MODEL,
      max_tokens: 150,
      messages: [{
        role: "user",
        content:
`A homeowner was handed to ${name}, the ${opts.owner.title} of a flooring company, for a phone call. Read their newest message and say what it tells us about that contact. Do not write a reply.

CONVERSATION (oldest first):
${opts.transcript || "(none)"}

THE HOMEOWNER'S NEWEST MESSAGE:
${opts.inbound}

Reply with ONLY a JSON object: {"contact": "arranged" | "talked" | "missed" | "none", "best_time": "<when they say they can be called, in their words, else empty>"}

- "arranged": they have spoken with ${name} AND a visit or next step is settled ("he's coming Friday", "we're all set, he has it").
- "talked": they have spoken with ${name} and no day or next step is mentioned ("yes I just talked to him", "yep we spoke").
- "missed": they have not connected and still want to: no answer, no call came, not yet, or they say when to call them ("no he never called", "I left a voicemail", "try me after 5").
- "none": anything else, including a question, a plan to call later ("I'll call him tomorrow"), a complaint, a new request, or no longer wanting this. When in doubt, "none".`,
      }],
    })
    logUsage({ site: "owner-contact", companyId: opts.companyId, leadId: opts.leadId, model: MODEL, usage: res.usage })
    const text = res.content.filter((b) => b.type === "text").map((b) => (b as { text: string }).text).join("")
    const p = JSON.parse(text.match(/\{[\s\S]*\}/)?.[0] ?? "{}") as { contact?: string; best_time?: string }
    if (p.contact !== "arranged" && p.contact !== "talked" && p.contact !== "missed") return none
    return { contact: p.contact, bestTime: typeof p.best_time === "string" ? p.best_time.trim().slice(0, 80) : "" }
  } catch (err) {
    console.error("[owner-contact] read failed:", err)
    return none
  }
}

/** The reply to the homeowner, and what the owner is told (empty = nothing new for the owner). */
export function ownerContactReply(contact: Exclude<OwnerContact, "none">, bestTime: string, o: OwnerRef): { text: string; tellOwner: string } {
  const name = o.first || "the team"
  switch (contact) {
    case "arranged":
      return {
        text: `Great, glad you two connected. ${o.first || "The team"} will take it from here.`,
        tellOwner: "They say they already set things up with you by phone. If a measure is set, add it to your calendar so the reminders go out",
      }
    case "talked":
      return { text: "Glad you two connected. Did you settle on a day for the measure?", tellOwner: "" }
    case "missed":
      return {
        text: bestTime
          ? `Got it, I'm passing that to ${name} now so you two can connect.`
          : `Thanks for letting me know. I'm telling ${name} now that you two still need to connect.`,
        tellOwner: bestTime ? `Still waiting to talk to you. Best time to call: ${bestTime}` : "Still waiting to talk to you, you two have not connected yet",
      }
  }
}
