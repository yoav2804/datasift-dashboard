import { NextResponse } from "next/server";
import { syncTextivo } from "@/lib/textivo";
import { pushNewLeads, backfill, pullDeals } from "@/lib/ghl-textivo";
export const maxDuration = 300;
// Nightly (and on demand): READ ONLY copy of Textivo campaigns, messages, opt-outs, lists, contacts and pipeline.
// Then the GHL TJ Capital sync: new qualified leads out, backlog linked read-only, deal stages back into the Tracker.
export async function GET(req: Request) {
  const ok = req.headers.get("authorization") === `Bearer ${process.env.CRON_SECRET}` || (req.headers.get("cookie") || "").includes(`ds_auth=${process.env.DASH_TOKEN}`);
  if (!ok) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    const t = await syncTextivo();
    const err = (e: any) => ({ error: String(e.message).slice(0, 300) });
    const ghl = { push: await pushNewLeads(60e3).catch(err), link: await backfill({ create: false }, 60e3).catch(err), deals: await pullDeals().catch(err) };
    return NextResponse.json({ ok: true, ...t, ghl });
  }
  catch (e: any) { return NextResponse.json({ ok: false, error: e.message }, { status: 500 }); }
}
