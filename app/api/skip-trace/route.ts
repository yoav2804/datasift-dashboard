import { NextResponse } from "next/server";
import { pickQueue, runSkipTrace, CREDITS_PER_HIT, MAX_PER_CALL } from "@/lib/skiptrace";
export const maxDuration = 120;
// Dashboard only (login cookie, via middleware).
// GET  ?muni=stl-hazelwood&limit=10            -> preview: which addresses would be sent, nothing is called
// POST {muni, limit, sandbox}                 -> runs the trace (sandbox = Tracerfy's free mock server)
export async function GET(req: Request) {
  const u = new URL(req.url);
  const muni = u.searchParams.get("muni") || "stl-hazelwood";
  const limit = Math.min(MAX_PER_CALL, Number(u.searchParams.get("limit") || 10));
  try {
    const q = await pickQueue(muni, limit);
    return NextResponse.json({ ok: true, muni, remaining: q.remaining, max_credits: q.items.length * CREDITS_PER_HIT, items: q.items.map((i: any) => i.request) });
  } catch (e: any) { return NextResponse.json({ ok: false, error: e.message }, { status: 500 }); }
}
export async function POST(req: Request) {
  const b = await req.json().catch(() => ({}));
  try { return NextResponse.json(await runSkipTrace(String(b.muni || "stl-hazelwood"), Number(b.limit || 10), b.sandbox !== false)); }
  catch (e: any) { return NextResponse.json({ ok: false, error: e.message }, { status: 500 }); }
}
