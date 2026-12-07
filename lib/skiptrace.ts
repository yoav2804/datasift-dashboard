// Skip trace through Tracerfy's instant lookup API (POST /v1/api/trace/lookup/, up to 15 addresses per call).
// Picks properties from a city's skip queue (muni_skip_queue), never traces the same address twice,
// and stores the raw answer plus one row per phone. Nothing is sent to Textivo from here.
// The API key lives in Supabase Vault as 'tracerfy_api_key' and is read through app_secret().
import { rpc, select, upsert, update } from "./sb";

const LIVE = "https://tracerfy.com";
const SANDBOX = "https://mock.tracerfy.com";
export const MAX_PER_CALL = 15;
export const CREDITS_PER_HIT = 5;

async function key(): Promise<string> {
  const k = await rpc<string>("app_secret", { p_name: "tracerfy_api_key" });
  if (!k) throw new Error("Tracerfy key not found in Supabase Vault (tracerfy_api_key)");
  return k;
}

const title = (s: string) => s.toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase()).replace(/\b(N|S|E|W|Ne|Nw|Se|Sw)\b/g, (m) => m.toUpperCase());
export function e164(raw: any): string | null {
  const d = String(raw ?? "").replace(/\D/g, "");
  const ten = d.length === 11 && d.startsWith("1") ? d.slice(1) : d;
  return ten.length === 10 ? `+1${ten}` : null;
}
const bool = (v: any) => (v === true || v === "true" || v === 1 || v === "Y" || v === "yes" ? true : v === false || v === "false" || v === 0 || v === "N" || v === "no" ? false : null);

// The next properties to trace for a city: condemned first, then cited, then the most recent; skips anything already traced.
export async function pickQueue(muni_id: string, limit: number) {
  const [queue, done, muni, pending] = await Promise.all([
    select("muni_skip_queue", { muni_id: `eq.${muni_id}`, order: "is_condemned.desc,has_citation.desc,last_seen.desc,address_norm.asc" }),
    select("skip_results", { muni_id: `eq.${muni_id}`, select: "address_norm" }),
    select("municipalities", { muni_id: `eq.${muni_id}`, select: "name" }),
    select("skip_runs", { muni_id: `eq.${muni_id}`, provider: "eq.tracerfy-advanced", finished_at: "is.null", select: "addresses" })]);
  // already traced, or sent to Tracerfy and still waiting to be collected
  const seen = new Set([...done.map((r: any) => r.address_norm), ...pending.flatMap((r: any) => r.addresses || [])]);
  const city = postalCity(muni[0]?.name);
  return { city, remaining: queue.filter((q: any) => !seen.has(q.address_norm)).length,
    items: queue.filter((q: any) => !seen.has(q.address_norm)).slice(0, limit)
      .map((q: any) => ({ ...q, request: { address: title(q.address_norm), city, state: "MO", find_owner: true } })) };
}

export async function runSkipTrace(muni_id: string, limit: number, sandbox: boolean) {
  limit = Math.max(1, Math.min(MAX_PER_CALL, limit));
  const { items } = await pickQueue(muni_id, limit);
  if (!items.length) return { ok: true, items: 0, hits: 0, phones: 0, credits: 0, note: "Nothing left to trace for this city" };
  const [run] = await upsert("skip_runs", [{ muni_id, sandbox, items: items.length }], { returning: true });
  try {
    const k = await key();
    // One address per call: the batch form is not accepted by every Tracerfy server (the sandbox rejects arrays).
    const answers: any[] = [];
    for (const it of items) {
      const r = await fetch(`${sandbox ? SANDBOX : LIVE}/v1/api/trace/lookup/`, {
        method: "POST", cache: "no-store",
        headers: { Authorization: `Bearer ${k}`, "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(it.request) });
      const text = await r.text();
      if (r.status === 402) throw new Error("Tracerfy: not enough credits");
      if (!r.ok) { answers.push({ hit: false, error: `${r.status}: ${text.slice(0, 200)}` }); continue; }
      answers.push(JSON.parse(text));
    }
    if (answers.every((a) => a.error)) throw new Error(`Tracerfy: every lookup failed (${answers[0].error})`);

    const results: any[] = [], phones: any[] = [];
    items.forEach((it, idx) => {
      const a = answers[idx] ?? {};
      const persons: any[] = Array.isArray(a.persons) ? a.persons : [];
      results.push({ provider: "tracerfy", run_id: run.run_id, muni_id, address_norm: it.address_norm, request: it.request, response: a,
        hit: !!a.hit, persons: persons.length, credits: Number(a.credits_deducted ?? 0) });
      for (const p of persons) {
        const ma = p.mailing_address ?? {};
        for (const ph of Array.isArray(p.phones) ? p.phones : []) {
          const num = e164(typeof ph === "string" ? ph : ph.number ?? ph.phone);
          if (!num) continue;
          phones.push({ provider: "tracerfy", muni_id, address_norm: it.address_norm, phone: num,
            person_name: p.full_name ?? [p.first_name, p.last_name].filter(Boolean).join(" "),
            owner: bool(p.property_owner), deceased: bool(p.deceased), litigator: bool(p.litigator),
            phone_type: ph.type ?? ph.phone_type ?? null, carrier: ph.carrier ?? null,
            dnc: bool(ph.dnc), tcpa: bool(ph.tcpa), rank: ph.rank != null ? Number(ph.rank) : null,
            mailing_address: [ma.street, ma.city, ma.state, ma.zip].filter(Boolean).join(", ") || null });
        }
      }
    });
    // Sandbox answers are fake: keep them on the run only, so the real trace still picks these addresses later.
    if (!sandbox) {
      await upsert("skip_results", results, { onConflict: "provider,muni_id,address_norm" });
      await upsert("skip_phones", phones, { onConflict: "provider,muni_id,address_norm,phone" });
    }
    const summary = { items: items.length, hits: results.filter((x) => x.hit).length, phones: phones.length,
      credits: results.reduce((s, x) => s + (x.credits || 0), 0) };
    await update("skip_runs", { run_id: `eq.${run.run_id}` }, { ...summary, ...(sandbox ? { sample: { answers, phones } } : {}), ok: true, finished_at: new Date().toISOString() });
    return { ok: true, run_id: run.run_id, sandbox, ...summary };
  } catch (e: any) {
    await update("skip_runs", { run_id: `eq.${run.run_id}` }, { ok: false, error: String(e.message).slice(0, 500), finished_at: new Date().toISOString() });
    throw e;
  }
}

// ---------- Advanced trace: owner from property records (pierces LLCs / trusts), async queue ----------
// Submitted as a CSV to POST /v1/api/trace/ with trace_type=advanced and full_dataset=true, so each hit also carries
// DNC / TCPA / litigator / deceased / property_owner flags (5 credits per hit, 0 per miss).
const ADV = "tracerfy-advanced";
const csvCell = (v: any) => `"${String(v ?? "").replace(/"/g, '""')}"`;
const streetKey = (a: string) => String(a || "").toUpperCase().replace(/[^A-Z0-9 ]/g, " ").split(/\s+/).filter(Boolean).slice(0, 2).join(" ");

export async function submitAdvanced(muni_id: string, addresses: string[]) {
  const { city } = await pickQueue(muni_id, 0);
  const rows = addresses.slice(0, 100).map((a) => ({ address: title(a), city, state: "MO" }));
  if (!rows.length) throw new Error("No addresses given");
  const k = await key();
  const csv = "address,city,state\n" + rows.map((r) => [r.address, r.city, r.state].map(csvCell).join(",")).join("\n") + "\n";
  const fd = new FormData();
  fd.append("csv_file", new Blob([csv], { type: "text/csv" }), "trace.csv");
  for (const [f, v] of Object.entries({ address_column: "address", city_column: "city", state_column: "state", trace_type: "advanced", full_dataset: "true" })) fd.append(f, v);
  const r = await fetch(`${LIVE}/v1/api/trace/`, { method: "POST", body: fd, headers: { Authorization: `Bearer ${k}`, Accept: "application/json" }, cache: "no-store" });
  const text = await r.text();
  if (!r.ok) throw new Error(`Tracerfy ${r.status}: ${text.slice(0, 300)}`);
  const j = JSON.parse(text);
  const [run] = await upsert("skip_runs", [{ provider: ADV, trace_type: "advanced", muni_id, sandbox: false, items: rows.length, queue_id: String(j.queue_id), addresses }], { returning: true });
  return { ok: true, run_id: run.run_id, queue_id: j.queue_id, rows: rows.length, wait_seconds: j.estimated_wait_seconds, status: j.status };
}

// Collects a finished advanced queue into skip_results / skip_phones (provider 'tracerfy-advanced').
export async function collectAdvanced(run_id: number) {
  const [run] = await select("skip_runs", { run_id: `eq.${run_id}` });
  if (!run?.queue_id) throw new Error("Run has no queue id");
  const k = await key();
  const r = await fetch(`${LIVE}/v1/api/queue/${run.queue_id}`, { headers: { Authorization: `Bearer ${k}`, Accept: "application/json" }, cache: "no-store" });
  const text = await r.text();
  if (r.status === 409 || r.status === 202) return { ok: true, ready: false };
  if (!r.ok) throw new Error(`Tracerfy ${r.status}: ${text.slice(0, 300)}`);
  const recs: any[] = JSON.parse(text);
  if (!Array.isArray(recs)) return { ok: true, ready: false };
  // Tracerfy can answer [] while a queue is still filling: an empty answer counts only after 15 minutes
  if (!recs.length && Date.now() - new Date(run.started_at).getTime() < 15 * 60e3) return { ok: true, ready: false };
  const byKey = new Map<string, any[]>();
  for (const x of recs) byKey.set(streetKey(x.address), [...(byKey.get(streetKey(x.address)) || []), x]);

  const results: any[] = [], phones: any[] = [];
  for (const a of (run.addresses as string[]) || []) {
    const hits = byKey.get(streetKey(a)) || [];
    results.push({ provider: ADV, run_id, muni_id: run.muni_id, address_norm: a, request: { address: title(a) }, response: hits, hit: hits.length > 0, persons: hits.length, credits: hits.length ? CREDITS_PER_HIT : 0 });
    for (const x of hits) {
      const fd = x.full_dataset ?? {};
      const name = [x.first_name, x.last_name].filter(Boolean).join(" ");
      const mail = [x.mail_address, x.mail_city, x.mail_state].filter(Boolean).join(", ") || null;
      const base = { provider: ADV, muni_id: run.muni_id, address_norm: a, person_name: name, owner: fd.property_owner ?? true,
        deceased: bool(fd.deceased), litigator: bool(fd.litigator), mailing_address: mail };
      if (Array.isArray(fd.phones) && fd.phones.length) {
        for (const ph of fd.phones) { const num = e164(ph.number); if (num) phones.push({ ...base, phone: num, phone_type: ph.type ?? null, carrier: ph.carrier ?? null, dnc: bool(ph.dnc), tcpa: bool(ph.tcpa), rank: ph.rank != null ? Number(ph.rank) : null }); }
      } else {
        // no flags returned: keep the numbers (DNC unknown is fine: only litigators and landlines are left out)
        const cols = [["primary_phone", x.primary_phone_type], ...[1, 2, 3, 4, 5].map((i) => [`mobile_${i}`, "Mobile"]), ...[1, 2, 3].map((i) => [`landline_${i}`, "Landline"])];
        cols.forEach(([c, t], i) => { const num = e164(x[c as string]); if (num) phones.push({ ...base, phone: num, phone_type: t ?? null, carrier: null, dnc: null, tcpa: null, rank: i + 1 }); });
      }
    }
  }
  await upsert("skip_results", results, { onConflict: "provider,muni_id,address_norm" });
  await upsert("skip_phones", phones, { onConflict: "provider,muni_id,address_norm,phone" });
  const summary = { hits: results.filter((x) => x.hit).length, phones: phones.length, credits: results.reduce((s, x) => s + x.credits, 0) };
  await update("skip_runs", { run_id: `eq.${run_id}` }, { ...summary, ok: true, finished_at: new Date().toISOString(), sample: { raw_count: recs.length } });
  return { ok: true, ready: true, run_id, ...summary };
}

// The city name as it appears on a mailing address ("City of Berkeley" -> "Berkeley", "St. Louis City" -> "St. Louis").
export function postalCity(name?: string | null) {
  return String(name ?? "").replace(/^(City of|Village of|Town of)\s+/i, "").replace(/^(St\. Louis) City$/i, "$1");
}
