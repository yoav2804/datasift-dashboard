"use client";
import { useState } from "react";
// Owner trace (Tracerfy advanced, with DNC flags). Asks for a second click before spending credits, then waits for the queue.
export default function RunButtons({ muni, limit, maxCredits }: { muni: string; limit: number; maxCredits: number }) {
  const [s, setS] = useState(""); const [arm, setArm] = useState(false);
  const post = async (body: any) => (await fetch("/api/skip-trace", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })).json();
  async function go() {
    setArm(false); setS(`Sending ${limit} properties to Tracerfy…`);
    const sub = await post({ mode: "advanced", muni, limit });
    if (!sub.ok) return setS(`Error: ${sub.error}`);
    for (let i = 0; i < 20; i++) {
      setS(`Tracerfy is working (queue ${sub.queue_id})… ${i * 15}s`);
      await new Promise((r) => setTimeout(r, 15000));
      const c = await post({ mode: "collect", run_id: sub.run_id });
      if (!c.ok) return setS(`Error: ${c.error}`);
      if (c.ready) { setS(`Done: ${c.hits} owners found, ${c.phones} phones, ${c.credits} credits`); setTimeout(() => location.reload(), 2500); return; }
    }
    setS("Still running at Tracerfy. Refresh this page in a few minutes.");
  }
  const busy = !!s && !s.startsWith("Done") && !s.startsWith("Error") && !s.startsWith("Still");
  return (<div style={{ display: "grid", gap: 8, justifyItems: "end" }}>
    {!arm ? <button className="primary" onClick={() => setArm(true)} disabled={!limit || busy}>Owner trace: next {limit} properties</button>
          : <button className="primary" onClick={go}>Confirm: up to {maxCredits} credits (${(maxCredits * 0.02).toFixed(2)})</button>}
    <span className="muted">{s || "Owner from property records, with DNC / litigator check. Misses cost nothing."}</span></div>);
}
