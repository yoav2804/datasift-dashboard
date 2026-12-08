import { NextResponse } from "next/server";
import { setupWebhook, sendTestEvent } from "@/lib/textivo-webhook";
export const maxDuration = 60;
const LIVE = "https://datasift-dashboard.vercel.app";
// Dashboard only (login cookie). POST {} -> switch live updates on (register our endpoint in Textivo). POST {test:true} -> ask Textivo for a test event.
export async function POST(req: Request) {
  const b = await req.json().catch(() => ({}));
  try {
    if (b.test) return NextResponse.json({ ok: true, result: await sendTestEvent() });
    // always the live site, even when clicked on a preview build (previews come and go; Textivo must keep one address)
    return NextResponse.json(await setupWebhook(`${LIVE}/api/textivo-webhook`));
  } catch (e: any) { return NextResponse.json({ ok: false, error: e.message }, { status: 500 }); }
}
