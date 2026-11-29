// GHL for TJ Capital (location vMI5E8oeXrVuAy8dGKPU), token in Vault as 'ghl_tjcapital_token'.
// Separate from lib/ghl.ts (the read-only key for the other account). Every write goes through fc_effects first.
import { rpc } from "../sb";

export const TJ = {
  location: "vMI5E8oeXrVuAy8dGKPU",
  pipeline: "D9CVwV7eg6gT76nF1Dub",           // Acquisitions
  stage: "16ed40c8-92b2-468c-ad15-6b250c8a598d", // New Leads
  tag: "Foreclosure Lead",
  fields: { aiSummary: "ZOcHybwbz0oxy50pmnsP", propertyAddress: "c4S2n45zPe4toGqqc15n" },
  pilotOpportunities: ["k02gsvN72dayoBWFcj24", "worhOYV18LMr1BYoYXen", "pbJzm8gLwXEinqnW0Z9f"],
};

let tok: string | null = null;
async function token() {
  if (tok) return tok;
  tok = await rpc<string>("app_secret", { p_name: "ghl_tjcapital_token" });
  if (!tok) throw new Error("GHL TJ Capital token not found in Vault (ghl_tjcapital_token)");
  return tok;
}

export async function tj(method: "GET" | "POST" | "PUT", path: string, params: Record<string, any> = {}, body?: any) {
  const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v != null).map(([k, v]) => [k, String(v)])).toString();
  for (let a = 0; a < 4; a++) {
    const r = await fetch(`https://services.leadconnectorhq.com/${path}${qs ? `?${qs}` : ""}`, {
      method, cache: "no-store",
      headers: { Authorization: `Bearer ${await token()}`, Version: "2021-07-28", Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined });
    if (r.status === 429 || r.status >= 500) { await new Promise((s) => setTimeout(s, 1500 * (a + 1))); continue; }
    const text = await r.text();
    let j: any = null; try { j = JSON.parse(text); } catch { j = { raw: text.slice(0, 300) }; }
    if (!r.ok) { const e: any = new Error(`GHL ${method} ${path}: ${r.status} ${text.slice(0, 300)}`); e.status = r.status; throw e; }
    return j;
  }
  throw new Error(`GHL ${method} ${path}: still failing after retries`);
}
