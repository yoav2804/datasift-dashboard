import { NextResponse } from "next/server";
import { createBatch, batchCsv } from "@/lib/texting";
export const maxDuration = 60;
// Dashboard only (login cookie, via middleware).
// POST {muni}                                   -> freezes what is waiting into a batch ("sent to texting") and returns its ID
// POST {muni, mark: true, sent_at, platform}     -> records a list that was sent before this page existed
// GET  ?batch=<ID>                               -> that batch's file (the same file every time)
export async function POST(req: Request) {
  const b = await req.json().catch(() => ({}));
  try {
    if (!b.muni) throw new Error("muni is required");
    return NextResponse.json(await createBatch(String(b.muni), { platform: b.platform, sentAt: b.sent_at, how: b.mark ? "marked" : "download", note: b.note }));
  } catch (e: any) { return NextResponse.json({ ok: false, error: e.message }, { status: 500 }); }
}
export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get("batch");
  if (!id) return NextResponse.json({ ok: false, error: "batch is required" }, { status: 400 });
  try {
    const { csv, filename } = await batchCsv(id);
    return new Response(csv, { headers: { "Content-Type": "text/csv", "Content-Disposition": `attachment; filename="${filename}"` } });
  } catch (e: any) { return NextResponse.json({ ok: false, error: e.message }, { status: 500 }); }
}
