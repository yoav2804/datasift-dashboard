import { NextResponse } from "next/server";
import { createBatch, batchCsv } from "@/lib/texting";
import { pushBatch, pushPull } from "@/lib/textivo-push";
export const maxDuration = 300;
// Dashboard only (login cookie, via middleware).
// POST {muni}                                   -> freezes what is waiting into a batch ("sent to texting") and returns its ID
// POST {muni, push: true}                       -> the same, then sends the batch straight into a new Textivo list (no file)
// POST {batch, push: true, resume?}             -> sends an existing batch to Textivo, or continues one (answer has more: true until done)
// POST {pull, push: true, resume?}              -> sends a confirmed PropStream pull's import file into a Textivo list named by the pull ID
// POST {muni, mark: true, sent_at, platform}     -> records a list that was sent before this page existed
// GET  ?batch=<ID>                               -> that batch's file (the same file every time)
export async function POST(req: Request) {
  const b = await req.json().catch(() => ({}));
  try {
    if (b.pull && b.push) return NextResponse.json(await pushPull(String(b.pull), { resume: !!b.resume, refresh: !!b.refresh }));
    if (b.batch && b.push) return NextResponse.json(await pushBatch(String(b.batch), { resume: !!b.resume, refresh: !!b.refresh }));
    if (!b.muni) throw new Error("muni is required");
    const made = await createBatch(String(b.muni), { platform: b.push ? "textivo" : b.platform, sentAt: b.sent_at, how: b.mark ? "marked" : "download", note: b.note });
    if (!b.push || !made.ok || !made.batch_id) return NextResponse.json(made);
    try { return NextResponse.json({ ...made, push: await pushBatch(made.batch_id) }); }
    // the batch is frozen either way; a failed push can be retried from the log
    catch (e: any) { return NextResponse.json({ ...made, push: { ok: false, error: e.message } }); }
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
