import { select } from "@/lib/sb";
import { LiveButton } from "./textivo-live";

// Textivo campaigns, the same numbers as the campaign page in Textivo, plus how fresh they are.
const n = (v: any) => (v === null || v === undefined ? "–" : Number(v).toLocaleString());
const pct = (a?: number | null, b?: number | null) => (a != null && b ? `${((a / b) * 100).toFixed(1)}%` : "–");
const ago = (s?: string | null) => { if (!s) return "never"; const m = Math.round((Date.now() - new Date(s).getTime()) / 60e3);
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };

export default async function TextivoCampaigns() {
  const [rows, runs, events] = await Promise.all([
    select("textivo_campaign_kpi", { order: "started_at.desc.nullslast" }).catch(() => []),
    select("textivo_sync_runs", { ok: "eq.true", select: "started_at", order: "started_at.desc", limit: "1" }).catch(() => []),
    select("textivo_webhook_events", { select: "event,received_at", order: "received_at.desc", limit: "1" }).catch(() => [])]);
  const T = rows.reduce((t: any, r: any) => { for (const f of ["sent", "delivered", "errors", "replies", "interested", "qualified", "booked", "not_interested", "opt_outs"]) t[f] = (t[f] || 0) + (r[f] || 0); return t; }, {});
  const live = events[0];
  return (<>
    <h2>Textivo campaigns</h2>
    <p className="sub">The numbers Textivo shows on each campaign page, copied here. Last copy: {ago(runs[0]?.started_at)}.
      {live ? <> Live updates are on: last event {ago(live.received_at)} ({live.event}).</> : <> Live updates are off, so these refresh every night.</>}</p>
    <div className="tablewrap"><table><thead><tr><th>Campaign</th><th>Status</th><th>List</th><th>Sent</th><th>Delivered</th><th>Errors</th><th>Replies</th>
      <th>Interested</th><th>Qualified</th><th>Booked</th><th>Not interested</th><th>Opt-outs</th><th>Opt-out %</th></tr></thead><tbody>
      {rows.map((r: any) => <tr key={r.campaign_id}><td><b>{r.name}</b>{r.started_at && <div className="muted">{String(r.started_at).slice(0, 10)}</div>}</td>
        <td>{r.status || "–"}</td><td className="muted">{r.list_name || "–"}</td><td>{n(r.sent)}</td><td>{n(r.delivered)} <span className="muted">{pct(r.delivered, r.sent)}</span></td>
        <td>{n(r.errors)}</td><td>{n(r.replies)} <span className="muted">{pct(r.replies, r.sent)}</span></td><td>{n(r.interested)}</td><td><b>{n(r.qualified)}</b></td><td>{n(r.booked)}</td>
        <td>{n(r.not_interested)}</td><td>{n(r.opt_outs)}</td><td>{pct(r.opt_outs, r.sent)}</td></tr>)}
      {rows.length > 1 && <tr style={{ fontWeight: 700 }}><td>Total</td><td></td><td></td><td>{n(T.sent)}</td><td>{n(T.delivered)} <span className="muted">{pct(T.delivered, T.sent)}</span></td><td>{n(T.errors)}</td>
        <td>{n(T.replies)} <span className="muted">{pct(T.replies, T.sent)}</span></td><td>{n(T.interested)}</td><td>{n(T.qualified)}</td><td>{n(T.booked)}</td><td>{n(T.not_interested)}</td><td>{n(T.opt_outs)}</td><td>{pct(T.opt_outs, T.sent)}</td></tr>}
      {!rows.length && <tr><td colSpan={13} className="muted">No Textivo campaigns copied yet.</td></tr>}
    </tbody></table></div>
    <div className="card" style={{ marginTop: 8 }}><LiveButton on={!!live} /></div>
  </>);
}
