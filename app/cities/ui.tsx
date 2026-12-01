"use client";
import { useState } from "react";
// Small client controls for the Cities page. Every action posts to /api/cities/action and reloads.
async function act(body: any) {
  const r = await (await fetch("/api/cities/action", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })).json();
  if (!r.ok) alert(r.error); else location.reload();
}
export function Act({ label, body, primary, confirm: c }: { label: string; body: any; primary?: boolean; confirm?: string }) {
  const [busy, setBusy] = useState(false);
  return <button className={primary ? "primary" : ""} disabled={busy} style={{ padding: "6px 12px", marginInlineEnd: 6 }}
    onClick={async () => { if (c && !window.confirm(c)) return; setBusy(true); await act(body); setBusy(false); }}>{label}</button>;
}
export function Draft({ id, body }: { id: number; body: string }) {
  const [text, setText] = useState(body); const [open, setOpen] = useState(false);
  return <div>
    {open ? <textarea value={text} onChange={(e) => setText(e.target.value)} rows={9} style={{ width: "100%", font: "inherit", fontSize: 14 }} />
          : <div className="muted" style={{ whiteSpace: "pre-wrap", maxHeight: 64, overflow: "hidden", fontSize: 13 }}>{text}</div>}
    <div style={{ marginTop: 6 }}>
      <Act label="Approve & send" primary body={{ action: "approve", id, body: text }} />
      <button style={{ padding: "6px 12px", marginInlineEnd: 6 }} onClick={() => setOpen(!open)}>{open ? "Done editing" : "Edit"}</button>
      <Act label="Cancel" body={{ action: "cancel", id }} />
    </div></div>;
}
const F = [["answer_summary", "What they said"], ["next_step", "Next step"], ["cost_monthly", "Cost per request ($, 0 = free)"], ["pay_method", "How we pay"], ["turnaround_days", "Days to deliver"], ["staff_hours", "Staff hours"], ["delivery", "Delivery (email / portal / mail)"],
  ["cost_note", "What they said about cost / time"], ["phone", "Phone"], ["contact_name", "Contact name"], ["portal_url", "Portal link"], ["formats", "Formats (xlsx, pdf…)"], ["notes", "Notes"]] as const;
export function Profile({ m }: { m: any }) {
  const [v, setV] = useState<any>(Object.fromEntries(F.map(([k]) => [k, m[k] ?? ""])));
  const [busy, setBusy] = useState(false);
  return <details><summary>Edit profile</summary>
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(220px,1fr))", gap: 8, marginTop: 8 }}>
      {F.map(([k, l]) => <label key={k} style={{ fontSize: 13 }}>{l}<input value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} style={{ width: "100%", font: "inherit", padding: 6 }} /></label>)}
    </div>
    <button className="primary" disabled={busy} style={{ marginTop: 8, padding: "6px 12px" }} onClick={async () => { setBusy(true); await act({ action: "profile", muni_id: m.muni_id, values: v }); setBusy(false); }}>Save profile</button>
  </details>;
}

// The pull cycle buttons on each city's row
export function Pull({ m, from, to, open }: { m: any; from: string; to: string; open: boolean }) {
  const [busy, setBusy] = useState(false);
  const go = async (body: any) => { setBusy(true); await act(body); setBusy(false); };
  return <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
    {!open && <button disabled={busy} className="mini" title={`Records for ${from} to ${to}`}
      onClick={() => { if (window.confirm(`Mark ${m.name} as requested for ${from} → ${to}?`)) go({ action: "pull_requested", muni_id: m.muni_id, period_from: from, period_to: to }); }}>✉️ Requested</button>}
    {open && <button disabled={busy} className="mini go"
      onClick={() => { const r = window.prompt(`${m.name}: how many records came in? (0 = nothing this period, empty = not counted yet)`, ""); if (r !== null) go({ action: "pull_received", muni_id: m.muni_id, records: r }); }}>✅ Received</button>}
    {m.channel === "website" && <button disabled={busy} className="mini go" onClick={async () => { setBusy(true); const r = await fetch("/api/cities/action", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "pull_website", muni_id: m.muni_id }) }).then((x) => x.json()); setBusy(false); window.alert(r.ok ? (r.manual ? "This city blocks automatic downloads. Opening its report page: download the new month and use ⬆ Upload report." : r.loaded?.length ? "Loaded: " + r.loaded.map((l: any) => `${l.month} (${l.rows} rows)`).join(", ") : "Nothing new on the website yet.") : "Error: " + r.error); if (r.manual) window.open(r.url, "_blank"); else location.reload(); }}>⬇ Pull from website</button>}
    {m.channel === "website" && <label className="mini go" style={{ cursor: "pointer" }} title="Downloaded the monthly PDF yourself? Upload it here and the system reads it">⬆ Upload report
      <input type="file" accept="application/pdf" multiple style={{ display: "none" }} onChange={async (e) => {
        const files = Array.from(e.target.files || []); if (!files.length) return; setBusy(true); const out: string[] = [];
        for (const f of files) {
          const guess = (f.name.match(/(20\d{2})[-_ ]?(\d{2})/) || []).slice(1, 3).join("-");
          const month = window.prompt(`${f.name}\nWhich month is this report? (YYYY-MM)`, guess); if (!month) continue;
          const b64 = await new Promise<string>((ok) => { const rd = new FileReader(); rd.onload = () => ok(String(rd.result).split(",")[1]); rd.readAsDataURL(f); });
          const r = await fetch("/api/cities/action", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "pull_website", muni_id: m.muni_id, pdf: { month, b64, url: "upload:" + f.name } }) }).then((x) => x.json()).catch((x) => ({ ok: false, error: String(x) }));
          out.push(r.ok ? (r.loaded?.length ? r.loaded.map((l: any) => `${l.month}: ${l.rows} rows${l.note ? " (" + l.note + ")" : ""}`).join(", ") : `${month}: already loaded`) : `${month}: error ${r.error}`);
        }
        setBusy(false); window.alert(out.join("\n") || "Nothing uploaded."); location.reload();
      }} /></label>}
    {m.portal_url && <button disabled={busy} className="mini" onClick={() => go({ action: "portal_checked", muni_id: m.muni_id })}>👀 Checked portal</button>}
  </div>;
}
