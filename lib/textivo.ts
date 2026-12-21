// Textivo.
// SYNC (read only): copies campaigns, campaign KPIs, messages, opt-outs, lists, contacts and opportunities into textivo_raw
//   exactly as the API returns them. A light version runs when a webhook arrives (live updates).
// PUSH (lib/textivo-push.ts): writes contacts and list membership only. Nothing here texts anyone or touches a campaign.
// The API key lives in Supabase Vault as 'textivo_api_key' and is read through the app_secret() function.
import { rpc, select, upsert, update } from "./sb";

const BASE = "https://app.textivo.io/api/v1";
const PAGE = 100;

// 'Data Manager server' = the Owner token with write access (added 2026-12-08); 'textivo_api_key' = the original read-only one.
export async function key(): Promise<string> {
  for (const name of ["Data Manager server", "textivo_api_key"]) {
    const k = await rpc<string>("app_secret", { p_name: name });
    if (k) return k;
  }
  throw new Error("Textivo key not found in Supabase Vault ('Data Manager server' or textivo_api_key)");
}

export async function get(k: string, path: string, params: Record<string, string> = {}) {
  const qs = new URLSearchParams(params).toString();
  const r = await fetch(`${BASE}${path}${qs ? `?${qs}` : ""}`, { headers: { "X-API-Key": k, Accept: "application/json" }, cache: "no-store" });
  if (!r.ok) throw new Error(`Textivo ${path}: ${r.status} ${(await r.text()).slice(0, 300)}`);
  return r.json();
}

// Every page of a list endpoint (cursor pagination), up to a safety cap.
export async function all(k: string, path: string, params: Record<string, string> = {}, maxPages = 200) {
  const out: any[] = [];
  let cursor: string | undefined;
  for (let i = 0; i < maxPages; i++) {
    const j = await get(k, path, { ...params, limit: String(PAGE), ...(cursor ? { cursor } : {}) });
    const rows = Array.isArray(j?.data) ? j.data : [];
    out.push(...rows);
    if (!j?.hasMore || !j?.nextCursor) break;
    cursor = j.nextCursor;
  }
  return out;
}

const idOf = (o: any) => String(o?.id ?? o?.phone ?? o?.number ?? o?.e164 ?? JSON.stringify(o).slice(0, 200));

async function store(kind: string, rows: any[]) {
  const now = new Date().toISOString();
  await upsert("textivo_raw", rows.map((d) => ({ kind, ext_id: idOf(d), data: d, fetched_at: now })), { onConflict: "kind,ext_id" });
  return rows.length;
}

// Write call (POST / PATCH). Retries rate limits and server hiccups; a 4xx answer is returned as an error at once.
export async function send(k: string, method: "POST" | "PATCH", path: string, body: any) {
  for (let i = 0; ; i++) {
    const r = await fetch(`${BASE}${path}`, { method, headers: { "X-API-Key": k, Accept: "application/json", "Content-Type": "application/json" }, body: JSON.stringify(body), cache: "no-store" });
    if (r.ok) return r.json();
    if ((r.status === 429 || r.status >= 500) && i < 4) { await new Promise((ok) => setTimeout(ok, Number(r.headers.get("retry-after")) * 1000 || 800 * 2 ** i)); continue; }
    const t = (await r.text()).slice(0, 300);
    throw new Error(r.status === 403 ? `Textivo refused ${method} ${path} (403): the API key needs write access. ${t}` : `Textivo ${method} ${path}: ${r.status} ${t}`);
  }
}

// light = a webhook arrived: only what changes minute to minute (recent messages, opt-outs, pipeline, campaign numbers).
export async function syncTextivo(opts: { light?: boolean } = {}) {
  const [run] = await upsert("textivo_sync_runs", [{ started_at: new Date().toISOString(), counts: opts.light ? { light: true } : null }], { returning: true });
  const counts: Record<string, any> = opts.light ? { light: true } : {};
  try {
    const k = await key();
    // Messages: everything on the first run, then the last 3 days again (late delivery statuses), from the last good run.
    // Light (a webhook arrived): only since the last good run, with 30 minutes of overlap for late statuses.
    const last = (await select("textivo_sync_runs", { ok: "eq.true", select: "started_at", order: "started_at.desc", limit: "1" }))[0];
    const lastAt = last ? new Date(last.started_at).getTime() : 0;
    const since = opts.light ? new Date(Math.max(lastAt - 30 * 60e3, Date.now() - 864e5)).toISOString()
      : last ? new Date(lastAt - 3 * 864e5).toISOString() : undefined;

    // active and archived campaigns (the archived filter alone returns only archived ones). Light: active only.
    const byId = new Map<string, any>();
    for (const c of [...(await all(k, "/campaigns")), ...(opts.light ? [] : await all(k, "/campaigns", { archived: "true" }).catch(() => []))]) byId.set(String(c.id), c);
    const campaigns = Array.from(byId.values());
    counts.campaigns = await store("campaign", campaigns);
    // KPIs: light = only campaigns that can still change (sending / paused / scheduled, or finished in the last 2 days)
    const live = (c: any) => !/completed|archived|cancel/i.test(String(c.status || "")) || Date.now() - new Date(c.completedAt || c.updatedAt || 0).getTime() < 2 * 864e5;
    const kpis: any[] = [];
    const want = opts.light ? campaigns.filter(live) : campaigns;
    for (let i = 0; i < want.length; i += 4) await Promise.all(want.slice(i, i + 4).map(async (c) => {
      try { const j = await get(k, `/campaigns/${c.id}/kpi`); kpis.push({ id: c.id, ...(j?.data ?? j) }); } catch { /* one campaign failing doesn't stop the run */ } }));
    counts.campaign_kpis = await store("campaign_kpi", kpis);
    counts.messages = await store("message", await all(k, "/messages", since ? { createdAfter: since } : {}, 500));
    counts.opt_outs = await store("opt_out", await all(k, "/opt-outs"));
    if (!opts.light) {
      counts.lists = await store("list", await all(k, "/lists"));
      counts.contacts = await store("contact", await all(k, "/contacts", {}, 500));
      counts.pipelines = await store("pipeline", await all(k, "/pipelines"));
    }
    counts.opportunities = await store("opportunity", await all(k, "/opportunities"));

    // feed the Tracker: only what this run fetched (messages, confirmed imports, results, opt-outs, city results)
    const tracker = await rpc("refresh_textivo", { p_since: run.started_at });
    await update("textivo_sync_runs", { run_id: `eq.${run.run_id}` }, { finished_at: new Date().toISOString(), ok: true, counts: { ...counts, tracker } });
    return { run_id: run.run_id, counts, tracker, since: since || "all" };
  } catch (e: any) {
    await update("textivo_sync_runs", { run_id: `eq.${run.run_id}` }, { finished_at: new Date().toISOString(), ok: false, counts, error: String(e.message).slice(0, 1000) });
    throw e;
  }
}

// A webhook arrived: one light sync at a time, at most every 2 minutes (a burst of replies = one sync).
// A sync still running (started, not finished, less than 5 minutes ago) also blocks a new one, so heavy texting days
// never stack syncs on top of each other.
export async function syncAfterWebhook() {
  const recent = (await select("textivo_sync_runs", { started_at: `gte.${new Date(Date.now() - 120e3).toISOString()}`, select: "run_id", limit: "1" }))[0];
  if (recent) return { skipped: "a sync ran in the last 2 minutes" };
  const running = (await select("textivo_sync_runs", { finished_at: "is.null", started_at: `gte.${new Date(Date.now() - 5 * 60e3).toISOString()}`, select: "run_id", limit: "1" }))[0];
  if (running) return { skipped: "a sync is still running" };
  return syncTextivo({ light: true });
}
