import { status } from "@/lib/ghl-textivo";
import { GhlButtons } from "./ghl-buttons";

// Textivo leads <-> GHL TJ Capital: what went over, what waits for John, what failed, and the GHL stage each one is in now.
export default async function GhlSync() {
  const { settings, links } = await status().catch(() => ({ settings: null, links: [] as any[] }));
  const by = (s: string) => links.filter((l: any) => l.state === s);
  const done = by("done"), pending = by("backfill_pending"), failed = by("failed"), waiting = [...by("new"), ...by("intent")];
  const stages = new Map<string, number>(); for (const l of done) if (l.ghl_stage) stages.set(l.ghl_stage, (stages.get(l.ghl_stage) || 0) + 1);
  return (<>
    <h2>GHL TJ Capital sync</h2>
    <p className="sub">Every Textivo lead at Qualified or later goes to GHL TJ Capital · Acquisitions · New Leads (tag "{`Textivo Lead`}") within minutes.
      The phone is checked in GHL first, so nobody is created twice. Each night the GHL stage comes back here as contracts and closed deals.
      {settings ? <> Running since {String(settings.started_at).slice(0, 10)}.</> : <> Starts with the first Textivo sync after this update.</>}</p>
    <div className="grid">
      <div className="stat"><div className="big">{done.length}</div><div className="muted">linked in GHL</div></div>
      <div className="stat"><div className="big">{waiting.length}</div><div className="muted">on the way</div></div>
      <div className="stat"><div className="big">{pending.length}</div><div className="muted">older leads not in GHL (wait for your OK)</div></div>
      <div className="stat"><div className="big">{failed.length}</div><div className="muted">failed (retried every sync)</div></div>
    </div>
    {stages.size > 0 && <p className="muted">In GHL now: {Array.from(stages.entries()).map(([s, n]) => `${s} ${n}`).join(" · ")}</p>}
    <GhlButtons pending={pending.length} />
    {(pending.length > 0 || failed.length > 0) && <div className="tablewrap"><table><thead><tr><th>Lead</th><th>Phone</th><th>Textivo stage</th><th>State</th><th>Note</th></tr></thead><tbody>
      {[...failed, ...pending].map((l: any) => <tr key={l.textivo_contact_id}><td>{l.name || "–"}</td><td>{l.phone ? `…${String(l.phone).slice(-4)}` : "–"}</td><td>{l.textivo_stage}</td>
        <td>{l.state === "failed" ? <span className="tag warn">failed</span> : "waits for OK"}</td><td className="muted">{l.error || l.how || ""}</td></tr>)}
    </tbody></table></div>}
  </>);
}
