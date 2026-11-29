"use client";
import { useState } from "react";
// Two buttons: a free sandbox test, and the real trace (asks for a second click before spending credits).
export default function RunButtons({ muni, limit, maxCredits }: { muni: string; limit: number; maxCredits: number }) {
  const [s, setS] = useState(""); const [arm, setArm] = useState(false);
  async function go(sandbox: boolean) {
    setS(sandbox ? "Running the free sandbox test…" : `Tracing ${limit} properties…`); setArm(false);
    const r = await (await fetch("/api/skip-trace", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ muni, limit, sandbox }) })).json();
    setS(r.ok ? `Done${r.sandbox ? " (sandbox)" : ""}: ${r.items} sent, ${r.hits} found, ${r.phones} phones, ${r.credits} credits` : `Error: ${r.error}`);
    setTimeout(() => location.reload(), 2500);
  }
  return (<div style={{ display: "grid", gap: 8, justifyItems: "end" }}>
    <div style={{ display: "flex", gap: 8 }}>
      <button onClick={() => go(true)} disabled={!!s && !s.startsWith("Done") && !s.startsWith("Error")}>Sandbox test (free)</button>
      {!arm ? <button className="primary" onClick={() => setArm(true)} disabled={!limit}>Run live trace: {limit} properties</button>
            : <button className="primary" onClick={() => go(false)}>Confirm: up to {maxCredits} credits</button>}
    </div>
    <span className="muted">{s || "Only properties not traced before. Misses cost nothing."}</span></div>);
}
