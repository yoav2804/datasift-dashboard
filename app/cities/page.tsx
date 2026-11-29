import Nav from "../nav";
import { select } from "@/lib/sb";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Municipalities: every city and county office we can get First-to-Market records from (code violations, vacant, condemned, taxes).
// Status comes only from what actually happened by email / portal (muni_events). Nothing here sends anything.
const n = (v: any) => (v ?? 0).toLocaleString();
const day = (s?: string) => (s ? s.slice(0, 10) : "–");
const MKT: Record<string, string> = { "29189": "St. Louis County", "29183": "St. Charles", "29510": "St. Louis City" };
const TIER: Record<string, string> = { A: "A · self-serve", B: "B · standing report", C: "C · request each time", D: "D · no data / not worth it", unknown: "not known yet" };
const SENT = ["inquiry_sent", "request_sent", "follow_up_sent", "portal_confirmed"];
const ANSWER = ["reply", "fee_requested", "records_received"];

// weekdays between two dates (Missouri's 3-business-day rule); holidays not counted
function bizDays(from: string, to = new Date().toISOString()) {
  let d = new Date(from.slice(0, 10) + "T12:00:00Z"); const end = new Date(to.slice(0, 10) + "T12:00:00Z"); let k = 0;
  while (d < end) { d = new Date(d.getTime() + 864e5); const w = d.getUTCDay(); if (w !== 0 && w !== 6) k++; }
  return k;
}

type Ev = { muni_id: string; at: string; kind: string; subject: string; ref: string; detail: string };
function statusOf(evs: Ev[]) {
  const last = (kinds: string[]) => evs.filter((e) => kinds.includes(e.kind)).map((e) => e.at).sort().pop();
  const sent = last(SENT), ans = last(ANSWER), recs = last(["records_received"]), fee = last(["fee_requested"]), closed = last(["closed"]);
  if (!sent) return { key: "none", label: "Not contacted", cls: "muted", rank: 5, sent, ans, recs };
  if (recs && recs >= sent) return { key: "records", label: "Records received", cls: "ok", rank: 4, sent, ans, recs };
  if (fee && fee >= sent) return { key: "fee", label: "Fee requested: needs your OK", cls: "warn", rank: 0, sent, ans, recs };
  if (ans && ans >= sent) return { key: "replied", label: "Replied", cls: "ok", rank: 3, sent, ans, recs };
  if (closed && closed >= sent) return { key: "closed", label: "Closed by the city", cls: "warn", rank: 1, sent, ans, recs };
  const b = bizDays(sent);
  return b >= 3 ? { key: "followup", label: `Follow-up due (${b} business days)`, cls: "warn", rank: 1, sent, ans, recs }
               : { key: "waiting", label: `Waiting (${b} of 3 business days)`, cls: "wait", rank: 2, sent, ans, recs };
}

export default async function Cities() {
  const [munis, events, zips] = await Promise.all([
    select("municipalities", { order: "county_fips.asc,name.asc" }),
    select<Ev>("muni_events", { order: "at.asc" }),
    select("zip_priorities", { select: "zip,deals_6mo,doors_per_deal,market_fips" })]);
  const zipDeals = new Map<string, number>(zips.map((z: any) => [String(z.zip), Number(z.deals_6mo) || 0]));
  const byMuni = new Map<string, Ev[]>();
  for (const e of events) byMuni.set(e.muni_id, [...(byMuni.get(e.muni_id) || []), e]);

  const rows = munis.map((m: any) => {
    const evs = byMuni.get(m.muni_id) || [];
    const targetZips = (m.zips || []).filter((z: string) => zipDeals.has(z));
    const weight = targetZips.reduce((s: number, z: string) => s + (zipDeals.get(z) || 0), 0);
    const contacts: any[] = m.contacts || [];
    const badContacts = contacts.filter((c) => c.status !== "ok");
    return { m, evs, st: statusOf(evs), targetZips, weight, contacts, badContacts };
  }).sort((a: any, b: any) => a.st.rank - b.st.rank || b.weight - a.weight || a.m.name.localeCompare(b.m.name));

  const count = (k: string) => rows.filter((r: any) => r.st.key === k).length;
  const contacted = rows.filter((r: any) => r.st.key !== "none").length;
  const gaps = rows.filter((r: any) => r.st.key === "none" && r.weight > 0).sort((a: any, b: any) => b.weight - a.weight);
  const tiers = ["A", "B", "C", "D", "unknown"].map((t) => [t, rows.filter((r: any) => (r.m.tier || "unknown") === t).length] as const);

  return (<>
    <Nav on="Cities" />
    <h1>Cities</h1>
    <p className="sub">Every municipality and county office we can get First-to-Market records from (code violations, vacant, condemned, tax).
      The goal is to move each one up a tier: <b>A</b> self-serve (portal, open data, export), <b>B</b> a standing report they send us regularly, <b>C</b> a request each time, <b>D</b> no data or not worth it.
      Status comes only from what actually happened by email or portal. Missouri's Sunshine Law gives an office 3 business days to respond.</p>
    <div className="grid">
      <div className="stat"><div className="big">{n(contacted)} / {n(rows.length)}</div><div className="muted">contacted</div></div>
      <div className="stat"><div className="big">{n(count("followup") + count("fee"))}</div><div className="muted">need action (follow-up due or fee)</div></div>
      <div className="stat"><div className="big">{n(count("waiting"))}</div><div className="muted">waiting, within 3 business days</div></div>
      <div className="stat"><div className="big">{n(count("replied") + count("records"))}</div><div className="muted">replied or records received</div></div>
    </div>
    <p className="muted">By tier: {tiers.map(([t, c]) => `${TIER[t]}: ${c}`).join(" · ")}</p>

    {gaps.length > 0 && (<><h2>Not contacted yet, in our target ZIPs</h2>
      <p className="sub">Ranked by investor deals in the last 6 months in their ZIPs (DataSift). These are the coverage gaps.</p>
      <div className="tablewrap"><table><thead><tr><th>Municipality</th><th>Market</th><th>Target ZIPs</th><th>Deals (6 mo) in those ZIPs</th></tr></thead><tbody>
        {gaps.map((r: any) => <tr key={r.m.muni_id}><td><b>{r.m.name}</b></td><td>{MKT[r.m.county_fips]}</td><td>{r.targetZips.join(", ")}</td><td>{n(r.weight)}</td></tr>)}
      </tbody></table></div></>)}

    <h2>All municipalities</h2>
    <p className="sub">Action needed first, then waiting, replied, records received, and not contacted. Deals = investor deals in the last 6 months in the municipality's target ZIPs (ZIPs shared by several cities count for each).</p>
    <div className="tablewrap"><table><thead><tr><th>Municipality</th><th>Market</th><th>Status</th><th>Tier</th><th>Channel</th><th>Last sent</th><th>Last answer</th><th>Records</th><th>Target ZIPs</th><th>Deals (6 mo)</th><th>Contacts</th><th>History</th></tr></thead><tbody>
      {rows.map((r: any) => (<tr key={r.m.muni_id}>
        <td><b>{r.m.name}</b>{r.m.notes && <div className="muted" style={{ maxWidth: 320 }}>{r.m.notes}</div>}</td>
        <td>{MKT[r.m.county_fips]}</td>
        <td><span className={`tag ${r.st.cls}`}>{r.st.label}</span></td>
        <td>{TIER[r.m.tier || "unknown"]}</td>
        <td>{r.m.channel || "–"}{r.m.portal_url && <> · <a href={r.m.portal_url} target="_blank">portal</a></>}</td>
        <td>{day(r.st.sent)}</td><td>{day(r.st.ans)}</td><td>{day(r.st.recs)}</td>
        <td>{r.targetZips.join(", ") || <span className="muted">–</span>}</td><td>{n(r.weight)}</td>
        <td>{r.contacts.length ? <>{r.contacts.length - r.badContacts.length} ok{r.badContacts.length > 0 && <span className="tag warn" style={{ marginLeft: 6 }} title={r.badContacts.map((c: any) => `${c.email}: ${c.status}`).join("\n")}>{r.badContacts.length} bad</span>}</> : <span className="muted">–</span>}</td>
        <td>{r.evs.length ? <details><summary>{r.evs.length} events</summary>
          <ul style={{ margin: 0, paddingLeft: 16 }}>{r.evs.map((e: Ev, i: number) => <li key={i}><span className="muted">{day(e.at)}</span> {e.kind.replace(/_/g, " ")}: {e.subject}{e.ref ? ` (${e.ref})` : ""}{e.detail ? <div className="muted">{e.detail}</div> : null}</li>)}</ul>
        </details> : <span className="muted">–</span>}</td>
      </tr>))}
    </tbody></table></div>
  </>);
}
