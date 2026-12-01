import Nav from "../nav";
import { select } from "@/lib/sb";
import RunNow from "./runnow";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Foreclosure intake: one source tool, three jurisdictions. Shows discovery status separately from processing,
// and every case with its parcel / ownership / sale decision and the question a reviewer has to answer.
const J: Record<string, string> = { "29510": "St. Louis City", "29189": "St. Louis County", "29183": "St. Charles" };
const n = (v: any) => (v ?? 0).toLocaleString();
const ts = (s?: string) => (s ? new Date(s).toLocaleString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + " CT" : "–");
const daysTo = (d?: string) => { if (!d) return null; const t = new Date(new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" }) + "T12:00:00Z"); return Math.round((new Date(d + "T12:00:00Z").getTime() - t.getTime()) / 864e5); };
const Badge = ({ v }: { v: string }) => <span className={v === "resolved" || v === "match" ? "ok" : v === "review" ? "warn" : "muted"} style={{ padding: "2px 8px", borderRadius: 8, fontSize: 13 }}>{v}</span>;

export default async function Foreclosure() {
  const [runs, cps, cases, parcels, listing, notices] = await Promise.all([
    select("fc_runs", { order: "started_at.desc", limit: "8" }),
    select("fc_checkpoints", {}),
    select("fc_cases", { order: "sale_date.asc.nullslast" }),
    select("fc_parcels", { decision: "eq.accepted" }),
    select("fc_listing", { relevant: "eq.true", select: "ad_id,detail_state,posted_date" }),
    select("fc_notices", { select: "notice_id,ad_id,case_id,status,jurisdiction,posted_date,url" })]);
  const cp = cps.find((c: any) => c.jurisdiction === "all");
  const parcelOf = new Map(parcels.map((p: any) => [p.case_id, p]));
  const adsOf = new Map<number, any[]>(); for (const x of notices) if (x.case_id) adsOf.set(x.case_id, [...(adsOf.get(x.case_id) || []), x]);
  const last = runs[0];
  const byJ = (j: string) => cases.filter((c: any) => c.jurisdiction === j);
  const pending = listing.filter((l: any) => l.detail_state !== "fetched").length;
  return (<main><Nav on="Foreclosures" />
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "start", gap: 20 }}>
      <div><h1>Foreclosure intake</h1>
        <p className="sub">Trustee-sale notices from Missouri Lawyers Media → official parcel → owner → Tracerfy → GHL Acquisitions · New Leads (tag Foreclosure Lead). No outreach to owners.</p></div>
      <RunNow /></div>

    <div className="grid">
      <div className="stat"><div className="muted" style={{ marginTop: 0 }}>Discovery</div><div className="big">{cp?.last_error ? "Partial" : cp?.complete_through ? "Complete" : "Not run"}</div>
        <div className="muted">through {cp?.complete_through ?? "–"} · last ok {ts(cp?.last_ok_at)}{cp?.last_error ? ` · ${cp.last_error}` : ""}</div></div>
      <div className="stat"><div className="muted" style={{ marginTop: 0 }}>Last run</div><div className="big">{last?.status ?? "–"}</div><div className="muted">{ts(last?.started_at)} · {last?.trigger}</div></div>
      <div className="stat"><div className="muted" style={{ marginTop: 0 }}>Notices in area</div><div className="big">{n(listing.length)}</div><div className="muted">{n(pending)} waiting to be read</div></div>
      {Object.entries(J).map(([j, name]) => { const c = byJ(j); return (
        <div className="stat" key={j}><div className="muted" style={{ marginTop: 0 }}>{name}</div><div className="big">{n(c.length)} cases</div>
          <div className="muted">{c.filter((x: any) => x.property_status === "resolved").length} parcels resolved · {c.filter((x: any) => x.property_status === "review" || x.ownership_status === "review").length} need review</div></div>); })}
    </div>

    <div className="week">Cases <span className="muted">soonest auction first</span></div>
    <div className="tablewrap"><table><thead><tr><th>Auction</th><th>Where</th><th>Borrowers</th><th>Parcel</th><th>Owner on record</th><th>Property</th><th>Owner</th><th>Question for a reviewer</th><th>Notices</th></tr></thead><tbody>
      {cases.length === 0 && <tr><td colSpan={9} className="muted">No cases yet. Press Run now.</td></tr>}
      {cases.map((c: any) => { const p: any = parcelOf.get(c.case_id); const d = daysTo(c.sale_date); return (
        <tr key={c.case_id}>
          <td><b>{c.sale_date ?? "?"}</b> {c.sale_time ?? ""}<div className="muted">{c.sale_status !== "advertised" ? c.sale_status : d == null ? "" : d < 0 ? "date passed: status unconfirmed" : d === 0 ? "today" : `${d} days`}</div></td>
          <td>{J[c.jurisdiction]}</td>
          <td>{(c.borrowers || []).join(", ")}</td>
          <td>{p ? <><a href={p.source_url} target="_blank">{p.parcel_id}</a><div className="muted">{p.situs}</div></> : <span className="muted">{c.legal_key}</span>}</td>
          <td>{p ? (p.owner_names || []).join(" & ") : "–"}</td>
          <td><Badge v={c.property_status} /></td><td><Badge v={c.ownership_status} /></td>
          <td style={{ maxWidth: 320 }}>{c.review_question ?? ""}</td>
          <td>{(adsOf.get(c.case_id) || []).map((a: any) => <div key={a.notice_id}><a href={a.url} target="_blank">{a.ad_id}</a> <span className="muted">{a.posted_date}</span></div>)}</td>
        </tr>); })}
    </tbody></table></div>

    <div className="week">Runs</div>
    <div className="tablewrap"><table><thead><tr><th>Started</th><th>Trigger</th><th>Window</th><th>Status</th><th>Counts</th><th>Problems</th></tr></thead><tbody>
      {runs.map((r: any) => <tr key={r.run_id}><td>{ts(r.started_at)}</td><td>{r.trigger}</td><td>{r.window_from} → {r.window_to}</td><td>{r.status}</td>
        <td className="muted">{Object.entries(r.counts || {}).map(([k, v]) => `${k.replace(/_/g, " ")}: ${v}`).join(" · ")}</td><td className="muted">{r.error ?? ""}</td></tr>)}
    </tbody></table></div>
  </main>);
}
