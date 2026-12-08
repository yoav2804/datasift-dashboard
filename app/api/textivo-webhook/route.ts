import { NextResponse } from "next/server";
import { verify, webhookSecret, storeEvent } from "@/lib/textivo-webhook";
import { syncAfterWebhook } from "@/lib/textivo";
export const maxDuration = 120;
// Public (Textivo calls it), so nothing is trusted without a valid signature. Unsigned or stale -> 401 and nothing stored.
export async function POST(req: Request) {
  const raw = await req.text();
  const secret = await webhookSecret().catch(() => null);
  if (!secret) return NextResponse.json({ ok: false, error: "not set up" }, { status: 503 });
  if (!verify(raw, req.headers.get("x-textivo-signature"), secret)) return NextResponse.json({ ok: false, error: "bad signature" }, { status: 401 });
  let body: any; try { body = JSON.parse(raw); } catch { return NextResponse.json({ ok: false, error: "not JSON" }, { status: 400 }); }
  const event = await storeEvent(body);
  if (body?.test || body?.data?.test) return NextResponse.json({ ok: true, event, test: true });
  // the event is saved; a sync failing here is picked up by the next one (or the nightly run), so Textivo still gets 200
  const sync = await syncAfterWebhook().catch((e: any) => ({ error: String(e.message).slice(0, 200) }));
  return NextResponse.json({ ok: true, event, sync: "counts" in (sync as any) ? "done" : sync });
}
