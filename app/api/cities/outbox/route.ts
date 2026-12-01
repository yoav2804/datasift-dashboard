import { NextResponse } from "next/server";
import { googleUser } from "@/lib/cities/google";
import { select, update } from "@/lib/sb";
import { openPull } from "@/lib/cities/pulls";
// The Apps Script asks for approved mail to send (GET) and reports back what it sent (POST). Auth = John's Google token.
export async function GET(req: Request) {
  if (!(await googleUser(req))) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const rows = await select("muni_outbox", { status: "eq.approved", order: "approved_at.asc", limit: "20", select: "id,thread_id,to_addrs,subject,body" });
  return NextResponse.json({ ok: true, items: rows });
}
export async function POST(req: Request) {
  if (!(await googleUser(req))) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const b = await req.json().catch(() => ({}));
  await update("muni_outbox", { id: `eq.${Number(b.id)}`, status: "eq.approved" }, b.error
    ? { status: "failed", error: String(b.error).slice(0, 500) }
    : { status: "sent", sent_at: new Date().toISOString(), gmail_id: b.gmail_id ?? null });
  if (!b.error) { const [it] = await select("muni_outbox", { id: `eq.${Number(b.id)}`, select: "muni_id,kind,subject,period_from,period_to" }); if (it?.kind === "pull_request") await openPull(it); }
  return NextResponse.json({ ok: true });
}
