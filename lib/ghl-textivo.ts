// Textivo -> GHL TJ Capital (Acquisitions), and the deal stages back (John, 2026-12-20).
//
// OUT (writes to GHL): a Textivo lead that reaches Qualified or later (pipeline stage Qualified, Appointment Set,
//   Appointment Completed, Offer Made, Under Contract, Closed, or lead stage qualified / meeting_booked) becomes a GHL contact
//   + one opportunity in Acquisitions · New Leads, tagged "Textivo Lead". Never twice:
//     - the phone is looked up in GHL first; an existing contact is reused (only the tag is added, nothing else is changed)
//     - an existing opportunity of that contact in Acquisitions is reused, not duplicated
//     - every lead has one row in ghl_textivo_links, written BEFORE any GHL call
//   Leads that were already qualified when this started are NOT created on their own: they wait as "backfill_pending".
//   A read-only pass links the ones GHL already has (the ~69 moved by hand); the rest are created only when John approves.
// BACK (read only): the GHL stage of every linked opportunity is read and recorded as Tracker results
//   (Under Contract -> contract, Won / Closed -> closed), so the Tracker shows doors per contract and per deal.
import { select, upsert, update } from "./sb";
import { tj, TJ } from "./foreclosure/ghl";
import { key, get as tget } from "./textivo";

const OPP_STAGES = ["Qualified", "Appointment Set", "Appointment Completed", "Offer Made", "Under Contract", "Closed"];
const LEAD_STAGES = ["qualified", "meeting_booked"];
export const TAG = "Textivo Lead";
const now = () => new Date().toISOString();
const digits = (p: string) => String(p || "").replace(/\D/g, "").slice(-10);

type Cand = { cid: string; phone: string; stage: string };

// every Textivo contact that is Qualified or later right now, from the synced copy
async function candidates(): Promise<Cand[]> {
  const [opps, contacts] = await Promise.all([
    select("textivo_raw", { kind: "eq.opportunity", select: "data" }),
    select("textivo_raw", { kind: "eq.contact", "data->>leadStage": `in.(${LEAD_STAGES.join(",")})`, select: "ext_id,data" })]);
  const by = new Map<string, Cand>();
  for (const { data: o } of opps as any[]) {
    if (!OPP_STAGES.includes(o?.stageName) || !o?.contactId) continue;
    by.set(String(o.contactId), { cid: String(o.contactId), phone: o.contactPhone || "", stage: o.stageName });
  }
  for (const c of contacts as any[]) if (!by.has(c.ext_id)) by.set(c.ext_id, { cid: c.ext_id, phone: c.data?.phone || "", stage: `lead: ${c.data?.leadStage}` });
  return Array.from(by.values());
}

async function settings() {
  const [r] = await select("app_settings", { key: "eq.ghl_textivo" }).catch(() => []);
  return (r?.value || null) as null | { started_at: string; enabled: boolean };
}

// First run: everything qualified today is the backlog (waits for approval); from now on new ones go to GHL by themselves.
async function init() {
  const s = await settings();
  if (s) return s;
  const cands = await candidates();
  await upsert("ghl_textivo_links", cands.map((c) => ({ textivo_contact_id: c.cid, phone: c.phone, textivo_stage: c.stage, state: "backfill_pending", updated_at: now() })),
    { onConflict: "textivo_contact_id", ignore: true });
  const v = { started_at: now(), enabled: true };
  await upsert("app_settings", [{ key: "ghl_textivo", value: v, updated_at: now() }], { onConflict: "key" });
  return v;
}

const nameOf = (c: any) => {
  const first = c.firstName && c.firstName !== "there" ? c.firstName : "";
  return { first: first || c.company || "", last: first ? c.lastName || "" : "", full: (first ? `${first} ${c.lastName || ""}` : c.company || c.name || "").trim() || c.phone };
};
const addressOf = (c: any) => c.customFields?.property_address_custom || [c.propertyAddress?.line1, c.address?.city, c.address?.state, c.address?.postalCode].filter(Boolean).join(", ");
const summaryOf = (c: any, stage: string) => {
  const f = c.customFields || {};
  return [`Textivo lead (${stage}).`, f.reason_for_selling && `Reason: ${f.reason_for_selling}.`, f.timeline && `Timeline: ${f.timeline}.`,
    f.property_condition && `Condition: ${f.property_condition}.`, f.asking_price && `Asking: ${f.asking_price}.`, f.open_to_call && `Open to a call: ${f.open_to_call}.`,
    f.batch && `List: ${f.batch}.`].filter(Boolean).join(" ");
};

// Looks the lead up in GHL by phone. create=false: read only (link what exists). create=true: create what is missing.
async function linkOne(k: string, row: any, create: boolean) {
  const j0 = await tget(k, `/contacts/${row.textivo_contact_id}`).catch(() => null);
  const c = j0 ? (j0.data ?? j0) : null;
  const contact = c || { phone: row.phone };
  const phone = contact.phone || row.phone;
  if (!phone) throw new Error("no phone on the Textivo contact");
  const nm = nameOf(contact), address = addressOf(contact);
  const patch: any = { phone, name: nm.full, updated_at: now() };

  // contact
  const d = await tj("GET", "contacts/search/duplicate", { locationId: TJ.location, number: phone }).catch(() => null);
  let ghlContact = d?.contact?.id || row.ghl_contact_id || null, how: string[] = [];
  if (ghlContact) {
    how.push("contact existed");
    if (create || row.state !== "backfill_pending") {
      const tags = Array.from(new Set([...(d?.contact?.tags || []), TAG]));
      if (!(d?.contact?.tags || []).includes(TAG)) await tj("PUT", `contacts/${ghlContact}`, {}, { tags });
    }
  } else {
    if (!create) return { ...patch, state: "backfill_pending", how: "not in GHL" };
    await update("ghl_textivo_links", { textivo_contact_id: `eq.${row.textivo_contact_id}` }, { state: "intent", updated_at: now() });
    const j = await tj("POST", "contacts/", {}, { locationId: TJ.location, firstName: nm.first || undefined, lastName: nm.last || undefined, name: nm.full, phone,
      address1: contact.propertyAddress?.line1 || undefined, city: contact.address?.city || undefined, state: contact.address?.state || undefined,
      postalCode: contact.address?.postalCode || undefined, tags: [TAG], source: "Textivo · Data Manager" });
    ghlContact = j.contact?.id; if (!ghlContact) throw new Error("GHL created no contact id");
    how.push("contact created");
  }
  patch.ghl_contact_id = ghlContact;

  // opportunity in Acquisitions
  const s = await tj("GET", "opportunities/search", { location_id: TJ.location, contact_id: ghlContact, status: "all", limit: 50 }).catch(() => ({ opportunities: [] }));
  const ex = (s.opportunities || []).find((o: any) => o.pipelineId === TJ.pipeline);
  if (ex) { patch.ghl_opportunity_id = ex.id; how.push("opportunity existed"); }
  else if (create || row.state !== "backfill_pending") {
    const j = await tj("POST", "opportunities/", {}, { locationId: TJ.location, pipelineId: TJ.pipeline, pipelineStageId: TJ.stage, status: "open",
      name: `${address || phone} | ${nm.full}`, contactId: ghlContact,
      customFields: [{ id: TJ.fields.propertyAddress, field_value: address }, { id: TJ.fields.aiSummary, field_value: summaryOf(contact, row.textivo_stage) }] });
    patch.ghl_opportunity_id = j.opportunity?.id; how.push("opportunity created");
  } else return { ...patch, state: "backfill_pending", how: how.concat("no opportunity in Acquisitions").join(", ") };
  return { ...patch, state: "done", how: how.join(", "), error: null };
}

async function runRows(rows: any[], create: boolean, budgetMs: number) {
  const k = await key(); const t0 = Date.now(); const out = { done: 0, linked_existing: 0, waiting: 0, failed: 0, more: false };
  for (const row of rows) {
    if (Date.now() - t0 > budgetMs) { out.more = true; break; }
    try {
      const p = await linkOne(k, row, create);
      await update("ghl_textivo_links", { textivo_contact_id: `eq.${row.textivo_contact_id}` }, p);
      if (p.state === "done") { out.done++; if (!/created/.test(p.how)) out.linked_existing++; } else out.waiting++;
    } catch (e: any) {
      out.failed++;
      await update("ghl_textivo_links", { textivo_contact_id: `eq.${row.textivo_contact_id}` }, { state: "failed", error: String(e.message).slice(0, 500), updated_at: now() });
    }
  }
  return out;
}

// New qualified leads -> GHL. Cheap when there is nothing new (one read of the synced copy). Safe to call after every sync.
export async function pushNewLeads(budgetMs = 60e3) {
  const s = await init();
  if (!s.enabled) return { skipped: "GHL sync is switched off" };
  const known = new Set((await select("ghl_textivo_links", { select: "textivo_contact_id" })).map((r: any) => r.textivo_contact_id));
  const fresh = (await candidates()).filter((c) => !known.has(c.cid));
  if (fresh.length) await upsert("ghl_textivo_links", fresh.map((c) => ({ textivo_contact_id: c.cid, phone: c.phone, textivo_stage: c.stage, state: "new", updated_at: now() })),
    { onConflict: "textivo_contact_id", ignore: true });
  // new ones, plus earlier failures (retried; the phone lookup makes a retry safe)
  const todo = await select("ghl_textivo_links", { state: "in.(new,failed,intent)", order: "created_at.asc", limit: "40" });
  return { new_leads: fresh.length, ...(await runRows(todo, true, budgetMs)) };
}

// Backlog: read only = link what GHL already has. approve = also create the rest (only when John presses the button).
export async function backfill(opts: { create: boolean; ids?: string[] }, budgetMs = 240e3) {
  await init();
  const q: Record<string, string> = { state: "eq.backfill_pending", order: "created_at.asc" };
  if (opts.ids?.length) q.textivo_contact_id = `in.(${opts.ids.join(",")})`;
  return runRows(await select("ghl_textivo_links", q), opts.create, budgetMs);
}

// GHL -> Tracker (read only): stage of every linked opportunity -> contract / closed results.
export async function pullDeals() {
  const links = await select("ghl_textivo_links", { ghl_opportunity_id: "not.is.null", select: "textivo_contact_id,phone,ghl_opportunity_id,ghl_stage,ghl_status" });
  if (!links.length) return { opportunities: 0, results: 0 };
  const pl = ((await tj("GET", "opportunities/pipelines", { locationId: TJ.location })).pipelines || []).find((p: any) => p.id === TJ.pipeline);
  const stageName = new Map<string, string>((pl?.stages || []).map((s: any) => [s.id, s.name]));
  // where each phone came from: the first PropStream export that had it
  const phones = Array.from(new Set(links.map((l: any) => l.phone).filter(Boolean)));
  const exp: any[] = [];
  for (let i = 0; i < phones.length; i += 100)
    exp.push(...await select("export_rows", { phone: `in.(${phones.slice(i, i + 100).map((p) => `"${p}"`).join(",")})`, bucket: "eq.new", select: "phone,property_id,batch_id" }));
  const batches = new Map((await select("export_batches", { approved: "eq.true", voided_at: "is.null", select: "batch_id,pull_id,created_at" })).map((b: any) => [b.batch_id, b]));
  const pulls = new Map((await select("pull_tasks", { select: "pull_id,profile_id" })).map((p: any) => [p.pull_id, p.profile_id]));
  const attr = new Map<string, any>();
  for (const e of exp) { const b: any = batches.get(e.batch_id); if (!b) continue; const prev = attr.get(digits(e.phone));
    if (!prev || b.created_at < prev.at) attr.set(digits(e.phone), { property_id: e.property_id, pull_id: b.pull_id, at: b.created_at }); }

  const rows: any[] = []; let read = 0;
  for (let i = 0; i < links.length; i += 4) await Promise.all(links.slice(i, i + 4).map(async (l: any) => {
    try {
      const o = (await tj("GET", `opportunities/${l.ghl_opportunity_id}`)).opportunity; read++;
      const st = stageName.get(o.pipelineStageId) || o.pipelineStageId || "";
      await update("ghl_textivo_links", { textivo_contact_id: `eq.${l.textivo_contact_id}` }, { ghl_stage: st, ghl_status: o.status, ghl_checked_at: now() });
      const ev = o.status === "won" || /closed|won|purchased|bought|acquired/i.test(st) ? ["contract", "closed"] : /contract/i.test(st) ? ["contract"] : [];
      const a = attr.get(digits(l.phone)) || {};
      for (const e of ev) rows.push({ ghl_location_id: TJ.location, ghl_contact_id: l.textivo_contact_id, ghl_opportunity_id: `tj:${l.ghl_opportunity_id}`, property_id: a.property_id || null,
        pull_id: a.pull_id || null, primary_profile_id: a.pull_id ? pulls.get(a.pull_id) || null : null, event: e, pipeline: "TJ Capital · Acquisitions", stage: st,
        occurred_at: o.lastStageChangeAt || o.updatedAt || now() });
    } catch { /* a deleted opportunity doesn't stop the others */ }
  }));
  if (rows.length) await upsert("outcomes", rows, { onConflict: "ghl_opportunity_id,event", ignore: true });
  return { opportunities: read, results: rows.length };
}

export async function status() {
  const [s, links] = await Promise.all([settings(), select("ghl_textivo_links", { select: "textivo_contact_id,phone,name,textivo_stage,state,how,ghl_stage,error,updated_at", order: "updated_at.desc" }).catch(() => [])]);
  return { settings: s, links };
}
