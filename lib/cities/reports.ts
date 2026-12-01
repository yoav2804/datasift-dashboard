import { createHash } from "crypto";
import { pdfRuns } from "./pdftext";
import { select, upsert, update } from "../sb";

// City reports published on a website (Hazelwood: "<Month> YYYY_Code Violations" in its Document Center, around the 10th).
// pullWebsite() finds the months we don't have yet, downloads each PDF, reads the table, and loads it as one list:
// muni_files + muni_records + a received pull with its list ID. Same normalization as the earlier Hazelwood loads (parser hz-3).
const SUFFIX: Record<string, string> = { DRIVE: "DR", DRI: "DR", AVENUE: "AVE", STREET: "ST", LANE: "LN", COURT: "CT", CIRCLE: "CIR", PLACE: "PL", ROAD: "RD", BOULEVARD: "BLVD", TERRACE: "TER", PARKWAY: "PKWY" };
export const normAddr = (a: string) => (a || "").toUpperCase().replace(/[^A-Z0-9 ]/g, " ").split(/\s+/).filter(Boolean).map((p) => SUFFIX[p] || p).join(" ");
const normStatus = (s: string) => {
  const v = (s || "").trim().toLowerCase().replace(/\s+/g, " ");
  if (v.startsWith("summons") || v.startsWith("citation")) return "citation";
  if (v.startsWith("incomple")) return "incomplete";
  return ({ fail: "fail", pass: "pass", condemned: "condemned", condenmed: "condemned", closed: "closed" } as any)[v] || v || null;
};
const DATE = /^\d{1,2}\/\d{1,2}\/\d{4}$/;

export type Row = { source_row: number; address_raw: string; address_norm: string; date: string; status: string | null; violation_type: string; ward: string | null };

// Table: Address | Date | Status | Violation Type | Ward. Columns are found from the header run positions.
export function parseCodeViolationTable(buf: Buffer): Row[] {
  const runs = pdfRuns(buf).filter((r) => r.s.trim());
  const hx = (name: string) => runs.find((r) => r.s.trim() === name)?.x;
  const dX = hx("Date") ?? 187, sX = hx("Status") ?? 271, tX = hx("Violation Type") ?? 393, wX = hx("Ward") ?? 512;
  const addrMax = dX - 22, statusMin = (dX + sX) / 2 + 20, typeMin = sX + 50, wardMin = wX - 4;
  // runs come in drawing order; a row's cells can be split across content streams, so cells are matched to a row by height
  const rows: any[] = []; let pending: string[] = [];
  const rowAt = (y: number) => { for (let i = rows.length - 1; i >= Math.max(0, rows.length - 8); i--) if (Math.abs(rows[i].y - y) < 1.5) return rows[i]; return null; };
  for (const r of runs) {
    const s = r.s.trim();
    if (["Address", "Date", "Status", "Violation Type", "Ward"].includes(s) || /CODE VIOLATIONS/i.test(s)) continue;
    if (DATE.test(s) && r.x > addrMax - 30 && r.x < statusMin) {
      const [m, d, y] = s.split("/").map(Number);
      rows.push({ y: r.y, address_raw: pending.join(" "), date: `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`, status_raw: "", type: "", ward: null });
      pending = []; continue;
    }
    if (r.x < addrMax) { pending.push(s); continue; }
    const row = rowAt(r.y) || rows[rows.length - 1]; if (!row) continue;
    if (r.x >= wardMin && /^\d{1,2}$/.test(s)) { row.ward = s; continue; }
    if (r.x < typeMin && r.x >= statusMin - 40 && !row.type) { row.status_raw = (row.status_raw + " " + s).trim(); continue; }
    row.type = (row.type + " " + s).trim();
  }
  return rows.map((c: any, i) => {
    const raw = c.address_raw.replace(/,?\s*HAZELWOOD\s*,?\s*MO\s*\d{5}\s*$/i, "").replace(/,\s*$/, "").replace(/\s+/g, " ").trim();
    return { source_row: i + 1, address_raw: raw, address_norm: normAddr(raw), date: c.date, status: normStatus(c.status_raw), violation_type: c.type.replace(/\s+/g, " "), ward: c.ward };
  });
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

// Hazelwood: list the Code Violations PDFs on the Monthly Reports page, load the months we don't have.
export async function pullWebsite(muniId: string, opts: { only?: string } = {}) {
  const [m] = await select("municipalities", { muni_id: `eq.${muniId}`, select: "muni_id,name,source_id,portal_url,cadence_days" });
  if (!m?.portal_url) throw new Error("no website for " + muniId);
  const base = new URL(m.portal_url);
  const html = await (await fetch(m.portal_url, { headers: { "user-agent": "Mozilla/5.0 TJ-Capital-DataManager" } })).text();
  const links = Array.from(html.matchAll(/href="([^"]*DocumentCenter\/View\/\d+[^"]*)"[^>]*>\s*([^<]*?Code Violations[^<]*)</gi)).map((x) => ({ url: new URL(x[1], base).toString(), title: x[2].trim() }));
  const have = new Set((await select("muni_files", { muni_id: `eq.${muniId}`, select: "period_month" })).map((f: any) => String(f.period_month).slice(0, 7)));
  const done: any[] = [];
  for (const l of links) {
    const t = l.title.match(/(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{4})/i);
    if (!t) continue;
    const ym = `${t[2]}-${String(MONTHS.findIndex((x) => x.toLowerCase() === t[1].toLowerCase()) + 1).padStart(2, "0")}`;
    if (have.has(ym) || (opts.only && opts.only !== ym)) continue;
    const buf = Buffer.from(await (await fetch(l.url, { headers: { "user-agent": "Mozilla/5.0 TJ-Capital-DataManager" } })).arrayBuffer());
    const rows = parseCodeViolationTable(buf);
    if (!rows.length) { done.push({ month: ym, rows: 0, note: "no rows read" }); continue; }
    const fileId = `${muniId}-${ym}`, listId = `${m.source_id}-${ym}`, now = new Date().toISOString();
    const sc: Record<string, number> = {}; rows.forEach((r) => { sc[r.status || "?"] = (sc[r.status || "?"] || 0) + 1; });
    await upsert("muni_files", [{ file_id: fileId, muni_id: muniId, filename: l.title + ".pdf", sha256: createHash("sha256").update(buf).digest("hex"), gmail_message_id: l.url,
      period_month: `${ym}-01`, received_at: now, parser_version: "hz-web-1", row_count: rows.length, address_count: new Set(rows.map((r) => r.address_norm)).size, status_counts: sc, loaded_at: now, list_id: listId }], { onConflict: "file_id" });
    await upsert("muni_records", rows.map((r) => ({ file_id: fileId, muni_id: muniId, source_row: r.source_row, address_norm: r.address_norm, event_date: r.date, status: r.status, violation_type: r.violation_type, ward: r.ward })), { onConflict: "file_id,source_row" });
    const end = new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0)).toISOString().slice(0, 10);
    await upsert("muni_pulls", [{ list_id: listId, muni_id: muniId, period_from: `${ym}-01`, period_to: end, channel: "website", requested_at: now, received_at: now, status: "received", records: rows.length, file_id: fileId, note: l.url }], { onConflict: "list_id" });
    done.push({ month: ym, rows: rows.length, list_id: listId });
  }
  if (done.length) {
    const next = new Date(Date.now() + (m.cadence_days || 30) * 864e5).toISOString().slice(0, 10);
    await update("municipalities", { muni_id: `eq.${muniId}` }, { last_received_at: new Date().toISOString(), next_pull_at: next, portal_checked_at: new Date().toISOString() });
  }
  return { found: links.map((l) => l.title), loaded: done };
}
