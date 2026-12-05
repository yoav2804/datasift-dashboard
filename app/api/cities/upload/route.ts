import { NextResponse } from "next/server";
import { loadTable } from "@/lib/cities/tableload";
import { pullWebsite } from "@/lib/cities/reports";
export const maxDuration = 120;
// Dashboard only (login cookie, via middleware). One file a city sent or published -> one list with its list ID.
// POST {muni_id, filename, b64, month?}: CSV / Excel are read as a table; a PDF goes to the city's own PDF reader (month = YYYY-MM).
// Or {muni_id, filename, url, month?}: a document link a city's portal emailed us (NextRequest release links); the server downloads it.
const LINK_HOSTS = /(^|\.)nextrequest\.com$/i;
export async function POST(req: Request) {
  const b = await req.json().catch(() => ({}));
  try {
    if (!b.muni_id || !(b.b64 || b.url) || !b.filename) throw new Error("muni_id, filename and b64 or url are required");
    if (!b.b64) {
      const u = new URL(String(b.url));
      if (u.protocol !== "https:" || !LINK_HOSTS.test(u.hostname)) throw new Error("Only NextRequest document links can be downloaded by the server");
      if (!/\/download$/.test(u.pathname)) u.pathname = u.pathname.replace(/\/?$/, "/download");
      const res = await fetch(u.toString(), { redirect: "follow", headers: { "user-agent": "Mozilla/5.0 TJ-Capital-DataManager", accept: "application/pdf,*/*" } });
      const type = res.headers.get("content-type") || "";
      if (!res.ok || !/pdf|octet-stream/i.test(type)) throw new Error(`The link did not return a PDF (${res.status} ${type})`);
      b.b64 = Buffer.from(await res.arrayBuffer()).toString("base64");
    }
    const buf = Buffer.from(String(b.b64), "base64");
    if (/\.pdf$/i.test(b.filename)) {
      if (!/^\d{4}-\d{2}$/.test(b.month || "")) throw new Error("Which month is this PDF? (YYYY-MM)");
      return NextResponse.json({ ok: true, ...(await pullWebsite(String(b.muni_id), { pdf: { month: b.month, b64: b.b64, url: "upload:" + b.filename } })) });
    }
    return NextResponse.json(await loadTable(String(b.muni_id), String(b.filename), buf));
  } catch (e: any) { return NextResponse.json({ ok: false, error: e.message }, { status: 500 }); }
}
