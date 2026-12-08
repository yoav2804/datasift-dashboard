import Nav from "../nav";
import { select } from "@/lib/sb";
import { waiting } from "@/lib/texting";
import { pickQueue, CREDITS_PER_HIT } from "@/lib/skiptrace";
import RunButtons from "./run";
import { UploadFile, SendToTexting, SendToTextivo } from "./ui";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// City records -> texting, as a pull log (John, 2026-12-05).
// Top: what is still in work, per city: upload the city's file -> unique properties -> owner trace -> Download for texting.
// Downloading for texting = sending: the batch is frozen, its properties never go again, and it moves to the log at the bottom,
// where the same file can be downloaded again. Every row keeps the list ID of the pull it came from (DS Pull ID).
const n = (v: any) => (v ?? 0).toLocaleString();
const uniq = (rows: any[]) => new Set(rows.map((r: any) => r.address_norm)).size;
// where the batch is in Textivo: sent by the system (list + count), stopped halfway, or imported by hand from the file
const pushNote = (b: any) => b.push_status === "done" ? `✅ in Textivo list · ${(b.push_counts?.contacts ?? 0).toLocaleString()} contacts`
  : b.push_status === "partial" ? `⚠ in Textivo · ${(b.push_counts?.contacts ?? 0).toLocaleString()} contacts, ${b.push_counts?.failed} not accepted`
  : b.push_status === "failed" ? `✖ not sent: ${String(b.push_error || "").slice(0, 120)}`
  : b.push_status === "pushing" ? "sending…" : "file (imported by hand)";
const fmt = (s?: string | null) => s ? new Date(s).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/Chicago" }) : "–";

export default async function SkipTrace() {
  const [files, munis, batches, batchPulls] = await Promise.all([
    select("muni_files", { order: "muni_id.asc,period_month.asc", select: "file_id,muni_id,filename,period_month,row_count,address_count,received_at,list_id" }),
    select("municipalities", { source_id: "not.is.null", select: "muni_id,name,source_id", order: "name.asc" }),
    select("texting_batches", { order: "sent_at.desc" }),
    select("texting_batch_rows", { select: "batch_id,pull_id" })]);
  const name = new Map(munis.map((m: any) => [m.muni_id, m.name]));
  const ids = Array.from(new Set(files.map((f: any) => f.muni_id))) as string[];

  const cities = await Promise.all(ids.map(async (id) => {
    const [status, qual, matched, results, w, q] = await Promise.all([
      select("muni_property_status", { muni_id: `eq.${id}`, select: "address_norm" }),
      select("muni_qualifying", { muni_id: `eq.${id}`, select: "address_norm" }),
      select("muni_matched", { muni_id: `eq.${id}`, select: "address_norm" }),
      select("skip_results", { muni_id: `eq.${id}`, select: "address_norm,hit" }),
      waiting(id), pickQueue(id, 100)]);
    const fs = files.filter((f: any) => f.muni_id === id);
    return { id, name: name.get(id) || id, lists: fs.length, records: fs.reduce((s: number, f: any) => s + (f.row_count || 0), 0),
      unique: uniq(status), qualify: uniq(qual), inSystem: uniq(matched), queue: q.remaining, traced: uniq(results), found: uniq(results.filter((r: any) => r.hit)),
      sent: w.sent, doors: w.rows.length, hot: w.rows.filter((r) => r.ai_hot).length, phones: w.rows.reduce((s, r) => s + r.phones.length, 0) };
  }));
  const busy = cities.filter((c) => c.queue > 0 || c.doors > 0).sort((a, b) => b.doors - a.doors || b.queue - a.queue);
  const idle = cities.filter((c) => !(c.queue > 0 || c.doors > 0));
  const pullsOf = (b: string) => Array.from(new Set(batchPulls.filter((r: any) => r.batch_id === b).map((r: any) => r.pull_id).filter(Boolean))).sort() as string[];
  const T = { doors: busy.reduce((s, c) => s + c.doors, 0), queue: busy.reduce((s, c) => s + c.queue, 0),
    sentProps: batches.reduce((s: number, b: any) => s + b.properties, 0), sentPhones: batches.reduce((s: number, b: any) => s + b.phones, 0) };

  return (<main><Nav on="Skip trace" />
    <h1>City records → texting</h1>
    <p className="sub">Upload a city's file, trace the owners, then <b>Send to Textivo</b>: the list appears in Textivo by itself, named by its list ID, one contact per property on its primary phone. Nothing is texted until you launch a campaign there. <b>Send to Textivo or download = sent</b>: the list moves to the log at the bottom and its properties never go to texting again. Lost the file? Download it again from the log (same file, same list ID).</p>

    <div className="grid">
      <div className="stat"><div className="big">{n(T.queue)}</div><div className="muted">properties waiting for the owner trace</div></div>
      <div className="stat" style={{ borderColor: "var(--accent)" }}><div className="big">{n(T.doors)}</div><div className="muted">properties ready, not sent yet</div></div>
      <div className="stat"><div className="big">{n(T.sentProps)}</div><div className="muted">properties sent to texting · {n(T.sentPhones)} phones · {batches.length} lists</div></div>
    </div>

    <div className="week">In work <span className="muted">(not sent to texting yet)</span></div>
    <div className="card" style={{ marginBottom: 10 }}><b>New file from a city?</b> <UploadFile cities={munis.map((m: any) => ({ id: m.muni_id, name: m.name }))} /> <span className="muted">CSV, Excel or PDF. The system reads it, gives it a list ID and dedupes it.</span></div>
    <div className="tablewrap"><table><thead><tr><th>City</th><th>Unique properties</th><th>Qualify</th><th>Already in DataSift</th><th>Waiting for trace</th><th>Owner found</th><th>Ready, not sent</th><th>Phones</th><th></th></tr></thead><tbody>
      {busy.map((c) => <tr key={c.id}><td><b>{c.name}</b><div className="muted">{c.lists} lists · {n(c.records)} records{c.sent ? ` · ${n(c.sent)} already sent` : ""}</div></td>
        <td>{n(c.unique)}</td><td>{n(c.qualify)}</td><td>{n(c.inSystem)}</td><td>{c.queue ? <b>{n(c.queue)}</b> : "–"}</td><td>{n(c.found)} <span className="muted">of {n(c.traced)}</span></td>
        <td><b>{n(c.doors)}</b>{c.hot > 0 && <span className="tag ai-A" style={{ marginLeft: 6 }}>{n(c.hot)} HOT</span>}</td><td>{n(c.phones)}</td>
        <td style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "flex-end" }}>
          <UploadFile muni={c.id} />
          {c.queue > 0 && <RunButtons muni={c.id} limit={Math.min(100, c.queue)} maxCredits={Math.min(100, c.queue) * CREDITS_PER_HIT} />}
          {c.doors > 0 && <SendToTextivo muni={c.id} count={c.doors} phones={c.phones} />}
          {c.doors > 0 && <SendToTexting muni={c.id} count={c.doors} phones={c.phones} />}</td></tr>)}
      {!busy.length && <tr><td colSpan={9} className="muted">Nothing in work. Upload a city's file to start.</td></tr>}
    </tbody></table></div>
    {idle.length > 0 && <p className="muted">Nothing pending: {idle.map((c) => c.name).join(", ")}. Their next file starts a new row here.</p>}

    <div className="week">Sent to texting <span className="muted">(log)</span></div>
    <div className="tablewrap"><table><thead><tr><th>Sent</th><th>City</th><th>Texting list</th><th>From pulls (list IDs)</th><th>Properties</th><th>Phones</th><th>Where</th><th>Downloads</th><th></th></tr></thead><tbody>
      {batches.map((b: any) => <tr key={b.batch_id}><td>{fmt(b.sent_at)}{b.how === "marked" && <div className="muted">recorded by hand</div>}</td><td><b>{name.get(b.muni_id) || b.muni_id}</b></td>
        <td><span className="lid">{b.batch_id}</span></td><td className="muted">{pullsOf(b.batch_id).map((p) => <div key={p}><span className="lid">{p}</span></div>)}</td>
        <td>{n(b.properties)}{b.hot > 0 && <span className="tag ai-A" style={{ marginLeft: 6 }}>{n(b.hot)} HOT</span>}</td><td>{n(b.phones)}</td>
        <td>{b.platform === "ghl" ? "GHL" : "Textivo"}{b.platform === "textivo" && <div className="muted">{pushNote(b)}</div>}</td><td>{n(b.downloads)}{b.last_downloaded_at ? <div className="muted">last {fmt(b.last_downloaded_at)}</div> : null}</td>
        <td style={{ display: "flex", gap: 6, flexWrap: "wrap", justifyContent: "flex-end" }}>
          {b.push_status && b.push_status !== "done" &&   /* only a push that stopped halfway; a file imported by hand is not sent twice */
            <SendToTextivo batch={b.batch_id} count={b.properties} label="↻ Finish sending to Textivo" />}
          <a className="btn" href={`/api/texting?batch=${encodeURIComponent(b.batch_id)}`}>⬇ Download again</a></td></tr>)}
      {!batches.length && <tr><td colSpan={9} className="muted">Nothing sent yet.</td></tr>}
    </tbody></table></div>

    <details style={{ marginTop: 16 }}><summary className="week" style={{ cursor: "pointer" }}>Every file received from the cities ({files.length})</summary>
    <div className="tablewrap"><table><thead><tr><th>City</th><th>List ID</th><th>Period</th><th>File</th><th>Records</th><th>Properties</th><th>Received</th></tr></thead><tbody>
      {files.map((f: any) => <tr key={f.file_id}><td>{name.get(f.muni_id) || f.muni_id}</td><td><span className="lid">{f.list_id || "–"}</span></td><td>{String(f.period_month).slice(0, 7)}</td>
        <td>{f.filename}</td><td>{n(f.row_count)}</td><td>{n(f.address_count)}</td><td>{String(f.received_at).slice(0, 10)}</td></tr>)}
    </tbody></table></div></details>
    <p className="muted">Qualify = still open, cited or condemned. Already in DataSift = already in our property base, so it is not traced again. Phone 1 = primary mobile; DNC kept, litigators and landlines left out, max 3 mobiles per owner.</p>
  </main>);
}
