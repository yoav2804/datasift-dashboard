import { NextResponse } from "next/server";
import { select, update, upsert } from "@/lib/sb";
import { queuePullRequests } from "@/lib/cities/pulls";
import { pullWebsite } from "@/lib/cities/reports";
// Dashboard actions (login cookie via middleware): approve / cancel follow-ups, edit a city profile, set its decision,
// mark incoming mail as handled, turn automatic sending on/off.
export const maxDuration = 60;
export async function POST(req: Request) {
  const b = await req.json().catch(() => ({}));
  const now = new Date().toISOString();
  try {
    switch (b.action) {
      case "approve": await update("muni_outbox", { id: `eq.${Number(b.id)}`, status: "eq.draft" }, { status: "approved", approved_at: now, ...(b.body ? { body: String(b.body) } : {}) }); break;
      case "approve_all": await update("muni_outbox", { status: "eq.draft", kind: "in.(follow_up,pull_request)" }, { status: "approved", approved_at: now }); break;
      case "queue_pulls": return NextResponse.json({ ok: true, ...(await queuePullRequests()) });
      case "cancel": await update("muni_outbox", { id: `eq.${Number(b.id)}`, status: "in.(draft,approved)" }, { status: "cancelled" }); break;
      case "handled": await update("muni_messages", { muni_id: `eq.${b.muni_id}`, direction: "eq.in", handled: "eq.false" }, { handled: true }); break;
      case "auto_send": {
        const [r] = await select("app_settings", { key: "eq.cities.followup" });
        await upsert("app_settings", [{ key: "cities.followup", value: { ...(r?.value || {}), auto_send: !!b.on }, updated_at: now }], { onConflict: "key" }); break;
      }
      case "profile": {
        const allowed = ["cost_monthly", "cost_note", "turnaround_days", "staff_hours", "delivery", "decision", "decision_note", "phone", "contact_name", "tier", "data_types", "formats", "notes", "portal_url", "profile_tier", "answer_summary", "next_step", "pay_method", "categories", "referrals"];
        const patch: any = Object.fromEntries(Object.entries(b.values || {}).filter(([k]) => allowed.includes(k)).map(([k, v]) => [k, v === "" ? null : v]));
        if (patch.cost_monthly != null) patch.cost_monthly = Number(patch.cost_monthly);
        if (patch.turnaround_days != null) patch.turnaround_days = Number(patch.turnaround_days);
        if (patch.staff_hours != null) patch.staff_hours = Number(patch.staff_hours);
        if (patch.decision) patch.decided_at = now;
        await update("municipalities", { muni_id: `eq.${b.muni_id}` }, { ...patch, updated_at: now }); break;
      }
      // the pull cycle: requested -> received; every pull is one list with its own ID
      case "pull_requested": {
        const [m] = await select("municipalities", { muni_id: `eq.${b.muni_id}`, select: "muni_id,source_id,channel" });
        if (!m?.source_id) throw new Error("city has no source id");
        const from = String(b.period_from), to = String(b.period_to);
        // a list ID is never reused: name it by the month the period ends; add a letter if that month already has a list
        const taken = new Set((await select("muni_pulls", { muni_id: `eq.${m.muni_id}`, select: "list_id" })).map((p: any) => p.list_id));
        let lid = `${m.source_id}-${to.slice(0, 7)}`; for (const x of "BCDEFG") { if (!taken.has(lid)) break; lid = `${m.source_id}-${to.slice(0, 7)}${x}`; }
        await upsert("muni_pulls", [{ list_id: lid, muni_id: m.muni_id, period_from: from, period_to: to, channel: m.channel || "email", requested_at: now, status: "requested", note: b.note || null, portal_ref: b.ref || null }], { onConflict: "list_id" });
        await update("municipalities", { muni_id: `eq.${m.muni_id}` }, { last_requested_at: now, updated_at: now }); break;
      }
      case "pull_received": {
        const [m] = await select("municipalities", { muni_id: `eq.${b.muni_id}`, select: "muni_id,cadence_days" });
        const open = await select("muni_pulls", { muni_id: `eq.${b.muni_id}`, status: "eq.requested", order: "requested_at.desc", limit: "1" });
        const records = b.records === "" || b.records == null ? null : Number(b.records);
        if (open[0]) await update("muni_pulls", { list_id: `eq.${open[0].list_id}` }, { status: records === 0 ? "nothing" : "received", received_at: now, records });
        const next = new Date(Date.now() + (m?.cadence_days || 60) * 864e5).toISOString().slice(0, 10);
        await update("municipalities", { muni_id: `eq.${b.muni_id}` }, { last_received_at: now, next_pull_at: next, updated_at: now }); break;
      }
      case "pull_website": return NextResponse.json({ ok: true, ...(await pullWebsite(String(b.muni_id), { only: b.only, pdf: b.pdf })) });
      case "portal_checked": await update("municipalities", { muni_id: `eq.${b.muni_id}` }, { portal_checked_at: now }); break;
      default: return NextResponse.json({ ok: false, error: "unknown action" }, { status: 400 });
    }
    return NextResponse.json({ ok: true });
  } catch (e: any) { return NextResponse.json({ ok: false, error: e.message }, { status: 500 }); }
}
