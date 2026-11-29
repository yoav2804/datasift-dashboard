import { NextResponse } from "next/server";
import { enrichCase } from "@/lib/foreclosure/enrich";
export const maxDuration = 120;
// Dashboard only (login cookie). ?case=ID runs trace + GHL for one verified case; &dry=1 shows what would happen.
export async function GET(req: Request) {
  const u = new URL(req.url);
  const id = Number(u.searchParams.get("case"));
  if (!id) return NextResponse.json({ ok: false, error: "case id required" }, { status: 400 });
  try { return NextResponse.json(await enrichCase(id, { dry: u.searchParams.get("dry") === "1" })); }
  catch (e: any) { return NextResponse.json({ ok: false, case_id: id, error: e.message }, { status: 500 }); }
}
