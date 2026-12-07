import { NextResponse } from "next/server";
import { queueFollowUps } from "@/lib/cities/followup";
import { queuePullRequests } from "@/lib/cities/pulls";
import { pullWebsite } from "@/lib/cities/reports";
import { select } from "@/lib/sb";
// Daily (cron) or from the dashboard: queue follow-ups that are due. Drafts wait for approval unless auto_send is on.
export const maxDuration = 60;
export async function GET(req: Request) {
  const ok = req.headers.get("authorization") === `Bearer ${process.env.CRON_SECRET}` || (req.headers.get("cookie") || "").includes(`ds_auth=${process.env.DASH_TOKEN}`);
  if (!ok) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  // cities that publish their report on a website: load any new month (Hazelwood posts around the 10th)
  const web: any[] = [];
  for (const m of await select("municipalities", { onboarded: "eq.true", channel: "eq.website", portal_url: "not.is.null", decision: "not.in.(red_line,declined)", select: "muni_id" }))
    try { web.push({ muni: m.muni_id, ...(await pullWebsite(m.muni_id)) }); } catch (e: any) { web.push({ muni: m.muni_id, error: e.message }); }
  return NextResponse.json({ ...(await queueFollowUps()), ...(await queuePullRequests()), web });
}
