// Follow-up rules: a city that has not answered (an auto-reply or portal receipt is not an answer) gets ONE polite follow-up
// in the same thread after N days; if it still has not answered, it goes on the call list with a suggested script.
import { select, upsert } from "../sb";

export const ANSWERS = ["reply", "fee_quote", "records", "denial", "portal_required"];
export type Rules = { after_days: number; call_after_days: number; max_followups: number; auto_send: boolean };
export async function rules(): Promise<Rules> {
  const [r] = await select("app_settings", { key: "eq.cities.followup" });
  return { after_days: 5, call_after_days: 10, max_followups: 1, auto_send: false, ...(r?.value || {}) };
}
const days = (a: string, b = new Date().toISOString()) => (new Date(b).getTime() - new Date(a).getTime()) / 864e5;

export function followUpText(cityName: string, firstSent: string, subject: string) {
  const d = new Date(firstSent).toLocaleDateString("en-US", { month: "long", day: "numeric" });
  return {
    subject: /^re:/i.test(subject) ? subject : `Re: ${subject}`,
    body: `Hello,

I'm following up on my request sent on ${d} regarding ${cityName}'s property records (code enforcement / vacant / condemned properties).

Could you let me know whether these records are available, in what format, and if there is any cost or expected turnaround time? If it's easier, any existing export or report you already keep is perfectly fine; I don't need anything created.

Thank you for your help,
John Rosenberg
TJ Capital LLC
tjcapitalre@gmail.com`,
  };
}

// state per city, computed from stored mail
export async function cityStates() {
  const [munis, msgs, outbox, R] = await Promise.all([
    select("municipalities", {}), select("muni_messages", { order: "at.asc", select: "gmail_id,thread_id,muni_id,direction,at,kind,subject,to_addrs,cc_addrs,extracted,handled,from_addr,attachments" }),
    select("muni_outbox", { order: "created_at.asc" }), rules()]);
  const by = new Map<string, any[]>(); for (const m of msgs) if (m.muni_id) by.set(m.muni_id, [...(by.get(m.muni_id) || []), m]);
  return munis.map((m: any) => {
    const ms = by.get(m.muni_id) || [];
    const outs = ms.filter((x) => x.direction === "out");
    const firstOut = outs[0]; const lastOut = outs[outs.length - 1];
    const answers = ms.filter((x) => x.direction === "in" && ANSWERS.includes(x.kind));
    const lastAnswer = answers[answers.length - 1];
    const fus = outs.filter((x) => x.kind === "follow_up_sent").length + outbox.filter((o: any) => o.muni_id === m.muni_id && o.kind === "follow_up" && o.status === "sent" && !outs.some((x) => x.gmail_id === o.gmail_id)).length;
    const pendingOutbox = outbox.filter((o: any) => o.muni_id === m.muni_id && ["draft", "approved"].includes(o.status));
    const answeredAfterOut = lastAnswer && firstOut && lastAnswer.at > firstOut.at;
    let state = "not_contacted";
    if (firstOut) {
      const quiet = days(lastOut.at);
      if (answeredAfterOut) state = lastAnswer.kind === "records" ? "records" : lastAnswer.kind === "fee_quote" ? "fee" : lastAnswer.kind === "denial" ? "denied" : "answered";
      else if (fus >= R.max_followups && quiet >= R.call_after_days - R.after_days) state = "call";
      else if (fus < R.max_followups && days(firstOut.at) >= R.after_days) state = "follow_up_due";
      else state = "waiting";
    }
    const unread = ms.filter((x) => x.direction === "in" && !x.handled);
    return { m, ms, firstOut, lastOut, lastAnswer, fus, pendingOutbox, state, unread, waitedDays: firstOut ? Math.floor(days(firstOut.at)) : null };
  });
}

// create follow-up drafts (or approved ones when auto_send is on) for every city that is due; idempotent
export async function queueFollowUps() {
  const R = await rules(); const states = await cityStates(); const rows: any[] = [];
  for (const s of states) {
    if (!s.m.onboarded) continue;   // John, 2026-12-08: only cities we added by hand (onboarded) get follow-ups
    if (s.state !== "follow_up_due" || s.pendingOutbox.length) continue;
    const thread = s.lastOut; const t = followUpText(s.m.name, s.firstOut.at, thread.subject || "Public records request");
    const to = [thread.to_addrs, thread.cc_addrs].filter(Boolean).join(", ");
    rows.push({ muni_id: s.m.muni_id, thread_id: thread.thread_id, to_addrs: to, subject: t.subject, body: t.body, kind: "follow_up",
      status: R.auto_send ? "approved" : "draft", approved_at: R.auto_send ? new Date().toISOString() : null });
  }
  if (rows.length) await upsert("muni_outbox", rows);
  return { queued: rows.length, auto_send: R.auto_send };
}
