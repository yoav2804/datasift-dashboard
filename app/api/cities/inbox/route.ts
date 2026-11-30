import { NextResponse } from "next/server";
import { googleUser } from "@/lib/cities/google";
import { ingest } from "@/lib/cities/inbox";
import { queueFollowUps } from "@/lib/cities/followup";
export const maxDuration = 120;
// Called by the Apps Script in John's Gmail every 15 minutes with recent mail. Auth = John's Google token.
export async function POST(req: Request) {
  const who = await googleUser(req);
  if (!who) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const b = await req.json().catch(() => ({}));
  try {
    const r = await ingest(Array.isArray(b.messages) ? b.messages : []);
    const f = await queueFollowUps();
    return NextResponse.json({ ok: true, ...r, followups_queued: f.queued });
  } catch (e: any) { return NextResponse.json({ ok: false, error: e.message }, { status: 500 }); }
}
