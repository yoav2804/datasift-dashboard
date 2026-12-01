import { NextResponse } from "next/server";
import { select, update, upsert } from "@/lib/sb";
// Dashboard actions (login cookie via middleware): approve / cancel follow-ups, edit a city profile, set its decision,
// mark incoming mail as handled, turn automatic sending on/off.
export async function POST(req: Request) {
  const b = await req.json().catch(() => ({}));
  const now = new Date().toISOString();
  try {
    switch (b.action) {
      case "approve": await update("muni_outbox", { id: `eq.${Number(b.id)}`, status: "eq.draft" }, { status: "approved", approved_at: now, ...(b.body ? { body: String(b.body) } : {}) }); break;
      case "approve_all": await update("muni_outbox", { status: "eq.draft", kind: "eq.follow_up" }, { status: "approved", approved_at: now }); break;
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
      default: return NextResponse.json({ ok: false, error: "unknown action" }, { status: 400 });
    }
    return NextResponse.json({ ok: true });
  } catch (e: any) { return NextResponse.json({ ok: false, error: e.message }, { status: 500 }); }
}
