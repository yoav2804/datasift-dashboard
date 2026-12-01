"use client";
import { useState } from "react";
export default function RunNow() {
  const [s, setS] = useState("");
  async function go() {
    setS("Scanning the notice index and processing new notices (can take a few minutes)…");
    const r = await (await fetch("/api/foreclosure/run")).json();
    setS(r.ok ? `Done (${r.status}): ${Object.entries(r.counts || {}).map(([k, v]) => `${k.replace(/_/g, " ")} ${v}`).join(" · ")}` : `Error: ${r.error}`);
    setTimeout(() => location.reload(), 4000);
  }
  return (<div style={{ display: "grid", gap: 6, justifyItems: "end" }}><button className="primary" onClick={go} disabled={!!s && !s.startsWith("Done") && !s.startsWith("Error")}>Run now</button>
    <span className="muted" style={{ maxWidth: 520, textAlign: "right" }}>{s || "Same worker as the schedule. Resolved cases are traced and sent to GHL New Leads; nothing is texted."}</span></div>);
}
