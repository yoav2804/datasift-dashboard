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
  const [queue, done, muni] = await Promise.all([
    select("muni_skip_queue", { muni_id: `eq.${muni_id}`, order: "is_condemned.desc,has_citation.desc,last_seen.desc,address_norm.asc" }),
    select("skip_results", { muni_id: `eq.${muni_id}`, select: "address_norm" }),
    select("municipalities", { muni_id: `eq.${muni_id}`, select: "name" })]);
  const seen = new Set(done.map((r: any) => r.address_norm));
  const city = String(muni[0]?.name ?? "").replace(/^(City of|Village of|Town of)\s+/i, "");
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
