import { createHash } from "crypto";
import * as XLSX from "xlsx";
import { select, upsert, update } from "../sb";
import { normAddr } from "./reports";

// A city file that is a table (CSV or Excel) -> one list: muni_files + muni_records + a received pull with its list ID.
// Works for any table with an address column. Known layouts get their own rules:
//  · MyGov "CE Report – Case Details By Address" (University City): every case is a record; Status active = open (fail).
//  · MyGov "PI Report – Building Permits": only the distress signals are kept (vacant building registration,
//    administrative investigations incl. condemnation lifts, residential demolition that is not the city's own buyout).
const SIGNAL_PERMITS = ["Vacant Building Registration", "Administrative Investigations", "Demolition - Residential"];
const pick = (head: string[], ...res: RegExp[]) => { for (const re of res) { const i = head.findIndex((h) => re.test(h)); if (i >= 0) return i; } return -1; };
const day = (v: any): string | null => {
  if (v instanceof Date && !isNaN(+v)) return v.toISOString().slice(0, 10);
  const s = String(v ?? "").trim(); let x = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
  if (x) return `${x[3].length === 2 ? "20" + x[3] : x[3]}-${x[1].padStart(2, "0")}-${x[2].padStart(2, "0")}`;
  x = s.match(/^(\d{4})-(\d{2})-(\d{2})/); return x ? `${x[1]}-${x[2]}-${x[3]}` : null;
};
const status = (s: string, what: string) => {
  const v = (s || "").toLowerCase(), w = (what || "").toLowerCase();
  if (/condemn/.test(w) && !/lift/.test(w)) return "condemned";
  if (/court|summons|citation/.test(v)) return "citation";
  if (/closed|complete|pass|resolved|void|withdrawn/.test(v)) return "pass";
  if (/active|open|pending|progress|fail|new/.test(v)) return "fail";
  return v || "fail";
};

export type TableRow = { source_row: number; address_norm: string; date: string | null; status: string | null; violation_type: string; owner_flag: string | null; owner_name: string | null };

export function readTable(buf: Buffer): { kind: string; rows: TableRow[] } {
  const wb = XLSX.read(buf, { type: "buffer", cellDates: true, raw: false });
  const grid: any[][] = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: "", raw: false });
  const hi = grid.findIndex((r) => r.some((c: any) => /address/i.test(String(c))));
  if (hi < 0) throw new Error("No address column found in this file");
  const head = grid[hi].map((h: any) => String(h).trim());
  const A = pick(head, /^address$/i, /project address/i, /parcel address/i, /property address/i, /site address/i, /address/i);
  const D = pick(head, /date started/i, /violation date/i, /date opened|open date/i, /case date|inspection date/i, /date/i);
  const S = pick(head, /^status/i);
  const permits = head.includes("Template name") && head.includes("Permit Number");
  const T = permits ? head.indexOf("Template name") : pick(head, /case title/i, /violation/i, /type/i);
  const DESC = permits ? head.indexOf("Permit Description") : -1;
  const OWN = pick(head, /^owners?$/i);
  const kind = permits ? "permits" : head.includes("Case Number") && head.includes("Case Title") ? "cases" : "table";
  const rows: TableRow[] = [];
  grid.slice(hi + 1).forEach((r, i) => {
    const addr = String(r[A] ?? "").split(",")[0].trim(); if (!addr) return;
    let what = T >= 0 ? String(r[T] ?? "").trim() : "";
    if (permits) {
      if (!SIGNAL_PERMITS.includes(what)) return;
      const desc = String(r[DESC] ?? "");
      if (what.startsWith("Demolition") && /contract/i.test(desc) && /city/i.test(desc)) return;   // the city's own buyout demolitions
      if (/condemn/i.test(desc)) what += " (condemnation lift)";
    }
    const owner = OWN >= 0 ? String(r[OWN] ?? "") : "";
    rows.push({ source_row: hi + i + 2, address_norm: normAddr(addr), date: D >= 0 ? day(r[D]) : null,
      status: permits ? "fail" : status(S >= 0 ? String(r[S]) : "", what), violation_type: what,
      owner_name: owner.trim() || null, owner_flag: /\b(LLC|INC|CORP|TRUST|HOLDINGS?|PROPERTIES|INVEST)/i.test(owner) ? "company" : /deceased/i.test(owner) ? "deceased" : null });
  });
  return { kind, rows };
}

export async function loadTable(muni_id: string, filename: string, buf: Buffer) {
  const sha = createHash("sha256").update(buf).digest("hex");
  if ((await select("muni_files", { sha256: `eq.${sha}`, select: "file_id" })).length) return { ok: true, loaded: [], note: `${filename}: already loaded` };
  const [m] = await select("municipalities", { muni_id: `eq.${muni_id}`, select: "muni_id,source_id,cadence_days" });
  if (!m?.source_id) throw new Error("This city has no source ID yet");
  const { kind, rows } = readTable(buf);
  if (!rows.length) return { ok: true, loaded: [], note: `${filename}: no usable rows` };
  // one list per month the rows fall in
  const byMonth = new Map<string, TableRow[]>();
  for (const r of rows) { const ym = (r.date || new Date().toISOString()).slice(0, 7); byMonth.set(ym, [...(byMonth.get(ym) || []), r]); }
  const waiting = await select("muni_pulls", { muni_id: `eq.${muni_id}`, status: "eq.requested", order: "requested_at.asc" });
  const now = new Date().toISOString(), loaded: any[] = [];
  for (const [ym, rs] of Array.from(byMonth.entries()).sort()) {
    const w = waiting.find((p: any) => p.period_from && p.period_from.slice(0, 7) <= ym && (!p.period_to || p.period_to.slice(0, 7) >= ym));
    const listId = `${m.source_id}-${ym}`, fileId = `${muni_id}-${ym}-${kind}`;
    const sc: Record<string, number> = {}; rs.forEach((r) => { sc[r.status || "?"] = (sc[r.status || "?"] || 0) + 1; });
    await upsert("muni_files", [{ file_id: fileId, muni_id, filename, sha256: byMonth.size > 1 ? `${sha}-${ym}` : sha, gmail_message_id: "upload:" + filename,
      period_month: `${ym}-01`, received_at: now, parser_version: `table-${kind}-1`, row_count: rs.length, address_count: new Set(rs.map((r) => r.address_norm)).size,
      status_counts: sc, loaded_at: now, list_id: listId }], { onConflict: "file_id" });
    await upsert("muni_records", rs.map((r) => ({ file_id: fileId, muni_id, source_row: r.source_row, address_norm: r.address_norm, event_date: r.date, status: r.status,
      violation_type: r.violation_type, ward: null, parcel_id: null, owner_flag: r.owner_flag, owner_name: r.owner_name })), { onConflict: "file_id,source_row" });
    const records = (await select("muni_files", { list_id: `eq.${listId}`, select: "row_count" })).reduce((s: number, f: any) => s + (f.row_count || 0), 0);
    const end = new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0)).toISOString().slice(0, 10);
    const [prev] = await select("muni_pulls", { list_id: `eq.${listId}` });
    await upsert("muni_pulls", [{ list_id: listId, muni_id, period_from: prev?.period_from || `${ym}-01`, period_to: prev?.period_to || end, channel: prev?.channel || w?.channel || "email",
      requested_at: prev?.requested_at || w?.requested_at || now, received_at: now, status: "received", records, file_id: prev?.file_id || fileId,
      note: [prev?.note || w?.note, `upload: ${filename}`].filter(Boolean).join(" · ") }], { onConflict: "list_id" });
    if (w && w.list_id !== listId && w.period_to && w.period_to.slice(0, 7) <= ym) await update("muni_pulls", { list_id: `eq.${w.list_id}` }, { status: "received", received_at: now, note: `${w.note || ""} · answered by ${listId}` });
    loaded.push({ month: ym, rows: rs.length, list_id: listId });
  }
  await update("municipalities", { muni_id: `eq.${muni_id}` }, { last_received_at: now, next_pull_at: new Date(Date.now() + (m.cadence_days || 30) * 864e5).toISOString().slice(0, 10) });
  return { ok: true, kind, loaded };
}
