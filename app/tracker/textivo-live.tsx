"use client";
import { useState } from "react";
// Switch Textivo live updates on (Textivo then tells us about every reply, delivery, opt-out and lead within seconds), or send a test event.
export function LiveButton({ on }: { on: boolean }) {
  const [s, setS] = useState("");
  async function go(test: boolean) {
    setS(test ? "asking Textivo for a test event…" : "switching on…");
    const r = await fetch("/api/textivo-webhook/setup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ test }) })
      .then((x) => x.json()).catch((x) => ({ ok: false, error: String(x) }));
    setS(r.ok ? (test ? "✅ Test event sent. Refresh in a few seconds: the line above shows it." : "✅ Live updates are on.") : `Error: ${r.error}`);
    if (r.ok) setTimeout(() => location.reload(), 3000);
  }
  return (<div className="row" style={{ gap: 8, alignItems: "center" }}>
    <span><b>Live updates from Textivo</b> <span className="muted">replies, deliveries, opt-outs and leads reach the Tracker within minutes, not the next morning.</span></span>
    <button className={on ? "" : "primary"} onClick={() => go(false)} disabled={!!s && !s.startsWith("Error")}>{on ? "Re-connect" : "Switch on"}</button>
    {on && <button onClick={() => go(true)} disabled={!!s && !s.startsWith("Error")}>Send a test event</button>}
    {s && <span className="muted">{s}</span>}</div>);
}
