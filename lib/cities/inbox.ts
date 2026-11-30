// City mail intake. Gmail messages arrive from the Apps Script that runs inside John's Gmail (see /cities/setup).
// Each message is matched to a municipality, classified, stored once (by Gmail id), mirrored into muni_events,
// and used to grow the city's profile. Nothing here sends mail.
import { select, upsert, update } from "../sb";

export type InMsg = { id: string; threadId: string; date: string; from: string; to: string; cc?: string; subject: string; body: string;
  attachments?: { name: string; size?: number; type?: string }[] };

const OURS = /tj\.?capital\.?re@gmail\.com/i;
const PORTALS = /(nextrequest\.com|justfoia\.com|civicplus\.com|govqa\.us|mycusthelp\.com|request\.justfoia|citizenserve)/i;
const lower = (s: any) => String(s ?? "").toLowerCase();
const domainsOf = (s: string) => Array.from(new Set((lower(s).match(/[a-z0-9._%+-]+@([a-z0-9.-]+\.[a-z]{2,})/g) || []).map((e) => e.split("@")[1])));
const WORDNUM: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, fourteen: 14, thirty: 30 };

export function classify(m: InMsg, direction: "out" | "in") {
  const s = lower(m.subject), b = lower(m.body).slice(0, 6000), from = lower(m.from);
  const atts = (m.attachments || []).filter((a) => !/^(image\d*|outlook-|signature)/i.test(a.name) && !/\.(png|jpe?g|gif)$/i.test(a.name));
  const ext: any = {};
  const amounts = Array.from(new Set((m.body.match(/\$\s?\d[\d,]*(\.\d{2})?/g) || []).map((x) => Number(x.replace(/[^\d.]/g, ""))))).filter((x) => x > 0 && x < 100000);
  if (amounts.length) ext.amounts = amounts;
  const dm = b.match(/(\d+|one|two|three|four|five|six|seven|eight|nine|ten|fourteen|thirty)\s*(?:\(\d+\)\s*)?(business\s+|working\s+)?(day|week|month)s?/);
  if (dm) { const n = Number(dm[1]) || WORDNUM[dm[1]] || 0; ext.days = dm[3] === "week" ? n * 7 : dm[3] === "month" ? n * 30 : n; ext.days_text = dm[0]; }
  const hm = b.match(/(\d+(?:\.\d+)?)\s*(?:staff\s*|man\s*|labor\s*|research\s*)?hours?/); if (hm) ext.hours = Number(hm[1]);
  const rn = (m.subject + " " + m.body.slice(0, 800)).match(/(PRR\d{4}-\d+|#\s?\d{2}-\d{2,6}|request\s+(?:no\.?|number|#)\s*:?\s*([\w-]+))/i); if (rn) ext.request_no = rn[0].replace(/\s+/g, " ");
  if (atts.length) ext.attachments = atts.map((a) => a.name);

  let kind: string;
  if (direction === "out") kind = /^re:/i.test(m.subject) && /follow(ing)?[ -]?up/i.test(m.body) ? "follow_up_sent" : /sunshine/i.test(m.subject) ? "request_sent" : "inquiry_sent";
  else if (/mailer-daemon|postmaster/.test(from) || /undeliverable|delivery status notification|address not found/.test(s)) kind = "bounce";
  else if (/automatic reply|auto(matic)?[- ]?reply|out of (the )?office|thank you for your email|autoreply/.test(s)) kind = "auto_reply";
  else if (atts.some((a) => /\.(xlsx?|csv|pdf|zip|txt)$/i.test(a.name) && !/invoice|estimate|receipt|w-?9|form/i.test(a.name))
        || /please find (the )?attached|attached (are|is) (the )?(records|report|list|data|spreadsheet)|records (are|have been) (released|available|uploaded)|documents have been released/.test(b)) kind = "records";
  else if (/no (responsive|such) records|does not (maintain|have|keep)|do not (maintain|have|keep) (a |any )?(list|records)|not (a )?record(s)? (we|that we) maintain|unable to provide/.test(b)) kind = "denial";
  else if (amounts.length || /invoice|estimate(d)? (cost|fee)|deposit|prepay|pre-pay|fee of|cost (will|would) be|research fee/.test(b)) kind = "fee_quote";
  else if (/has been (submitted|received)|confirmation|online form submittal|we have received your request|request .{0,20}received/.test(s + " " + b.slice(0, 400))) kind = "portal_confirmed";
  else if (/(submit|file|make) (a |your |the )?(request|records request).{0,40}(through|via|on|at|using) (our|the)|nextrequest|justfoia|govqa|request portal/.test(b)) kind = "portal_required";
  else kind = "reply";
  return { kind, ext };
}

const EVENT: Record<string, string> = { request_sent: "request_sent", inquiry_sent: "inquiry_sent", follow_up_sent: "follow_up_sent", auto_reply: "auto_reply",
  portal_confirmed: "portal_confirmed", reply: "reply", fee_quote: "fee_requested", records: "records_received", denial: "closed", portal_required: "reply", bounce: "bounce" };

export async function ingest(msgs: InMsg[]) {
  const munis = await select("municipalities", { select: "muni_id,name,domains,decision,cost_monthly" });
  const byDomain = new Map<string, string>();
  for (const m of munis) for (const d of m.domains || []) byDomain.set(lower(d), m.muni_id);
  const names = munis.map((m: any) => ({ id: m.muni_id, re: new RegExp(`\\b(city of |village of |town of )?${m.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/^St\.?\s/i, "(st\\.?|saint) ")}\\b`, "i") }))
    .sort((a: any, b: any) => b.re.source.length - a.re.source.length);
  const ids = msgs.map((m) => m.id);
  const known = new Set((ids.length ? await select("muni_messages", { gmail_id: `in.(${ids.join(",")})`, select: "gmail_id" }) : []).map((r: any) => r.gmail_id));
  const threads = Array.from(new Set(msgs.map((m) => m.threadId)));
  const threadMuni = new Map<string, string>();
  for (const r of threads.length ? await select("muni_messages", { thread_id: `in.(${threads.join(",")})`, select: "thread_id,muni_id", muni_id: "not.is.null" }) : []) threadMuni.set(r.thread_id, r.muni_id);

  const out = { received: msgs.length, new: 0, unmatched: 0, byKind: {} as Record<string, number> };
  const rows: any[] = [], events: any[] = [], profile = new Map<string, any>();
  // oldest first, so a thread's outbound message maps the replies that follow
  for (const m of [...msgs].sort((a, b) => a.date.localeCompare(b.date))) {
    if (known.has(m.id)) continue;
    const direction: "out" | "in" = OURS.test(m.from) ? "out" : "in";
    let muni = threadMuni.get(m.threadId);
    if (!muni) {
      const doms = direction === "out" ? domainsOf(`${m.to} ${m.cc || ""}`) : domainsOf(m.from);
      muni = doms.map((d) => byDomain.get(d) || byDomain.get(d.split(".").slice(-2).join("."))).find(Boolean);
    }
    if (!muni && (PORTALS.test(m.from) || direction === "out")) muni = names.find((n: any) => n.re.test(m.subject) || n.re.test(m.body.slice(0, 600)))?.id;
    if (muni) threadMuni.set(m.threadId, muni);
    const { kind, ext } = classify(m, direction);
    // mail we can't tie to a city office is not stored (keeps unrelated personal mail out of the database)
    if (!muni) { out.unmatched++; continue; }
    rows.push({ gmail_id: m.id, thread_id: m.threadId, muni_id: muni ?? null, direction, at: m.date, from_addr: m.from, to_addrs: m.to, cc_addrs: m.cc ?? null,
      subject: m.subject, body: m.body.slice(0, 20000), attachments: m.attachments || [], kind, extracted: ext,
      handled: ["auto_reply", "portal_confirmed", "request_sent", "inquiry_sent", "follow_up_sent"].includes(kind) });
    out.new++; out.byKind[kind] = (out.byKind[kind] || 0) + 1;
    if (muni) {
      events.push({ muni_id: muni, at: m.date, kind: EVENT[kind], subject: m.subject, ref: m.id, detail: [ext.request_no, ext.amounts && `$${ext.amounts.join(", $")}`, ext.days_text, ext.attachments?.join(", ")].filter(Boolean).join(" · ") || null });
      // learn the office's domain from mail we sent to it
      if (direction === "out") for (const d of domainsOf(`${m.to} ${m.cc || ""}`)) if (!byDomain.has(d) && !/gmail|yahoo|outlook|hotmail/.test(d)) { byDomain.set(d, muni); profile.set(muni, { ...(profile.get(muni) || {}), addDomain: [...(profile.get(muni)?.addDomain || []), d] }); }
      const p = profile.get(muni) || {};
      if (kind === "fee_quote") { p.decision = "needs_approval"; if (ext.amounts) p.amount = Math.max(...ext.amounts); }
      if (ext.days && direction === "in") p.days = ext.days;
      if (ext.hours && direction === "in") p.hours = ext.hours;
      if (kind === "portal_required" || kind === "portal_confirmed") p.delivery = "portal";
      if (kind === "records") p.delivery = p.delivery || (PORTALS.test(m.from) ? "portal" : "email");
      profile.set(muni, p);
    }
  }
  if (rows.length) await upsert("muni_messages", rows, { onConflict: "gmail_id" });
  if (events.length) await upsert("muni_events", events);
  for (const [id, p] of Array.from(profile)) {
    const cur = munis.find((m: any) => m.muni_id === id); const patch: any = {};
    if (p.addDomain?.length) patch.domains = Array.from(new Set([...(cur.domains || []), ...p.addDomain]));
    if (p.decision && ["open", "auto"].includes(cur.decision)) patch.decision = p.decision;
    if (p.amount != null && cur.cost_monthly == null) patch.cost_monthly = p.amount;
    if (p.days) patch.turnaround_days = p.days;
    if (p.hours) patch.staff_hours = p.hours;
    if (p.delivery) patch.delivery = p.delivery;
    if (Object.keys(patch).length) await update("municipalities", { muni_id: `eq.${id}` }, { ...patch, updated_at: new Date().toISOString() });
  }
  return out;
}
