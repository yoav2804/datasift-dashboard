import { NextResponse } from "next/server";
import { pushNewLeads, backfill, pullDeals, status } from "@/lib/ghl-textivo";
export const maxDuration = 300;
// Dashboard only (login cookie, via middleware). Textivo leads <-> GHL TJ Capital.
//   GET                                   -> state of every linked lead
//   POST {action:"push"}                  -> send new qualified leads now (also runs after every Textivo sync)
//   POST {action:"link"}                  -> backlog, READ ONLY: link the ones GHL already has
//   POST {action:"approve", ids?: [...]}  -> backlog: create the rest in GHL (John's OK)
//   POST {action:"deals"}                 -> read GHL stages back into the Tracker
export async function GET() {
  try { return NextResponse.json({ ok: true, ...(await status()) }); }
  catch (e: any) { return NextResponse.json({ ok: false, error: e.message }, { status: 500 }); }
}
export async function POST(req: Request) {
  const b = await req.json().catch(() => ({}));
  try {
    if (b.action === "push") return NextResponse.json({ ok: true, ...(await pushNewLeads(240e3)) });
    if (b.action === "link") return NextResponse.json({ ok: true, ...(await backfill({ create: false })) });
    if (b.action === "approve") return NextResponse.json({ ok: true, ...(await backfill({ create: true, ids: Array.isArray(b.ids) ? b.ids.map(String) : undefined })) });
    if (b.action === "deals") return NextResponse.json({ ok: true, ...(await pullDeals()) });
    return NextResponse.json({ ok: false, error: "unknown action" }, { status: 400 });
  } catch (e: any) { return NextResponse.json({ ok: false, error: e.message }, { status: 500 }); }
}
