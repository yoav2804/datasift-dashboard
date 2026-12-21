"use client";
import { useState } from "react";

export function GhlButtons({ pending }: { pending: number }) {
  const [s, setS] = useState("");
  async function go(action: string, label: string) {
    if (action === "approve" && !confirm(`Create ${pending} older Textivo leads in GHL TJ Capital (contact + opportunity in New Leads)?`)) return;
    setS(label);
    const r = await fetch("/api/ghl-textivo", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action }) })
      .then((x) => x.json()).catch((x) => ({ ok: false, error: String(x) }));
    setS(r.ok ? `Done: ${JSON.stringify(Object.fromEntries(Object.entries(r).filter(([k]) => k !== "ok")))}` : `Error: ${r.error}`);
    if (r.ok) setTimeout(() => location.reload(), 2000);
  }
  const busy = !!s && !s.startsWith("Done") && !s.startsWith("Error");
  return (<div className="card" style={{ marginTop: 8 }}><div className="row" style={{ gap: 8, alignItems: "center", flexWrap: "wrap" }}>
    <button onClick={() => go("push", "Sending new leads…")} disabled={busy}>Send new leads now</button>
    <button onClick={() => go("link", "Looking up older leads in GHL (read only)…")} disabled={busy}>Find older leads in GHL</button>
    <button onClick={() => go("deals", "Reading GHL stages…")} disabled={busy}>Pull GHL stages now</button>
    {pending > 0 && <button className="primary" onClick={() => go("approve", "Creating older leads in GHL…")} disabled={busy}>Create the {pending} older leads in GHL</button>}
    {s && <span className="muted">{s}</span>}</div></div>);
}
