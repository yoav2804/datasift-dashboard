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

// Reading rules agreed with John on 2026-12-01 (claude/cities-reading-rules.md). Only the city's own words count:
// quoted text from our mail is cut first, a PDF is not data unless it is a list, a price inside a PDF is never guessed.
const QUOTE = /(\n\s*On .{0,200}wrote:|\n\s*From: |\n_{10,}|\n-{3,}\s*Original Message)[\s\S]*$/i;
export function classify(m: InMsg, direction: "out" | "in") {
  const s = lower(m.subject), own = (m.body || "").replace(QUOTE, ""), b = lower(own).slice(0, 6000), from = lower(m.from);
  const atts = (m.attachments || []).filter((a) => !/^(image\d*|outlook-|signature)/i.test(a.name) && !/\.(png|jpe?g|gif)$/i.test(a.name));
  const ext: any = {};
  const amounts = Array.from(new Set((own.match(/\$\s?\d[\d,]*(\.\d{2})?/g) || []).map((x) => Number(x.replace(/[^\d.]/g, ""))))).filter((x) => x > 0 && x < 100000);
  if (amounts.length) ext.amounts = amounts;
  const rate = own.match(/\$\s?(\d+(?:\.\d{2})?)\s*(?:per|an|\/)\s*(?:staff\s+)?hour/i) || own.match(/hourly rate[^$]{0,40}\$\s?(\d+(?:\.\d{2})?)/i);
  if (rate) ext.rate_per_hour = Number(rate[1]);
  // turnaround = time to deliver after a request; "logged within N days" and the 3-day Sunshine answer window are not turnaround (rule b)
  const tm = b.match(/(?:turnaround|deliver(?:ed|y)?|provide[d]?|produc(?:e|tion)|fulfill(?:ed)?)[^.]{0,60}?(\d+|one|two|three|four|five|six|seven|eight|nine|ten|fourteen|thirty)\s*(?:\(\d+\)\s*)?(business\s+|working\s+)?(day|week|month)s?/)
    || b.match(/(\d+|one|two|three|four|five|six|seven|eight|nine|ten|fourteen|thirty)\s*(?:\(\d+\)\s*)?(business\s+|working\s+)?(day|week|month)s?\s+(?:after|from|to (?:deliver|provide|produce))/);
  if (tm) { const nn = tm[1], unit = tm[3]; const n = Number(nn) || WORDNUM[nn] || 0; ext.days = unit === "week" ? n * 7 : unit === "month" ? n * 30 : n; ext.days_text = tm[0].slice(-60); }
  const hm = b.match(/(\d+(?:\.\d+)?)\s*(?:staff\s*|man\s*|labor\s*|research\s*)?hours?\s+of/); if (hm) ext.hours = Number(hm[1]);
  const rn = (m.subject + " " + own.slice(0, 800)).match(/(PRR\d{4}-\d+|#\s?\d{2}-\d{2,6}|request\s+(?:no\.?|number|#)\s*:?\s*([\w-]+))/i); if (rn) ext.request_no = rn[0].replace(/\s+/g, " ");
  if (atts.length) ext.attachments = atts.map((a) => a.name);
  if (PORTALS.test(m.from)) {
    const said = m.body.match(/regarding record request #?[\w-]+:?\s*([\s\S]{3,600}?)\s*(?:\*{5,}|\[View Request|View Request)/i);
    if (said) ext.city_message = said[1].replace(/\s+/g, " ").trim();
    const bd = b.match(/within\s+(\d+)\s*(?:to|-|–|or)?\s*(\d+)?\s*business days/);
    if (bd) ext.due_business_days = Number(bd[2] || bd[1]);
    const no = (m.subject + " " + m.body.slice(0, 600)).match(/#\s?(\d{2}-\d{2,6})/); if (no) ext.portal_ref = no[1];
  }
  const links = Array.from(new Set((m.body.match(/https?:\/\/[^\s<>()"\]]+\/documents\/\d+[^\s<>()"\]]*/g) || []))); if (links.length) ext.links = links;
  if (/no cost|free of charge|at no charge|there is no (cost|charge|fee)/.test(b)) ext.free = true;
  if (/(contact|available through|maintained by|reach out to|appropriate agency)[^\n]{0,80}(county|fire protection|district|state)/.test(b)) ext.referral = true;
  const pdfToRead = atts.some((a) => /\.pdf$/i.test(a.name));
  const dataFile = atts.some((a) => /\.(xlsx?|csv|zip|txt)$/i.test(a.name)) || atts.some((a) => /\.pdf$/i.test(a.name) && /(sheet|report|list|log|violations?|cases?|records)/i.test(a.name) && !/(response|letter|form|invoice|estimate|receipt|w-?9)/i.test(a.name));
  const payFirst = /once payment|upon (receipt of )?payment|payment (is|must be) (received|made)|payment link|paid (prior|before)|prepa(y|id)|deposit/.test(b);

  let kind: string;
  if (direction === "out") kind = /^re:/i.test(m.subject) && /follow(ing)?[ -]?up/i.test(own) ? "follow_up_sent" : /sunshine/i.test(m.subject) ? "request_sent" : "inquiry_sent";
  else if (/mailer-daemon|postmaster/.test(from) || /undeliverable|delivery status notification|address not found|message blocked/.test(s)) kind = "bounce";
  else if (/automatic reply|auto(matic)?[- ]?reply|out of (the )?office|autoreply/.test(s) || /^\W*(thank you for (contacting|your email)|i am (currently )?out of the office)/.test(b.trim())) kind = "auto_reply";
  else if (/the following form was submitted via your website/.test(b)) kind = "portal_confirmed";
  else if (PORTALS.test(from) && /document\(?s?\)? (has been |have been )?released|released to requester|records? (is|are) (now )?(ready|available)/.test(s + " " + b.slice(0, 500))) kind = "records_ready";   // portal says the files are up: alert + download links           // copy of our own web-form submission
  // every other email from a request portal (NextRequest, JustFOIA, ...) is about one request: read which kind it is
  else if (PORTALS.test(from)) kind =
    /has been submitted|submitted successfully|request (has been )?received via/.test(s + " " + b.slice(0, 300)) ? "portal_confirmed"
    : /has been closed|request (is|was) (now )?closed|closed your request/.test(s + " " + b.slice(0, 300)) ? "portal_closed"
    : /invoice|payment (is )?(due|required)|fee (is|of|estimate)/.test(b) ? "fee_quote"
    : "portal_message";   // "[External Message Added]": a message from city staff about the request
  else if (payFirst || ((amounts.length || rate) && /(fee|cost|charge|rate|invoice|estimate|per page|per hour|staff time)/.test(b) && !dataFile)) kind = "fee_quote";   // rule g: a PDF that waits for payment is a quote
  else if (dataFile || /please find (the )?attached (records|report|list|data|spreadsheet)|records (are|have been) (released|available|uploaded)|documents have been released|there were no (citations|violations|cases)/.test(b)) kind = "records";
  else if (/(list of|provide|send)[^.]{0,40}specific (property )?addresses|does not (maintain|have|keep|track)|do not (maintain|have|keep|track)|no (responsive|such) records|not (a )?record(s)? (we|that we) maintain|unable to provide|does not accommodate/.test(b)) kind = "denial";
  else if (/(submit|file|make|use)[^.]{0,30}(request|portal)[^.]{0,40}(through|via|on|at|using|link)|nextrequest|justfoia|govqa|mygov|request portal|cannot be fulfilled through email/.test(b)) kind = "portal_required";
  else if (/has been (submitted|received)|confirm(ing)? receipt|in receipt of your|we have received your request|request .{0,20}received|acknowledge (the )?receipt/.test(s + " " + b.slice(0, 500))) kind = "portal_confirmed";
  else kind = "reply";
  // rule f: an attached PDF must be read by a person/Claude before the profile is final; keep the message open
  if (direction === "in" && pdfToRead && kind !== "records") ext.read_attachment = true;
  return { kind, ext };
}

const EVENT: Record<string, string> = { request_sent: "request_sent", inquiry_sent: "inquiry_sent", follow_up_sent: "follow_up_sent", auto_reply: "auto_reply",
  portal_confirmed: "portal_confirmed", reply: "reply", fee_quote: "fee_requested", records: "records_received", records_ready: "records_ready", portal_message: "reply", portal_closed: "closed", denial: "closed", portal_required: "reply", bounce: "bounce" };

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
      handled: ["auto_reply", "portal_confirmed", "portal_closed", "request_sent", "inquiry_sent", "follow_up_sent"].includes(kind) || (kind === "portal_message" && !!ext.due_business_days) });
    out.new++; out.byKind[kind] = (out.byKind[kind] || 0) + 1;
    if (muni) {
      events.push({ muni_id: muni, at: m.date, kind: EVENT[kind], subject: m.subject, ref: m.id, detail: [ext.request_no, ext.amounts && `$${ext.amounts.join(", $")}`, ext.days_text, ext.attachments?.join(", ")].filter(Boolean).join(" · ") || null });
      // learn the office's domain from mail we sent to it
      if (direction === "out") for (const d of domainsOf(`${m.to} ${m.cc || ""}`)) if (!byDomain.has(d) && !/gmail|yahoo|outlook|hotmail/.test(d)) { byDomain.set(d, muni); profile.set(muni, { ...(profile.get(muni) || {}), addDomain: [...(profile.get(muni)?.addDomain || []), d] }); }
      const p = profile.get(muni) || {};
      if (kind === "fee_quote" && direction === "in") { p.decision = "needs_approval"; if (ext.amounts && !ext.rate_per_hour && ext.amounts.length === 1) p.amount = ext.amounts[0]; }
      if (ext.free && direction === "in" && kind !== "fee_quote") p.amount = 0;
      if (ext.days && direction === "in") p.days = ext.days;
      if (ext.hours && direction === "in") p.hours = ext.hours;
      if (kind === "portal_required" || kind === "portal_confirmed") p.delivery = "portal";
      if (kind === "records") p.delivery = p.delivery || (PORTALS.test(m.from) ? "portal" : "email");
      profile.set(muni, p);
    }
  }
  if (rows.length) await upsert("muni_messages", rows, { onConflict: "gmail_id" });
  if (events.length) await upsert("muni_events", events);
  // Portal emails update the request they are about (matched by the portal's request number, e.g. #26-749):
  //   submitted -> confirmed · staff message -> last message (+ "received, answer within N business days" -> due date)
  //   document released -> files waiting on the portal, with the download links · closed -> closed
  for (const r of rows.filter((x) => ["portal_confirmed", "portal_message", "records_ready", "portal_closed", "fee_quote"].includes(x.kind) && x.muni_id && x.extracted?.portal_ref)) {
    const no = r.extracted.portal_ref;
    const mine = await select("muni_pulls", { muni_id: `eq.${r.muni_id}`, order: "requested_at.desc" });
    let hit = mine.find((p: any) => p.portal_ref === no || String(p.note || "").includes(no));
    // a request John has not recorded yet: attach it to the newest open request without a number
    if (!hit && r.kind === "portal_confirmed") hit = mine.find((p: any) => p.status === "requested" && !p.portal_ref);
    if (!hit) continue;
    const patch: any = { portal_ref: no };
    if (r.kind === "portal_confirmed") patch.confirmed_at = r.at;
    if (r.kind === "portal_message" || r.kind === "fee_quote") { patch.last_city_message = r.extracted.city_message || r.subject; patch.last_city_message_at = r.at;
      if (r.extracted.due_business_days) { patch.acknowledged_at = r.at; patch.due_by = addBusinessDays(r.at, r.extracted.due_business_days); } }
    if (r.kind === "records_ready") { patch.ready_at = r.at; patch.download_urls = r.extracted.links || []; }
    if (r.kind === "portal_closed") patch.closed_at = r.at;
    await update("muni_pulls", { list_id: `eq.${hit.list_id}` }, patch);
  }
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

// N business days after a date (weekends skipped; city holidays are not known, so this can be a day or two early)
export function addBusinessDays(from: string, n: number) {
  const d = new Date(from); let left = n;
  while (left > 0) { d.setUTCDate(d.getUTCDate() + 1); const w = d.getUTCDay(); if (w !== 0 && w !== 6) left--; }
  return d.toISOString().slice(0, 10);
}
