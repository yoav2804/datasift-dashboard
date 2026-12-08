"use client";
import { useState } from "react";

const b64 = (f: File) => new Promise<string>((ok) => { const rd = new FileReader(); rd.onload = () => ok(String(rd.result).split(",")[1]); rd.readAsDataURL(f); });

// Upload the file a city sent (CSV / Excel / PDF). It becomes a list with its own list ID, then waits for the owner trace.
export function UploadFile({ muni, cities, label = "⬆ Upload file" }: { muni?: string; cities?: { id: string; name: string }[]; label?: string }) {
  const [busy, setBusy] = useState(false); const [pickCity, setPickCity] = useState(muni || "");
  return busy ? <span className="mini">reading…</span> : <span style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
    {cities && <select value={pickCity} onChange={(e) => setPickCity(e.target.value)}><option value="">Choose a city…</option>
      {cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>}
    <label className={`mini go${!pickCity ? " off" : ""}`} style={{ cursor: pickCity ? "pointer" : "not-allowed", opacity: pickCity ? 1 : 0.5 }}>{label}
      <input type="file" disabled={!pickCity} accept=".csv,.xlsx,.xls,application/pdf" multiple style={{ display: "none" }} onChange={async (e) => {
        const files = Array.from(e.target.files || []); if (!files.length || !pickCity) return; setBusy(true); const out: string[] = [];
        for (const f of files) {
          let month: string | null = null;
          if (/\.pdf$/i.test(f.name)) { month = window.prompt(`${f.name}\nWhich month is this report? (YYYY-MM)`, (f.name.match(/(20\d{2})[-_ ]?(\d{2})/) || []).slice(1, 3).join("-")); if (!month) continue; }
          const r = await fetch("/api/cities/upload", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ muni_id: pickCity, filename: f.name, b64: await b64(f), month }) })
            .then((x) => x.json()).catch((x) => ({ ok: false, error: String(x) }));
          out.push(!r.ok ? `${f.name}: error ${r.error}` : r.loaded?.length ? `${f.name}: ` + r.loaded.map((l: any) => `${l.list_id || l.month} ${l.rows} rows${l.note ? " (" + l.note + ")" : ""}`).join(", ") : r.note || `${f.name}: nothing new`);
        }
        setBusy(false); window.alert(out.join("\n") || "Nothing uploaded."); location.reload();
      }} /></label></span>;
}

// Download for texting = sent to texting. Freezes the batch, downloads its file, and the city leaves the "waiting" list.
export function SendToTexting({ muni, count, phones }: { muni: string; count: number; phones: number }) {
  const [arm, setArm] = useState(false); const [s, setS] = useState("");
  if (s) return <span className="mini">{s}</span>;
  return !arm ? <button className="primary" onClick={() => setArm(true)}>⬇ Download for texting ({count.toLocaleString()})</button>
    : <span style={{ display: "inline-flex", gap: 6 }}>
      <button className="primary" onClick={async () => {
        setS("saving…");
        const r = await fetch("/api/texting", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ muni }) }).then((x) => x.json()).catch((x) => ({ ok: false, error: String(x) }));
        if (!r.ok) { setS(""); setArm(false); window.alert("Error: " + r.error); return; }
        window.location.href = `/api/texting?batch=${encodeURIComponent(r.batch_id)}`;
        setS(`✅ ${r.batch_id}: ${r.properties} properties, ${r.phones} phones. Moved to the log below.`);
        setTimeout(() => location.reload(), 2500);
      }}>Confirm: these {count.toLocaleString()} properties ({phones.toLocaleString()} phones) go to texting</button>
      <button className="mini" onClick={() => setArm(false)}>cancel</button></span>;
}

// Send to Textivo = the same freeze as a download, then the batch goes straight into a new Textivo list named by its ID.
// Only contacts are added; nothing is texted until a campaign is launched in Textivo.
export function SendToTextivo({ muni, batch, count, phones, label }: { muni?: string; batch?: string; count: number; phones?: number; label?: string }) {
  const [arm, setArm] = useState(false); const [s, setS] = useState("");
  if (s) return <span className="mini">{s}</span>;
  const text = label || `➜ Send to Textivo (${count.toLocaleString()})`;
  return !arm ? <button className="primary" onClick={() => setArm(true)}>{text}</button>
    : <span style={{ display: "inline-flex", gap: 6 }}>
      <button className="primary" onClick={async () => {
        setS(`sending ${count.toLocaleString()} contacts to Textivo (about ${Math.max(1, Math.round(count / 300))} min)…`);
        const call = (body: any) => fetch("/api/texting", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
          .then((x) => x.json()).catch((x) => ({ ok: false, error: String(x) }));
        const r = await call(batch ? { batch, push: true } : { muni, push: true });
        // a big list goes in several rounds of about 4 minutes; keep going until Textivo has all of it
        let p = batch ? r : r.push;
        for (let round = 2; p?.ok && p?.more && round < 20; round++) {
          setS(`${(p.in_list || 0).toLocaleString()} of ${count.toLocaleString()} in Textivo, continuing…`);
          p = await call({ batch: p.batch_id, push: true, resume: true });
        }
        if (!r.ok && !p) { setS(""); setArm(false); window.alert("Error: " + r.error); return; }
        window.alert(p?.ok ? `✅ ${p.batch_id}: ${p.contacts} contacts are in the Textivo list "${p.batch_id}"${p.failed ? ` (${p.failed} not accepted)` : ""}.\nNothing was texted. Set up the campaign in Textivo when ready.`
          : `The batch ${r.batch_id || batch} is saved, but Textivo did not take it: ${p?.error || r.error}\nYou can retry from the log, or download the file.`);
        location.reload();
      }}>Confirm: {count.toLocaleString()} properties → new Textivo list (primary phone, nothing is texted)</button>
      <button className="mini" onClick={() => setArm(false)}>cancel</button></span>;
}
