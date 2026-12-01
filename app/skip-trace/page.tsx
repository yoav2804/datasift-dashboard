import Nav from "../nav";
import { select } from "@/lib/sb";
import { pickQueue, CREDITS_PER_HIT } from "@/lib/skiptrace";
import { readyForTextivo } from "@/lib/ready";
import RunButtons from "./run";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// The whole city pipeline on one page: city records -> clean -> dedupe vs our data -> owner trace -> ready for Textivo.
// Nothing here sends anything to Textivo; the last step is a CSV download for approval.
const MUNI = "stl-hazelwood", LIMIT = 10;
const n = (v: any) => (v ?? 0).toLocaleString();
const fmt = (p: string) => p.replace(/^\+1(\d{3})(\d{3})(\d{4})$/, "($1) $2-$3");
const title = (s: string) => s.toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase());

function Step({ k, label, value, sub, on }: { k: number; label: string; value: any; sub?: string; on?: boolean }) {
  return (<div className="stat" style={on ? { borderColor: "var(--accent)" } : {}}>
    <div className="muted" style={{ marginTop: 0 }}>Step {k} · {label}</div>
    <div className="big">{value}</div>{sub && <div className="muted">{sub}</div>}</div>);
}

export default async function SkipTrace() {
  const [files, status, qual, matched, results, q, ready] = await Promise.all([
    select("muni_files", { muni_id: `eq.${MUNI}`, order: "period_month.asc" }),
    select("muni_property_status", { muni_id: `eq.${MUNI}`, select: "address_norm" }),
    select("muni_qualifying", { muni_id: `eq.${MUNI}`, select: "address_norm" }),
    select("muni_matched", { muni_id: `eq.${MUNI}`, select: "address_norm" }),
    select("skip_results", { muni_id: `eq.${MUNI}`, select: "provider,address_norm,hit" }),
    pickQueue(MUNI, LIMIT),
    readyForTextivo(MUNI)]);
  const records = files.reduce((s: number, f: any) => s + (f.row_count || 0), 0);
  const inSystem = new Set(matched.map((m: any) => m.address_norm)).size;
  const traced = new Set(results.map((r: any) => r.address_norm));
  const found = new Set(results.filter((r: any) => r.hit).map((r: any) => r.address_norm));
  const phones = ready.rows.reduce((s, r) => s + r.phones.length, 0);
  const months = files.map((f: any) => String(f.period_month).slice(0, 7)).join(", ");

  return (<main><Nav on="Skip trace" />
    <h1>Hazelwood · from city records to Textivo</h1>
    <p className="sub">Code-violation reports from the City of Hazelwood ({months}). Each step only passes on what the next step needs.</p>

    <div className="grid">
      <Step k={1} label="City records received" value={n(records)} sub={`${files.length} monthly reports`} />
      <Step k={2} label="Unique properties" value={n(status.length)} sub={`${n(qual.length)} still open, cited or condemned`} />
      <Step k={3} label="Already in our system" value={n(inSystem)} sub="not traced again" />
      <Step k={4} label="Skip-trace queue" value={n(qual.length - inSystem)} sub={`${n(traced.size)} traced · ${n(q.remaining)} waiting`} />
      <Step k={5} label="Owner found" value={n(found.size)} sub={`of ${n(traced.size)} traced`} />
      <Step k={6} label="Ready for Textivo" value={n(ready.rows.length)} sub={`${phones} clean owner mobiles`} on />
    </div>

    <div className="week">Step 6 · Ready for your approval <span className="muted">owner's mobiles, phone 1 = primary; DNC is kept; only litigators and landlines are left out; max 3 per owner</span></div>
    <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 10 }}>
      <a className="btn primary" href={`/api/skip-trace/export?muni=${MUNI}`}>Download list for Textivo ({phones} numbers)</a></div>
    <div className="tablewrap"><table><thead><tr><th>Property</th><th>City record</th><th>Owner</th><th>Owner lives at</th><th>Mobiles</th><th>Found by</th></tr></thead><tbody>
      {ready.rows.length === 0 && <tr><td colSpan={6} className="muted">Nothing ready yet.</td></tr>}
      {ready.rows.map((r) => <tr key={r.address_norm}>
        <td><b>{title(r.address_norm)}</b></td>
        <td><span className={`tag ai-${r.ai_tier}`} title={r.ai_reasons}>AI {r.ai_tier} · {r.ai_score}</span> {r.why}<div className="muted">{r.status} · {r.last_seen}</div></td>
        <td>{r.owner}{r.absentee && <div className="muted">absentee owner</div>}</td>
        <td>{r.mailing || "–"}</td>
        <td>{r.phones.map((p) => <div key={p.phone}>{fmt(p.phone)} <span className="muted">{p.carrier?.split(" ")[0]}</span></div>)}</td>
        <td>{r.method}</td></tr>)}
    </tbody></table></div>

    {ready.notReady.length > 0 && <>
      <div className="week">Traced but not sendable <span className="muted">kept in the system; next step is county ownership records</span></div>
      <div className="tablewrap"><table><thead><tr><th>Property</th><th>Why</th></tr></thead><tbody>
        {ready.notReady.map((r) => <tr key={r.address_norm}><td>{title(r.address_norm)}</td><td>{r.reason}</td></tr>)}
      </tbody></table></div></>}

    <div className="week">Step 5 · Next {q.items.length} to trace <span className="muted">condemned first, then cited, then most recent</span></div>
    <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 10 }}><RunButtons muni={MUNI} limit={q.items.length} maxCredits={q.items.length * CREDITS_PER_HIT} /></div>
    <div className="tablewrap"><table><thead><tr><th>Address</th><th>Status</th><th>Last seen</th><th>Why</th></tr></thead><tbody>
      {q.items.map((i: any) => <tr key={i.address_norm}><td>{i.request.address}</td><td>{i.latest_status}</td><td>{i.last_seen}</td>
        <td>{i.is_condemned ? "Condemned" : i.has_citation ? "Citation" : (i.violation_types || []).slice(0, 2).join(", ")}</td></tr>)}
    </tbody></table></div>

    <div className="week">Step 1 · Reports received</div>
    <div className="tablewrap"><table><thead><tr><th>Month</th><th>File</th><th>Rows</th><th>Properties</th><th>Received</th></tr></thead><tbody>
      {files.map((f: any) => <tr key={f.file_id}><td>{String(f.period_month).slice(0, 7)}</td><td>{f.filename}</td><td>{n(f.row_count)}</td><td>{n(f.address_count)}</td><td>{String(f.received_at).slice(0, 10)}</td></tr>)}
    </tbody></table></div>
  </main>);
}
