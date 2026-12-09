// City lists -> texting (John, 2026-12-05). Downloading a city's file for texting = sending it:
// the batch is frozen (which properties, which phones, when, where) and those properties never go to texting again.
// A re-download returns the exact same file. Each row carries the list ID of the city pull it came from (DS Pull ID).
import { select, upsert, update } from "./sb";
import { readyForTextivo, ReadyRow } from "./ready";
import { contactsCsv, ContactInput } from "./contact-export";
import { postalCity } from "./skiptrace";

const title = (s: string) => s.toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase());
const MARKET: Record<string, string> = { "29189": "St. Louis County", "29510": "St. Louis City", "29183": "St. Charles County" };

// addresses of this city already sent to texting
export async function sentAddresses(muni_id: string) {
  return new Set((await select("texting_batch_rows", { muni_id: `eq.${muni_id}`, select: "address_norm" })).map((r: any) => r.address_norm as string));
}

// what is traced, sendable and not sent yet
export async function waiting(muni_id: string) {
  const [{ rows, notReady }, sent] = await Promise.all([readyForTextivo(muni_id), sentAddresses(muni_id)]);
  return { rows: rows.filter((r) => !sent.has(r.address_norm)), notReady, sent: sent.size };
}

function contact(r: ReadyRow, m: any, pullId: string): ContactInput {
  const source = m?.source_id || "CITY";
  const [first, ...rest] = r.owner.split(" ");
  return { propertyKey: `${source}|${r.address_norm}`, first, last: rest.join(" "),
    phones: r.phones.map((p) => ({ phone: p.phone, type: p.type || "Unknown" })),
    address: title(r.address_norm), city: postalCity(m?.name), state: "MO", zip: r.zip || ((m?.zips || []).length === 1 ? m.zips[0] : ""),
    mailing: r.mailing, absentee: r.absentee, record: `${r.why} (${r.status})`, lastInspection: r.last_seen,
    tags: [r.ai_hot ? "AI-HOT" : "", source, r.why === "Condemned" ? "city condemned" : r.why === "Citation" ? "city citation" : "city code violation"], aiReason: r.ai_hot ? r.ai_reasons : "",
    pullId, market: MARKET[m?.county_fips] || "", skipTrace: "Tracerfy (owner trace)", source };
}

// Freeze everything waiting for this city into one batch. how = "download" (normal) or "marked" (sent before this existed).
export async function createBatch(muni_id: string, opts: { platform?: string; sentAt?: string; how?: "download" | "marked"; note?: string } = {}) {
  const [[m], w, pulls] = await Promise.all([
    select("municipalities", { muni_id: `eq.${muni_id}`, select: "muni_id,name,source_id,county_fips,zips" }),
    waiting(muni_id),
    select("muni_property_pull", { muni_id: `eq.${muni_id}`, select: "address_norm,pull_id" })]);
  if (!m) throw new Error("unknown city " + muni_id);
  if (!w.rows.length) return { ok: false, error: "Nothing waiting for texting in this city" };
  const pullOf = new Map(pulls.map((p: any) => [p.address_norm, p.pull_id]));
  const sentAt = opts.sentAt ? new Date(opts.sentAt).toISOString() : new Date().toISOString();
  const base = `${m.source_id || muni_id.toUpperCase()}-TX-${sentAt.slice(0, 10)}`;
  const taken = new Set((await select("texting_batches", { batch_id: `like.${base}*`, select: "batch_id" })).map((b: any) => b.batch_id));
  let batch_id = base; for (let i = 2; taken.has(batch_id); i++) batch_id = `${base}-${i}`;
  const rows = w.rows.map((r) => {
    const pull = pullOf.get(r.address_norm) || `${m.source_id}`;
    return { batch_id, muni_id, address_norm: r.address_norm, pull_id: pull, phones: r.phones.map((p) => p.phone), ai_hot: r.ai_hot, contact: contact(r, m, pull) };
  });
  const { contacts, phones } = contactsCsv(rows.map((r) => r.contact));   // checks the one-row-per-property rule before anything is saved
  await upsert("texting_batches", [{ batch_id, muni_id, platform: opts.platform || "textivo", sent_at: sentAt, properties: contacts, phones,
    hot: rows.filter((r) => r.ai_hot).length, how: opts.how || "download", note: opts.note || null }]);
  await upsert("texting_batch_rows", rows);   // a property already sent (unique per city) makes this fail instead of sending it twice
  return { ok: true, batch_id, properties: contacts, phones };
}

// the same file again, from what was frozen
export async function batchCsv(batch_id: string, count = true) {
  const [b] = await select("texting_batches", { batch_id: `eq.${batch_id}` });
  if (!b) throw new Error("unknown batch " + batch_id);
  const rows = await select("texting_batch_rows", { batch_id: `eq.${batch_id}`, select: "contact", order: "address_norm.asc" });
  const { csv } = contactsCsv(rows.map((r: any) => r.contact));
  if (count) await update("texting_batches", { batch_id: `eq.${batch_id}` }, { downloads: (b.downloads || 0) + 1, last_downloaded_at: new Date().toISOString() });
  return { csv, filename: `texting_${batch_id}.csv` };
}
