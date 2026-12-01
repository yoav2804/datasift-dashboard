import { NextResponse } from "next/server";
import { queueFollowUps } from "@/lib/cities/followup";
import { queuePullRequests } from "@/lib/cities/pulls";
// Daily (cron) or from the dashboard: queue follow-ups that are due. Drafts wait for approval unless auto_send is on.
export async function GET(req: Request) {
  const ok = req.headers.get("authorization") === `Bearer ${process.env.CRON_SECRET}` || (req.headers.get("cookie") || "").includes(`ds_auth=${process.env.DASH_TOKEN}`);
  if (!ok) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return NextResponse.json({ ...(await queueFollowUps()), ...(await queuePullRequests()) });
}
