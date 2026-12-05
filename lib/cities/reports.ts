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

// Overland: "Code Compliance Report" (Crystal/DevExpress). One case per line: EN##-#### | address (+ parcel locator under it) |
// category | date filed | status (OPEN - ... / CLOSED - ...) | next action | next action date | date closed.
// Two layouts: Sep 2026 on (… Category | Date Filed | Status) and the older one (Parcel | Date Filed | Category | Date Closed,
// no status: a close date = closed, none = still open). Some exports carry several fonts whose glyph tables collide, so the
// text is read both ways (ToUnicode tables / plain glyph shift) and the reading with more case numbers wins.
export function parseOverlandTable(buf: Buffer): Row[] {
  const anchors = (rs: { s: string }[]) => rs.filter((r) => /^EN\d{2}-\d{3,5}$/.test(r.s.trim())).length;
  const a = pdfRuns(buf).filter((r) => r.s.trim()), b = pdfRuns(buf, { shiftOnly: true }).filter((r) => r.s.trim());
  const runs = anchors(b) > anchors(a) ? b : a;
  if (runs.some((r) => /^Date Closed$/.test(r.s.trim())) && !runs.some((r) => /^Status$/.test(r.s.trim()))) return parseOverlandOld(runs);
  const rows: any[] = []; let cur: any = null;
  for (const r of runs) {
    const s = r.s.trim();
    if (/^EN\d{2}-\d{3,5}$/.test(s) && r.x < 80) { cur = { y: r.y, case_no: s, address: "", parcel: "", type: "", filed: "", status_raw: "" }; rows.push(cur); continue; }
    if (!cur || r.y > cur.y + 2 || r.y < cur.y - 22) continue;
    if (r.x >= 100 && r.x < 240) { if (/^\d{2}[A-Z]\d{6}$/.test(s)) cur.parcel = s; else if (Math.abs(r.y - cur.y) < 2) cur.address = (cur.address + " " + s).trim(); }
    else if (r.x >= 240 && r.x < 350 && Math.abs(r.y - cur.y) < 2) cur.type = (cur.type + " " + s).trim();
    else if (r.x >= 350 && r.x < 425 && DATE.test(s) && !cur.filed) cur.filed = s;
    else if (r.x >= 425 && r.x < 530 && Math.abs(r.y - cur.y) < 2) cur.status_raw = (cur.status_raw + " " + s).trim();
  }
  return rows.filter((c) => c.address && c.filed).map((c, i) => {
    const [m, d, y] = c.filed.split("/").map(Number);
    const st = c.status_raw.toUpperCase();
    const status = /CONDEMN/.test(st) ? "condemned" : /CITATION|SUMMONS|COURT|FINDINGS|HEARING/.test(st) ? "citation" : /^OPEN/.test(st) || !st ? "fail" : /CLOSED|ABATED|COMPLIED|VOID/.test(st) ? "pass" : st.toLowerCase();
    return { source_row: i + 1, address_raw: c.address, address_norm: normAddr(c.address), date: `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`,
      status, violation_type: c.type.replace(/^NA - /, ""), ward: null, parcel_id: c.parcel || null, case_no: c.case_no, status_raw: c.status_raw } as any;
  });
}

function parseOverlandOld(runs: { x: number; y: number; s: string }[]): Row[] {
  const rows: any[] = []; let cur: any = null;
  for (const r of runs) {
    const s = r.s.trim();
    if (/^EN\d{2}-\d{3,5}$/.test(s) && r.x < 80) { cur = { y: r.y, case_no: s, address: "", parcel: "", type: "", filed: "", closed: "" }; rows.push(cur); continue; }
    if (!cur || Math.abs(r.y - cur.y) > 6) continue;
    if (r.x >= 100 && r.x < 240) cur.address = (cur.address + " " + s).trim();
    else if (r.x >= 240 && r.x < 320 && /^\d{2}[A-Z]\d{6}$/.test(s)) cur.parcel = s;
    else if (r.x >= 320 && r.x < 400 && DATE.test(s)) cur.filed = s;
    else if (r.x >= 400 && r.x < 680) cur.type = (cur.type + " " + s).trim();
    else if (r.x >= 680 && DATE.test(s)) cur.closed = s;
  }
  return rows.filter((c) => c.address && c.filed).map((c, i) => {
    const [m, d, y] = c.filed.split("/").map(Number);
    return { source_row: i + 1, address_raw: c.address, address_norm: normAddr(c.address), date: `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`,
      status: c.closed ? "pass" : "fail", violation_type: c.type.replace(/^NA - /, ""), ward: null, parcel_id: c.parcel || null, case_no: c.case_no, status_raw: c.closed ? `CLOSED ${c.closed}` : "OPEN" } as any;
  });
}

// Berkeley "Case Violation Report" (NextRequest release, Print-to-PDF of their Excel): Parcel # | Parcel Address | Violation Name | Violation Date | Status.
// Court -> citation, Open / Pending -> fail, Closed -> pass. "ADDRESS - BUSINESS NAME" keeps only the address; such rows are flagged as business.
export function parseBerkeleyCaseReport(buf: Buffer): Row[] {
  const runs = pdfRuns(buf).filter((r) => r.s.trim());
  const rows: any[] = []; let cur: any = null; let page = 0, lastY = -1;
  for (const r of runs) {
    const s = r.s.trim();
    if (r.y < lastY - 50) page++;   // a new page starts back at the top
    lastY = r.y;
    if (/^\d{2}[A-Z]\d{6}$/.test(s) && r.x < 100) { cur = { y: r.y, page, parcel: s, address: "", violation: "", date: "", status: "" }; rows.push(cur); continue; }
    if (!cur || cur.page !== page || Math.abs(r.y - cur.y) > 3) continue;
    if (r.x >= 100 && r.x < 420) cur.address = (cur.address + " " + s).trim();
    else if (r.x >= 420 && r.x < 900) cur.violation = (cur.violation + " " + s).trim();
    else if (r.x >= 900 && DATE.test(s)) cur.date = s;
    else if (r.x >= 945 && /^(Court|Open|Closed|Pending|[A-Za-z ]+)$/.test(s) && !cur.status) cur.status = s;
  }
  return rows.filter((c) => c.address && c.date).map((c, i) => {
    const [m, d, y] = c.date.split("/").map(Number);
    const business = !/VACANT/i.test(c.address) && /\s-\s|\//.test(c.address);
    const addr = c.address.split(/\s-\s|\//)[0].replace(/\((MAIN|REAR|FRONT)\)/i, "").replace(/["']?VACANT["']?/i, "").trim();
    const st = c.status.toLowerCase();
    return { source_row: i + 1, address_raw: c.address, address_norm: normAddr(addr), date: `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`,
      status: st === "court" ? "citation" : st === "closed" ? "pass" : st === "open" || st === "pending" ? "fail" : st || null,
      violation_type: c.violation.replace(/^Section\s+/i, "").trim(), ward: null, parcel_id: c.parcel, status_raw: c.status, owner_flag: business ? "business" : /VACANT/i.test(c.address) ? "vacant" : null } as any;
  });
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

// Cities whose monthly report is a public PDF. list = the page that links every month; title -> month; parser per layout.
type Site = { manual?: boolean; docs?: Record<string, string>; list: (m: any) => string; link: RegExp; month: (title: string) => string | null; parse: (b: Buffer) => Row[]; parser: string };
const monthName = (t: string) => { const x = t.match(/(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{4})/i); return x ? `${x[2]}-${String(MONTHS.findIndex((m) => m.toLowerCase() === x[1].toLowerCase()) + 1).padStart(2, "0")}` : null; };
const SITES: Record<string, Site> = {
  "stl-hazelwood": { list: (m) => m.portal_url, link: /href="([^"]*DocumentCenter\/View\/\d+[^"]*)"[^>]*>\s*([^<]*?Code Violations[^<]*)</gi, month: monthName, parse: parseCodeViolationTable, parser: "hz-web-1" },
  // Overland's Document Center tree is loaded by script, so the monthly PDFs are listed here by id (2026 folder, "Code Compliance Reports").
  // Overland's site blocks our server, so its reports are downloaded by hand from the Document Center and uploaded on the Cities page.
  // Berkeley releases a "Case Violation Report" PDF on NextRequest; John downloads it and uploads it on the Cities page.
  "stl-berkeley": { manual: true, list: (m) => m?.portal_url || "https://cityofberkeleymo.nextrequest.com/", link: /$^/g, month: (t) => { const x = t.match(/(20\d{2})-(\d{2})/); return x ? `${x[1]}-${x[2]}` : null; }, parse: parseBerkeleyCaseReport, parser: "bk-case-1" },
  "stl-overland": { manual: true, list: () => "https://www.overlandmo.org/DocumentCenter/Index/484", link: /href="([^"]*DocumentCenter\/View\/\d+[^"]*)"[^>]*>\s*([^<]*?Code Compliance[^<]*)</gi,
    month: (t) => { const x = t.match(/(20\d{2})-(\d{2})/); return x ? `${x[1]}-${x[2]}` : null; }, parse: parseOverlandTable, parser: "ov-web-2" },
};

export async function pullWebsite(muniId: string, opts: { only?: string; from?: string; pdf?: { month: string; b64: string; url?: string } } = {}) {
  const [m] = await select("municipalities", { muni_id: `eq.${muniId}`, select: "muni_id,name,source_id,portal_url,cadence_days,backfill_from" });
  const site = SITES[muniId];
  if (!site) throw new Error("no website reader for " + muniId);
  const listUrl = site.list(m); const base = new URL(listUrl);
  if (opts.pdf) opts.only = opts.pdf.month;
  if (site.manual && !opts.pdf) return { manual: true, url: listUrl, found: [], loaded: [] };
  const html = site.docs || opts.pdf ? "" : await (await fetch(listUrl, { headers: { "user-agent": "Mozilla/5.0 TJ-Capital-DataManager" } })).text();
  const seenUrl = new Set<string>();
  const known = Object.entries(site.docs || {}).map(([ym, id]) => ({ url: new URL(`/DocumentCenter/View/${id}`, base).toString(), title: `${ym} Code Compliance Report` }));
  if (opts.pdf) known.push({ url: opts.pdf.url || `upload:${opts.pdf.month}`, title: `${opts.pdf.month} Code Compliance Report` });
  const links = [...known, ...(html ? Array.from(html.matchAll(site.link)) : []).filter((x) => x[1] && x[2]).map((x) => ({ url: new URL(x[1], base).toString(), title: x[2].replace(/\s+/g, " ").trim() }))].filter((l) => !seenUrl.has(l.url.toLowerCase()) && seenUrl.add(l.url.toLowerCase()));
  const from = opts.from || (m.backfill_from ? String(m.backfill_from).slice(0, 7) : "0000-00");
  const have = new Set((await select("muni_files", { muni_id: `eq.${muniId}`, select: "period_month" })).map((f: any) => String(f.period_month).slice(0, 7)));
  const done: any[] = [];
  for (const l of links) {
    const ym = site.month(l.title);
    if (!ym || ym < from || have.has(ym) || (opts.only && opts.only !== ym)) continue;
    have.add(ym);
    let buf: Buffer;
    if (opts.pdf && opts.pdf.month === ym) buf = Buffer.from(opts.pdf.b64, "base64");
    else {
      try { buf = Buffer.from(await (await fetch(l.url, { headers: { "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36", accept: "application/pdf,*/*" } })).arrayBuffer()); }
      catch (e: any) { done.push({ month: ym, rows: 0, note: "site blocked the server: download manually", url: l.url }); continue; }
    }
    const rows = site.parse(buf);
    if (!rows.length) { done.push({ month: ym, rows: 0, note: "no rows read" }); continue; }
    // an uploaded release closes the pull that was waiting for it (keeps its list ID and period)
    const waiting = opts.pdf ? (await select("muni_pulls", { muni_id: `eq.${muniId}`, status: "eq.requested", order: "requested_at.asc" }))[0] : null;
    const fileId = `${muniId}-${ym}`, listId = waiting?.list_id || `${m.source_id}-${ym}`, now = new Date().toISOString();
    const sc: Record<string, number> = {}; rows.forEach((r) => { sc[r.status || "?"] = (sc[r.status || "?"] || 0) + 1; });
    await upsert("muni_files", [{ file_id: fileId, muni_id: muniId, filename: l.title + ".pdf", sha256: createHash("sha256").update(buf).digest("hex"), gmail_message_id: l.url,
      period_month: `${ym}-01`, received_at: now, parser_version: site.parser, row_count: rows.length, address_count: new Set(rows.map((r) => r.address_norm)).size, status_counts: sc, loaded_at: now, list_id: listId }], { onConflict: "file_id" });
    await upsert("muni_records", rows.map((r) => ({ file_id: fileId, muni_id: muniId, source_row: r.source_row, address_norm: r.address_norm, event_date: r.date, status: r.status, violation_type: r.violation_type, ward: r.ward, parcel_id: (r as any).parcel_id ?? null, owner_flag: (r as any).owner_flag ?? null })), { onConflict: "file_id,source_row" });
    const end = new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0)).toISOString().slice(0, 10);
    await upsert("muni_pulls", [{ list_id: listId, muni_id: muniId, period_from: waiting?.period_from || `${ym}-01`, period_to: waiting?.period_to || end, channel: waiting?.channel || "website", requested_at: waiting?.requested_at || now, received_at: now, status: "received", records: rows.length, file_id: fileId, note: waiting?.note ? `${waiting.note} · ${l.url}` : l.url }], { onConflict: "list_id" });
    done.push({ month: ym, rows: rows.length, list_id: listId });
  }
  if (done.some((d) => d.rows > 0)) {
    const next = new Date(Date.now() + (m.cadence_days || 30) * 864e5).toISOString().slice(0, 10);
    await update("municipalities", { muni_id: `eq.${muniId}` }, { last_received_at: new Date().toISOString(), next_pull_at: next, portal_checked_at: new Date().toISOString() });
  }
  return { found: links.map((l) => l.title), loaded: done };
}
