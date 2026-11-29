import Nav from "../nav";
import { select } from "@/lib/sb";
import { pickQueue, CREDITS_PER_HIT } from "@/lib/skiptrace";
import RunButtons from "./run";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Skip trace: city records -> owner phones. Step 3 of the intake (dedupe -> clean list -> skip trace -> approval -> Textivo).
// Nothing on this page sends anything to Textivo.
const MUNI = "stl-hazelwood", LIMIT = 10;
const yes = (v: any) => (v === true ? "yes" : v === false ? "no" : "–");
const fmt = (p: string) => p.replace(/^\+1(\d{3})(\d{3})(\d{4})$/, "($1) $2-$3");
const textable = (p: any) => /mobile|wireless|cell/i.test(p.phone_type || "") && p.dnc === false && p.tcpa !== true && p.litigator !== true && p.deceased !== true;

export default async function SkipTrace() {
  const [q, runs, results, phones] = await Promise.all([
    pickQueue(MUNI, LIMIT),
    select("skip_runs", { order: "started_at.desc", limit: "10" }),
    select("skip_results", { muni_id: `eq.${MUNI}`, order: "traced_at.desc" }),
    select("skip_phones", { muni_id: `eq.${MUNI}`, order: "address_norm.asc,rank.asc.nullslast" })]);
  const byAddr = new Map<string, any[]>();
  for (const p of phones) byAddr.set(p.address_norm, [...(byAddr.get(p.address_norm) || []), p]);
  const ready = new Set(phones.filter(textable).map((p: any) => p.address_norm));
  return (<main><Nav on="Skip trace" />
    <h1>Skip trace · Hazelwood (test)</h1>
    <p className="sub">Tracerfy instant lookup. {q.remaining.toLocaleString()} Hazelwood properties still waiting. {CREDITS_PER_HIT} credits per hit, 0 per miss.</p>
    <div className="grid">
      <div className="stat"><div className="big">{results.length}</div><div className="muted">properties traced</div></div>
      <div className="stat"><div className="big">{results.filter((r: any) => r.hit).length}</div><div className="muted">owner found</div></div>
      <div className="stat"><div className="big">{phones.length}</div><div className="muted">phones</div></div>
      <div className="stat"><div className="big">{ready.size}</div><div className="muted">properties with a textable mobile</div></div>
    </div>

    <div className="week">Next {q.items.length} to trace <span className="muted">condemned first, then cited, then most recent</span></div>
    <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 10 }}><RunButtons muni={MUNI} limit={q.items.length} maxCredits={q.items.length * CREDITS_PER_HIT} /></div>
    <div className="tablewrap"><table><thead><tr><th>Address</th><th>Status</th><th>Last seen</th><th>Why</th></tr></thead><tbody>
      {q.items.map((i: any) => <tr key={i.address_norm}><td>{i.request.address}, {i.request.city}</td><td>{i.latest_status}</td><td>{i.last_seen}</td>
        <td>{i.is_condemned ? "Condemned" : i.has_citation ? "Citation" : (i.violation_types || []).slice(0, 2).join(", ")}</td></tr>)}
    </tbody></table></div>

    <div className="week">Results <span className="muted">a phone is textable when it is a mobile, not on DNC, no TCPA / litigator flag, person not deceased</span></div>
    <div className="tablewrap"><table><thead><tr><th>Property</th><th>Found</th><th>Person</th><th>Phone</th><th>Type</th><th>DNC</th><th>Litigator</th><th>Textable</th></tr></thead><tbody>
      {results.length === 0 && <tr><td colSpan={8} className="muted">Nothing traced yet.</td></tr>}
      {results.flatMap((r: any) => { const ps = byAddr.get(r.address_norm) || [];
        if (!ps.length) return [<tr key={r.address_norm}><td>{r.request?.address}</td><td>{r.hit ? "yes" : "no"}</td><td colSpan={6} className="muted">no phones</td></tr>];
        return ps.map((p: any, k: number) => <tr key={r.address_norm + p.phone}><td>{k === 0 ? r.request?.address : ""}</td><td>{k === 0 ? "yes" : ""}</td>
          <td>{p.person_name}{p.owner ? " (owner)" : ""}</td><td>{fmt(p.phone)}</td><td>{p.phone_type || "–"}</td><td>{yes(p.dnc)}</td><td>{yes(p.litigator)}</td>
          <td>{textable(p) ? <b>yes</b> : "no"}</td></tr>); })}
    </tbody></table></div>

    <div className="week">Runs</div>
    <div className="tablewrap"><table><thead><tr><th>When</th><th>Mode</th><th>Sent</th><th>Found</th><th>Phones</th><th>Credits</th><th>Result</th></tr></thead><tbody>
      {runs.map((r: any) => <tr key={r.run_id}><td>{String(r.started_at).slice(0, 16).replace("T", " ")}</td><td>{r.sandbox ? "sandbox" : "live"}</td>
        <td>{r.items ?? "–"}</td><td>{r.hits ?? "–"}</td><td>{r.phones ?? "–"}</td><td>{r.credits ?? "–"}</td><td>{r.ok ? "ok" : r.error || "running"}</td></tr>)}
    </tbody></table></div>
  </main>);
}
