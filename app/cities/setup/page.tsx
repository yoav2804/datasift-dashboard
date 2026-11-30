import Nav from "../../nav";
import { select } from "@/lib/sb";
import { APPS_SCRIPT, APPS_SCRIPT_MANIFEST } from "@/lib/cities/appsscript";
export const dynamic = "force-dynamic";

// One-time setup of the Gmail connection (a Google Apps Script owned by tjcapitalre@gmail.com) and its health.
export default async function Setup() {
  const [last] = await select("muni_messages", { order: "ingested_at.desc", limit: "1", select: "ingested_at" });
  const [cnt] = await select("muni_messages", { select: "count" }).catch(() => [{ count: "?" }]);
  return (<main><Nav on="Cities" />
    <h1>Gmail connection</h1>
    <p className="sub">A small Google Apps Script inside the TJ Capital Gmail reads recent mail every 15 minutes and sends it here; only mail tied to a city office is kept.
      It also sends follow-ups you approved. It logs in as the Gmail account itself, so no password or key is copied anywhere.</p>
    <div className="grid"><div className="stat"><div className="big">{last ? new Date(last.ingested_at).toLocaleString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + " CT" : "never"}</div><div className="muted">last mail received</div></div>
      <div className="stat"><div className="big">{cnt?.count ?? "?"}</div><div className="muted">city emails stored</div></div></div>
    <h2>Install (once, about 3 minutes)</h2>
    <ol style={{ lineHeight: 1.8 }}>
      <li>Open <a href="https://script.google.com/home/projects/create" target="_blank">script.google.com → New project</a> while signed in as tjcapitalre@gmail.com. Name it <b>Data Manager city mail</b>.</li>
      <li>Replace everything in <b>Code.gs</b> with the code below.</li>
      <li>Project Settings (gear) → tick <b>Show "appsscript.json" manifest file</b>. Open appsscript.json and replace it with the manifest below.</li>
      <li>Choose the function <b>backfill</b> → Run → allow access. This loads the last 30 days.</li>
      <li>Choose <b>install</b> → Run. From now on it runs every 15 minutes.</li>
    </ol>
    <h2>Code.gs</h2><pre style={{ whiteSpace: "pre-wrap", background: "#fff", padding: 16, borderRadius: 12, fontSize: 12 }}>{APPS_SCRIPT}</pre>
    <h2>appsscript.json</h2><pre style={{ whiteSpace: "pre-wrap", background: "#fff", padding: 16, borderRadius: 12, fontSize: 12 }}>{APPS_SCRIPT_MANIFEST}</pre>
  </main>);
}
