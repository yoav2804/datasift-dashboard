import Nav from "../nav";
import { select } from "@/lib/sb";
import { readyForTextivo } from "@/lib/ready";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Every city on one page: city records -> unique properties -> dedupe vs our data -> owner trace -> ready for Textivo.
// One row per city, totals at the bottom. The owners and phones themselves live in the download (CSV), not on the page.
// Nothing here sends anything to Textivo.
const n = (v: any) => (v ?? 0).toLocaleString();
const uniq = (rows: any[]) => new Set(rows.map((r: any) => r.address_norm)).size;

export default async function SkipTrace() {
  const [files, munis] = await Promise.all([
    select("muni_files", { order: "muni_id.asc,period_month.asc", select: "file_id,muni_id,filename,period_month,row_count,address_count,received_at,list_id,parser_version" }),
    select("municipalities", { select: "muni_id,name,source_id" })]);
  const name = new Map(munis.map((m: any) => [m.muni_id, m.name]));
  const ids = Array.from(new Set(files.map((f: any) => f.muni_id))) as string[];

  const cities = await Promise.all(ids.map(async (id) => {
    const [status, qual, matched, results, ai, ready] = await Promise.all([
      select("muni_property_status", { muni_id: `eq.${id}`, select: "address_norm" }),
      select("muni_qualifying", { muni_id: `eq.${id}`, select: "address_norm" }),
      select("muni_matched", { muni_id: `eq.${id}`, select: "address_norm" }),
      select("skip_results", { muni_id: `eq.${id}`, select: "address_norm,hit" }),
      select("muni_ai_priority", { muni_id: `eq.${id}`, ai_hot: "eq.true", select: "address_norm" }),
      readyForTextivo(id)]);
    const fs = files.filter((f: any) => f.muni_id === id);
    const inSystem = uniq(matched), q = uniq(qual);
    return { id, name: name.get(id) || id, lists: fs.length, records: fs.reduce((s: number, f: any) => s + (f.row_count || 0), 0),
      unique: uniq(status), qualify: q, inSystem, queue: Math.max(0, q - inSystem), traced: uniq(results), found: uniq(results.filter((r: any) => r.hit)),
      hot: uniq(ai), doors: ready.rows.length, hotReady: ready.rows.filter((r) => r.ai_hot).length,
      phones: ready.rows.reduce((s, r) => s + r.phones.length, 0), notReady: ready.notReady.length };
  }));
  cities.sort((a, b) => b.doors - a.doors);
  const T: any = { name: "All cities" };
  for (const k of ["lists", "records", "unique", "qualify", "inSystem", "queue", "traced", "found", "hot", "doors", "hotReady", "phones", "notReady"]) T[k] = cities.reduce((s, c: any) => s + c[k], 0);

  const row = (c: any, total = false) => <tr key={c.name} style={total ? { fontWeight: 700, borderTop: "2px solid var(--line, #ccc)" } : {}}>
    <td>{total ? c.name : <b>{c.name}</b>}</td><td>{n(c.lists)}</td><td>{n(c.records)}</td><td>{n(c.unique)}</td><td>{n(c.qualify)}</td>
    <td>{n(c.inSystem)}</td><td>{n(c.traced)}<span className="muted"> / {n(c.queue)}</span></td><td>{n(c.found)}</td>
    <td><b>{n(c.doors)}</b>{c.hotReady > 0 && <span className="tag ai-A" style={{ marginLeft: 6 }}>{n(c.hotReady)} HOT</span>}</td><td>{n(c.phones)}</td>
    <td>{total ? <a className="btn primary" href="/api/skip-trace/export?muni=all">⬇ All cities ({n(c.phones)})</a>
      : c.phones > 0 ? <a className="btn" href={`/api/skip-trace/export?muni=${c.id}`}>⬇ CSV</a> : <span className="muted">–</span>}</td></tr>;

  return (<main><Nav on="Skip trace" />
    <h1>City records → Textivo</h1>
    <p className="sub">Every city we have records from, one row each. Owners and phones are in the download (one file per city, or one file for all; each city keeps its own list ID, e.g. CITY_HAZELWOOD-TX-date). Phone 1 = primary, DNC kept, only litigators and landlines left out, max 3 mobiles per owner. AI-HOT = the city is pressing the owner.</p>

    <div className="grid">
      <div className="stat"><div className="big">{n(T.records)}</div><div className="muted">city records · {n(T.lists)} lists</div></div>
      <div className="stat"><div className="big">{n(T.unique)}</div><div className="muted">unique properties</div></div>
      <div className="stat"><div className="big">{n(T.traced)}</div><div className="muted">owner-traced · {n(T.found)} owners found</div></div>
      <div className="stat" style={{ borderColor: "var(--accent)" }}><div className="big">{n(T.doors)}</div><div className="muted">doors ready to text · {n(T.phones)} mobiles · {n(T.hotReady)} AI-HOT</div></div>
    </div>

    <div className="tablewrap"><table><thead><tr><th>City</th><th>Lists</th><th>Records</th><th>Unique properties</th><th>Qualify</th><th>Already in DataSift</th><th>Traced / queue</th><th>Owner found</th><th>Ready to text</th><th>Mobiles</th><th>Download</th></tr></thead><tbody>
      {cities.map((c) => row(c))}
      {row(T, true)}
    </tbody></table></div>
    <p className="muted">Qualify = still open, cited or condemned. Already in DataSift = the address is already in our property base, so it is not traced again. {n(T.notReady)} traced properties are not sendable (no owner found, LLC / bank, or only landlines): they stay in the system for county ownership records.</p>

    <div className="week">Lists received from the cities</div>
    <div className="tablewrap"><table><thead><tr><th>City</th><th>List ID</th><th>Period</th><th>File</th><th>Records</th><th>Properties</th><th>Received</th></tr></thead><tbody>
      {files.map((f: any) => <tr key={f.file_id}><td>{name.get(f.muni_id) || f.muni_id}</td><td><span className="lid">{f.list_id || "–"}</span></td><td>{String(f.period_month).slice(0, 7)}</td>
        <td>{f.filename}</td><td>{n(f.row_count)}</td><td>{n(f.address_count)}</td><td>{String(f.received_at).slice(0, 10)}</td></tr>)}
    </tbody></table></div>
  </main>);
}
