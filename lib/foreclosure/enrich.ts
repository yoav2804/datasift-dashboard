// Stage 2 for one verified case: Tracerfy owner trace -> GHL contact + opportunity (+ task) -> read-back.
// Every external effect is recorded in fc_effects under a unique key BEFORE it is attempted, and its returned id right after,
// so a retry resumes instead of duplicating. No messages are sent; DNC numbers get DND.
import { rpc, select, upsert, update } from "../sb";
import { tj, TJ } from "./ghl";

const CREDIT_BUDGET_PER_RUN = 60;          // Tracerfy credits (5 per hit); a run stops paid lookups beyond this
const up = (s: any) => String(s ?? "").toUpperCase().replace(/[^A-Z ]/g, " ").replace(/\s+/g, " ").trim();
const title = (s: string) => s.toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase());
const e164 = (raw: any) => { const d = String(raw ?? "").replace(/\D/g, ""); const t = d.length === 11 && d.startsWith("1") ? d.slice(1) : d; return t.length === 10 ? `+1${t}` : null; };
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const longDate = (iso: string) => { const [y, m, d] = iso.split("-").map(Number); return `${MONTHS[m - 1]} ${d}, ${y}`; };
const shortDate = (iso: string) => { const [, m, d] = iso.split("-").map(Number); return `${MONTHS[m - 1]} ${d}`; };
const chicagoToday = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" });

async function effect<T>(key: string, case_id: number, kind: string, request: any, run: () => Promise<{ id?: string | null; response?: any }>): Promise<{ state: string; id: string | null; response: any; reused: boolean }> {
  const [prev] = await select("fc_effects", { effect_key: `eq.${key}` });
  if (prev && prev.state === "done") return { state: "done", id: prev.external_id, response: prev.response, reused: true };
  if (prev && prev.state === "unknown") throw new Error(`${kind}: previous attempt has an unknown result; reconcile ${key} before retrying`);
  await upsert("fc_effects", [{ effect_key: key, case_id, kind, state: "intent", request, updated_at: new Date().toISOString() }], { onConflict: "effect_key" });
  try {
    const r = await run();
    await update("fc_effects", { effect_key: `eq.${key}` }, { state: "done", external_id: r.id ?? null, response: r.response ?? null, error: null, updated_at: new Date().toISOString() });
    return { state: "done", id: r.id ?? null, response: r.response, reused: false };
  } catch (e: any) {
    const timeout = /timeout|aborted|fetch failed/i.test(e.message);
    await update("fc_effects", { effect_key: `eq.${key}` }, { state: timeout ? "unknown" : "failed", error: String(e.message).slice(0, 500), updated_at: new Date().toISOString() });
    throw e;
  }
}

// situs city for the trace request (property city, not the owner's mailing city)
function situsParts(c: any, p: any) {
  const raw = p.raw_situs || p.situs || "";
  const street = raw.split(",")[0].replace(/\s+/g, " ").trim().replace(/\bAV$/i, "AVE").replace(/\bBL$/i, "BLVD");
  let city = "";
  if (c.jurisdiction === "29510") city = "Saint Louis";
  else if (c.jurisdiction === "29183") city = String(p.alt_city || "").replace(/^(City|Town|Village) of\s+/i, "");
  else city = String(p.alt_city || "");
  if (!city || /UNINC/i.test(city)) {
    city = "";
    const m = String(p.owner_mailing || "").toUpperCase();   // owner-occupied: the mailing city is the postal city of the situs
    if (m.startsWith(up(street).split(" ").slice(0, 2).join(" ")) || (p.situs_zip && m.includes(String(p.situs_zip)))) city = m.split(",")[1]?.replace(/\b(MO|MISSOURI)\b/, "").replace(/\d+/g, "").trim() || "";
  }
  return { street: title(street), city: title(city || (c.jurisdiction === "29183" ? "Saint Charles" : "Saint Louis")), zip: p.situs_zip || "" };
}

export function aiSummary(owners: string[], address: string, c: any) {
  const who = owners.length > 1 ? `${owners.slice(0, -1).join(", ")} and ${owners[owners.length - 1]} own` : `${owners[0]} owns`;
  const s1 = `${who} the home at ${address.split(",")[0]}.`;
  if (!c.sale_date) return s1;
  const today = chicagoToday();
  const days = Math.round((new Date(c.sale_date + "T12:00:00Z").getTime() - new Date(today + "T12:00:00Z").getTime()) / 864e5);
  const t = c.sale_time ? ` at ${String(c.sale_time).toLowerCase().replace(/\s*([ap])\.?m\.?/, " $1.m.")}` : "";
  if (c.sale_status === "cancelled") return `${s1} The foreclosure auction was cancelled.`;
  if (days < 0) return `${s1} The advertised auction date, ${longDate(c.sale_date)}, has passed; the sale result is not confirmed.`;
  if (days === 0) return `${s1} The foreclosure auction is scheduled for today, ${longDate(c.sale_date)}${t}.`;
  return `${s1} The foreclosure auction is scheduled for ${longDate(c.sale_date)}${t}, ${days} days from ${shortDate(today)}.`;
}

export async function enrichCase(case_id: number, opts: { dry?: boolean } = {}) {
  const log: string[] = [];
  const [c] = await select("fc_cases", { case_id: `eq.${case_id}` });
  if (!c) throw new Error("case not found");
  if (c.property_status !== "resolved" || c.ownership_status !== "match") return { case_id, held: true, reason: `property ${c.property_status} / owner ${c.ownership_status}: ${c.review_question ?? ""}` };
  if (c.sale_status === "cancelled") return { case_id, held: true, reason: "sale cancelled" };
  const [p] = await select("fc_parcels", { case_id: `eq.${case_id}`, decision: "eq.accepted" });
  const [raw] = await select("fc_notices", { case_id: `eq.${case_id}`, order: "posted_date.desc", limit: "1", select: "ad_id,url" });

  // verified owners, in the ad's spelling (proper case), each tied to an assessor owner name
  const owners: string[] = (c.borrowers || []).filter((b: string) => {
    const parts = up(b).split(" "); const last = parts[parts.length - 1];
    return (p.owner_names || []).some((o: string) => up(o).split(" ").includes(last));
  });
  if (!owners.length) return { case_id, held: true, reason: "no verified owner name" };
  const sp = situsParts(c, { ...p, alt_city: p.alt_ids?.city ?? null });
  const zip = sp.zip ? ` ${sp.zip}` : "";
  const address = `${sp.street}, ${sp.city}, MO${zip}`;
  log.push(`property: ${address} (parcel ${p.parcel_id})`);

  // 1. Tracerfy owner lookup on the situs (one paid lookup per case + address; cached by the effect key)
  const spent = (await select("fc_effects", { kind: "eq.trace", state: "eq.done", created_at: `gte.${new Date(Date.now() - 864e5).toISOString()}`, select: "response" }))
    .reduce((s: number, e: any) => s + Number(e.response?.credits_deducted ?? 0), 0);
  if (spent >= CREDIT_BUDGET_PER_RUN) return { case_id, held: true, reason: `credit budget reached (${spent})` };
  const traceKey = `trace:tracerfy:${p.parcel_ns}:${p.parcel_id}:${owners.map(up).join("|")}`;
  if (opts.dry) return { case_id, dry: true, would: { trace: { address: sp.street, city: sp.city, state: "MO", zip: sp.zip }, owners, summary: aiSummary(owners, address, c) } };
  const tr = await effect(traceKey, case_id, "trace", { address: sp.street, city: sp.city, state: "MO", zip: sp.zip, find_owner: true }, async () => {
    const k = await rpc<string>("app_secret", { p_name: "tracerfy_api_key" });
    const r = await fetch("https://tracerfy.com/v1/api/trace/lookup/", { method: "POST", cache: "no-store",
      headers: { Authorization: `Bearer ${k}`, "Content-Type": "application/json" }, body: JSON.stringify({ address: sp.street, city: sp.city, state: "MO", zip: sp.zip || undefined, find_owner: true }) });
    const text = await r.text();
    if (!r.ok) throw new Error(`Tracerfy ${r.status}: ${text.slice(0, 200)}`);
    const j = JSON.parse(text);
    return { id: j.meta?.request_id ?? null, response: j };
  });
  log.push(tr.reused ? "trace: reused earlier result (no new credits)" : `trace: ${tr.response?.persons_count ?? 0} people, ${tr.response?.credits_deducted ?? 0} credits`);

  // 2. match provider people to verified owners only (surname + first name/initial); never take relatives or residents
  const persons: any[] = tr.response?.persons || [];
  const matches = owners.map((o) => {
    const parts = up(o).split(" "); const first = parts[0], last = parts[parts.length - 1];
    const person = persons.find((x) => up(x.last_name) === last && (up(x.first_name) === first || up(x.first_name)[0] === first[0]));
    const phones = (person?.phones || []).map((ph: any) => ({ phone: e164(ph.number), type: ph.type ?? null, dnc: ph.dnc ?? null, tcpa: ph.tcpa ?? null, rank: ph.rank ?? null }))
      .filter((x: any) => x.phone).sort((a: any, b: any) => (a.rank ?? 99) - (b.rank ?? 99));
    return { owner: o, person: person ? person.full_name : null, primary: phones[0] ?? null, mobile: phones.find((x: any) => /mobile|wireless/i.test(x.type || "")) ?? null, phones };
  });
  const lead = matches.find((m) => m.primary) ?? matches[0];
  const others = persons.filter((x) => !matches.some((m) => m.person === x.full_name)).map((x) => x.full_name);
  if (others.length) log.push(`not used (not a verified owner): ${others.length} other people`);
  const hasMobile = !!lead.mobile;
  const dnd = lead.primary?.dnc === true;
  await update("fc_cases", { case_id: `eq.${case_id}` }, { phone_status: !lead.primary ? "no_phone" : lead.primary.dnc === true ? "primary_dnc" : lead.primary.dnc == null ? "screening_unknown" : hasMobile ? "mobile" : "landline_only", updated_at: new Date().toISOString() });
  log.push(`owner phone: ${lead.primary ? `${lead.primary.type ?? "?"}${lead.primary.dnc ? ", DNC" : lead.primary.dnc == null ? ", DNC unknown" : ", clean"}` : "none"}${hasMobile && lead.mobile !== lead.primary ? " (+ separate mobile)" : ""}`);

  // 3. GHL contact: reuse by phone if it is the same person, else create
  const [first, ...rest] = lead.owner.split(" ");
  const contact = await effect(`ghl_contact:${TJ.location}:${case_id}:${up(lead.owner)}`, case_id, "ghl_contact", { name: lead.owner }, async () => {
    if (lead.primary) {
      const d = await tj("GET", "contacts/search/duplicate", { locationId: TJ.location, number: lead.primary.phone }).catch(() => null);
      const ex = d?.contact;
      if (ex) {
        const same = up(ex.lastName || ex.contactName || "").includes(up(rest[rest.length - 1] || ""));
        if (!same) throw new Error(`phone already belongs to another GHL contact (${ex.id}); needs reconciliation`);
        const tags = Array.from(new Set([...(ex.tags || []), TJ.tag]));
        await tj("PUT", `contacts/${ex.id}`, {}, { tags, ...(dnd ? { dnd: true } : {}) });
        return { id: ex.id, response: { reused: true } };
      }
    }
    const j = await tj("POST", "contacts/", {}, { locationId: TJ.location, firstName: first, lastName: rest.join(" "), name: lead.owner,
      ...(lead.primary ? { phone: lead.primary.phone } : {}), tags: [TJ.tag], ...(dnd ? { dnd: true } : {}), source: "Data Manager foreclosure intake" });
    return { id: j.contact?.id, response: { created: true } };
  });
  log.push(`contact: ${contact.reused ? "already done" : contact.response?.reused ? "reused existing" : "created"} ${contact.id}`);

  // 4. opportunity: one per case; reuse an existing open/closed one for this contact + address
  const summary = aiSummary(owners, address, c);
  const opp = await effect(`ghl_opp:${TJ.location}:${case_id}`, case_id, "ghl_opportunity", { name: `${address} | ${lead.owner}` }, async () => {
    const s = await tj("GET", "opportunities/search", { location_id: TJ.location, contact_id: contact.id, status: "all", limit: 50 }).catch(() => ({ opportunities: [] }));
    const ex = (s.opportunities || []).find((o: any) => up(o.name).includes(up(sp.street)));
    if (ex) return { id: ex.id, response: { reused: true } };
    const j = await tj("POST", "opportunities/", {}, { locationId: TJ.location, pipelineId: TJ.pipeline, pipelineStageId: TJ.stage, status: "open",
      name: `${address} | ${lead.owner}`, contactId: contact.id,
      customFields: [{ id: TJ.fields.propertyAddress, field_value: address }, { id: TJ.fields.aiSummary, field_value: summary }] });
    return { id: j.opportunity?.id, response: { created: true } };
  });
  log.push(`opportunity: ${opp.reused ? "already done" : opp.response?.reused ? "reused existing" : "created"} ${opp.id}`);

  // 5. exactly one research task when there is no usable mobile
  let task: any = null;
  if (!hasMobile) {
    task = await effect(`ghl_task:${TJ.location}:${case_id}:mobile`, case_id, "ghl_task", {}, async () => {
      const due = new Date(Date.now() + 2 * 864e5).toISOString();
      const j = await tj("POST", `contacts/${contact.id}/tasks`, {}, { title: `Find mobile for ${lead.owner}`, completed: false, dueDate: due,
        body: `Foreclosure lead ${address}. Tracer returned ${lead.primary ? `only a ${lead.primary.type ?? "non-mobile"} number` : "no phone"} for the verified owner. Research a mobile manually (no outreach from this task).` });
      return { id: j.task?.id ?? j.id, response: { created: true } };
    });
    log.push(`task: ${task.id}`);
  }

  // 6. read back what GHL actually holds
  const o = (await tj("GET", `opportunities/${opp.id}`)).opportunity;
  const ct = (await tj("GET", `contacts/${contact.id}`)).contact;
  const cf = (o.customFields || []).reduce((m: any, f: any) => ({ ...m, [f.id]: f.fieldValueString ?? f.fieldValue ?? f.field_value ?? f.value }), {});
  const checks = {
    location: o.locationId === TJ.location, pipeline: o.pipelineId === TJ.pipeline, stage: o.pipelineStageId === TJ.stage, contact: o.contactId === contact.id,
    tag: (ct.tags || []).map((t: string) => t.toLowerCase()).includes(TJ.tag.toLowerCase()),
    phone: lead.primary ? e164(ct.phone) === lead.primary.phone : !ct.phone,
    dnd: dnd ? ct.dnd === true : true,
    address: cf[TJ.fields.propertyAddress] === address, summary: cf[TJ.fields.aiSummary] === summary,
  };
  const ok = Object.values(checks).every(Boolean);
  await update("fc_cases", { case_id: `eq.${case_id}` }, { updated_at: new Date().toISOString() });
  return { case_id, ok, address, ad: raw?.url, owners, lead: lead.owner, phone: lead.primary ? { type: lead.primary.type, dnc: lead.primary.dnc, last4: lead.primary.phone!.slice(-4) } : null,
    contact_id: contact.id, opportunity_id: opp.id, task_id: task?.id ?? null, summary, checks, log };
}
