import { NextResponse } from "next/server";
// Replaced on 2026-12-05: a texting file is now downloaded from the Skip trace page ("Download for texting"),
// which records it as sent so nothing goes to texting twice or untracked. Old links land here.
export async function GET() {
  return NextResponse.json({ ok: false, error: "Use the Skip trace page: Download for texting. It records what was sent; re-downloads are in its log." }, { status: 410 });
}
