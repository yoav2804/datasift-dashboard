import { NextResponse } from "next/server";
import { runWorker } from "@/lib/foreclosure/worker";
export const maxDuration = 300;
// Foreclosure worker. Scheduled (Bearer CRON_SECRET) or "Run now" from the dashboard (login cookie).
// ?from=YYYY-MM-DD overrides the window start; ?max=N limits notices fetched this run; ?skip_discovery=1 only works the queue.
export async function GET(req: Request) {
  const ok = req.headers.get("authorization") === `Bearer ${process.env.CRON_SECRET}` || (req.headers.get("cookie") || "").includes(`ds_auth=${process.env.DASH_TOKEN}`);
  if (!ok) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const u = new URL(req.url);
  const scheduled = req.headers.get("authorization") === `Bearer ${process.env.CRON_SECRET}`;
  try {
    return NextResponse.json(await runWorker({ trigger: scheduled ? "schedule" : "manual", from: u.searchParams.get("from") || undefined,
      maxDetails: Math.min(80, Number(u.searchParams.get("max") || 40)), skipDiscovery: u.searchParams.get("skip_discovery") === "1", reresolve: u.searchParams.get("reresolve") === "1" }));
  } catch (e: any) { return NextResponse.json({ ok: false, error: e.message }, { status: 500 }); }
}
