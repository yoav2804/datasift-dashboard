import { select, upsert, update } from "../sb";
import { rules } from "./followup";

// The request engine: every email city whose pull is due gets a Sunshine request for the period since its last pull.
// The request waits in the outbox as a draft until John approves it (or goes straight out if he turned automatic sending on).
// When Gmail sends it, the outbox route opens the pull (muni_pulls 'requested') with the period and the list ID.
const iso = (d: Date) => d.toISOString().slice(0, 10);
const nice = (s: string) => new Date(s + "T12:00:00Z").toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });

export function periodFor(m: any, lastTo?: string | null, today = new Date()) {
  const end = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 0));        // last day of the previous month
  const monthStart = iso(new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), 1)));
  let from = lastTo ? iso(new Date(new Date(lastTo + "T12:00:00Z").getTime() + 864e5)) : (m.backfill_from || monthStart);
  if (from > iso(end)) from = monthStart;
  return { from, to: iso(end) };
}

export function requestText(m: any, from: string, to: string, firstTime: boolean, have: string[] = []) {
  const contact = String(m.contact_name || "").split(/[,(]/)[0].trim();
  const hello = contact && !/clerk|team|department/i.test(contact) ? `Hi ${contact.split(" ")[0]},` : "Hello,";
  const subject = `Missouri Sunshine Law Request – ${m.name} Property Records, ${nice(from)} – ${nice(to)}`;
  const body = `${hello}

${firstTime ? "Thank you for your help so far." : "Thank you again for the records you sent last time."} Pursuant to the Missouri Sunshine Law, Chapter 610, RSMo, I would like to request existing public records for ${nice(from)} through ${nice(to)} relating to:

- Code enforcement and property maintenance violations
- Nuisance violations
- Vacant property registrations
- Condemned, dangerous, or unsafe properties
- Demolition records
- Failed occupancy inspections

${have.length ? `We already have ${have.map((x) => new Date(x + "T12:00:00Z").toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" })).join(" and ")} from you, so ${have.length > 1 ? "those months" : "that month"} can be skipped.

` : ""}The same format you used before is perfect${firstTime ? " (any existing report or export is fine; no custom report is needed)" : ""}, and separate files per month are fine.

If any fees would apply, please send me an estimate before doing any billable work.

Thank you,
John Rosenberg
TJ INVEST LLC
tj.capital.re@gmail.com`;
  return { subject, body };
}

export async function queuePullRequests(today = new Date()) {
  const R = await rules();
  const [cities, pulls, outbox, inbound] = await Promise.all([
    select("municipalities", { onboarded: "eq.true", channel: "eq.email", email_to: "not.is.null", select: "muni_id,name,source_id,profile_tier,decision,contact_name,email_to,next_pull_at,backfill_from,cadence_days" }),
    select("muni_pulls", { select: "muni_id,status,period_from,period_to" }),
    select("muni_outbox", { kind: "eq.pull_request", status: "in.(draft,approved)", select: "muni_id" }),
    select("muni_messages", { direction: "eq.in", kind: "in.(records,reply,fee_quote)", select: "muni_id,thread_id,at", order: "at.desc" })]);
  const rows: any[] = [], t = iso(today);
  for (const m of cities) {
    const free = ["top", "free_slow"].includes(m.profile_tier) || m.decision === "approved";
    if (!free || ["red_line", "declined"].includes(m.decision) || !m.source_id) continue;
    const mine = pulls.filter((p: any) => p.muni_id === m.muni_id);
    const heldFrom = mine.filter((p: any) => ["received", "nothing"].includes(p.status) && p.period_from).map((p: any) => p.period_from).sort()[0];
    const backfillDue = m.backfill_from && heldFrom && heldFrom > m.backfill_from;
    if (m.next_pull_at && m.next_pull_at > t && !backfillDue) continue;                   // not due yet (a pending 6-month backfill is due now)
    if (mine.some((p: any) => p.status === "requested")) continue;                         // already asked, waiting for the data
    if (outbox.some((o: any) => o.muni_id === m.muni_id)) continue;                        // a request is already waiting for approval
    const got = mine.filter((p: any) => ["received", "nothing"].includes(p.status) && p.period_from);
    const firstFrom = got.map((p: any) => p.period_from).sort()[0];
    // first time back to the backfill date (rule 18): if the months we hold start later, ask from the backfill date and name the months we already have
    const backfill = m.backfill_from && (!firstFrom || firstFrom > m.backfill_from);
    const lastTo = backfill ? null : mine.map((p: any) => p.period_to).filter(Boolean).sort().pop();
    const { from, to } = periodFor(m, lastTo, today);
    const have = backfill ? got.filter((p: any) => p.period_from >= from && p.period_from <= to).map((p: any) => p.period_from) : [];
    const { subject, body } = requestText(m, from, to, !got.length, have);
    const thread = inbound.find((x: any) => x.muni_id === m.muni_id)?.thread_id || null;   // reply where the clerk last wrote, so it reaches the same person
    rows.push({ muni_id: m.muni_id, thread_id: thread, to_addrs: m.email_to, subject, body, kind: "pull_request", period_from: from, period_to: to,
      status: R.auto_send ? "approved" : "draft", approved_at: R.auto_send ? new Date().toISOString() : null });
  }
  if (rows.length) await upsert("muni_outbox", rows);
  return { requests: rows.length };
}

// called when Gmail reports a pull request as sent: open the pull with its list ID
export async function openPull(item: any) {
  const [m] = await select("municipalities", { muni_id: `eq.${item.muni_id}`, select: "muni_id,source_id" });
  if (!m?.source_id || !item.period_from) return;
  const now = new Date().toISOString();
  await upsert("muni_pulls", [{ list_id: `${m.source_id}-${String(item.period_from).slice(0, 7)}`, muni_id: m.muni_id, period_from: item.period_from, period_to: item.period_to,
    channel: "email", requested_at: now, status: "requested", note: item.subject }], { onConflict: "list_id" });
  await update("municipalities", { muni_id: `eq.${m.muni_id}` }, { last_requested_at: now });
}
