import Nav from "./nav";
import { select } from "@/lib/sb";
import { loadLists, today, weekStart, addDays, fmt, marketShort } from "@/lib/lists";
import { computePlan, pullIdFor, plannedDateFor } from "@/lib/planner";
import { PullUpload } from "./planbuttons";
import { CapacityForm } from "./planbuttons";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Calendar, simplified (John, 2026-12-08): ONE table of what to pull this week. The plan is recalculated every time,
// so a list that was planned before and not pulled simply comes back here if it is still worth pulling. No "late" pile,
// no days, no add / move buttons: pressing "Upload file" puts the list on this week and opens the upload for it.
// Old planned pulls stay in the database untouched (history), they are just not shown.
const n = (v: number) => Math.round(v || 0).toLocaleString();
const zipText = (g: string, zips?: string[] | null) => g === "ALL" ? (zips?.length ? `only these ZIPs: ${zips.join(", ")}` : "all ZIPs") : zips?.length ? `ZIP group ${g}: ${zips.join(", ")}` : `ZIP group ${g}: all other ZIPs`;

export default async function Calendar() {
  const t0 = today(), ws = weekStart(t0), we = addDays(ws, 6);
  const [P, { tasks, prof, lists }] = await Promise.all([computePlan(ws), loadLists()]);
  const date = plannedDateFor(ws);

  // pulled this week (uploaded), newest first; a draft still waits for confirm on the Upload page
  const done: any[] = [];
  lists.forEach((L) => L.pulls.forEach((p) => { if (p.date >= ws && p.date <= we) done.push({ L, p }); }));
  done.sort((a, b) => b.p.date.localeCompare(a.p.date));
  const drafts = tasks.filter((t: any) => t.status === "draft");

  const Row = ({ r, i }: { r: any; i?: number }) => {
    const p: any = prof.get(r.profileId) || {};
    const pull = r.plannedTask?.pull_id || pullIdFor(r, date);
    return (<tr>
      <td className="muted">{i ?? ""}</td>
      <td><b>{r.name}</b><div className="muted">{marketShort(r.market)} · {zipText(r.zipGroup, r.zips)}</div>
        <details><summary className="muted" style={{ cursor: "pointer", fontSize: 13 }}>PropStream filters</summary>
          <div style={{ fontSize: 13, marginTop: 4 }}>{p.filter_definition?.text || "Not drafted yet"}</div>
          {p.caveats && <div className="muted" style={{ fontSize: 12 }}>{p.caveats}</div>}</details></td>
      <td><b>{n(r.est)}</b></td>
      <td>{r.dpd ?? "–"}</td>
      <td>{r.lastPulled ? fmt(r.lastPulled, { month: "short", day: "numeric" }) : <span className="tag ok">never</span>}</td>
      <td><PullUpload k={r.key} week={ws} pull={pull} /></td></tr>);
  };

  return (<>
    <Nav on="Calendar" />
    <h1>What to pull this week</h1>
    <p className="sub">{fmt(ws, { month: "short", day: "numeric" })} – {fmt(we, { month: "short", day: "numeric", year: "numeric" })}.
      Pull each list in PropStream with its filters, then press <b>Upload file</b> on the same row. The list is recalculated every time:
      what you don't pull comes back here next time if it is still worth it.</p>

    <div className="grid">
      <div className="stat"><div className="big">{n(P.capacity)}</div><div className="muted">target this week (properties)</div></div>
      <div className="stat"><div className="big">{n(P.used)}</div><div className="muted">already uploaded this week</div></div>
      <div className="stat"><div className="big">{P.picks.length}</div><div className="muted">lists left to pull</div></div>
      <div className="stat"><div className="big">{n(P.planned)}</div><div className="muted">est. properties in them</div></div>
    </div>

    {drafts.length > 0 && <p><span className="tag warn">{drafts.length} uploaded file{drafts.length > 1 ? "s" : ""} waiting for confirm</span> <a href="/upload#drafts">Open the Upload page ↗</a></p>}

    <h2>To pull</h2>
    <div className="tablewrap"><table><thead><tr><th>#</th><th>List</th><th>Est. properties</th><th>Doors / deal</th><th>Last pulled</th><th></th></tr></thead><tbody>
      {P.picks.map((r, i) => <Row key={r.key} r={r} i={i + 1} />)}
      {!P.picks.length && <tr><td colSpan={6} className="muted">{P.used >= P.capacity ? "This week's target is reached. Nothing more to pull." : "Nothing eligible: every list is waiting for its recycle date."}</td></tr>}
    </tbody></table></div>

    <h2>Pulled this week ✅</h2>
    {done.length === 0 ? <p className="muted">Nothing uploaded this week yet.</p> :
      <div className="tablewrap"><table><thead><tr><th>Uploaded</th><th>List</th><th>Rows</th><th>New to us</th><th>To outreach</th></tr></thead><tbody>
        {done.map(({ L, p }) => <tr key={p.pullId + p.date}><td>{fmt(p.date)}</td><td><b>{L.profile.name}</b><div className="muted">{marketShort(L.market)}{L.zipGroup !== "ALL" ? ` · ZIP group ${L.zipGroup}` : ""}</div></td>
          <td>{p.rows?.toLocaleString() ?? "–"}</td><td>{p.newProps?.toLocaleString() ?? "–"}</td><td>{p.importRows?.toLocaleString() ?? "–"}</td></tr>)}
      </tbody></table></div>}

    {P.notPicked.length > 0 && <details style={{ marginTop: 18 }}><summary style={{ cursor: "pointer" }}><b>More lists, if you want to pull extra</b> <span className="muted">({Math.min(15, P.notPicked.length)} next in line)</span></summary>
      <div className="tablewrap"><table><tbody>{P.notPicked.slice(0, 15).map((r) => <Row key={r.key} r={r} />)}</tbody></table></div></details>}

    <details style={{ marginTop: 12 }}><summary style={{ cursor: "pointer" }}><b>Settings</b> <span className="muted">· weekly target</span></summary>
      <div style={{ marginTop: 10 }}><CapacityForm daily={P.settings.daily_capacity} days={P.settings.working_days} /></div>
      <p className="muted">By market this week (uploaded + still to pull): {["29510", "29189", "29183"].map((m) => `${marketShort(m)} ${n((P.usedBy[m] || 0) + P.picks.filter((r) => r.market === m).reduce((s, r) => s + r.est, 0))}`).join(" · ")}</p>
      {P.uncovered.length > 0 && <p className="muted">Target ZIPs this plan does not reach: {P.uncovered.map((z: any) => z.zip).join(", ")}</p>}</details>

    <p className="muted" style={{ marginTop: 24 }}>Every list and when it was last pulled: <a href="/lists">List Log</a>.</p>
  </>);
}
