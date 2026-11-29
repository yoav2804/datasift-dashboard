// Official parcel adapters for the three jurisdictions. Candidates come from the legal description (subdivision, lot,
// block, unit/building, city block); an owner name may only corroborate a parcel that is already unique, never pick one.
import type { Parsed } from "./parse";

type P = Parsed["parsed"];
export type Candidate = {
  jurisdiction: string; parcel_ns: string; parcel_id: string; alt_ids: Record<string, string>;
  situs: string | null; situs_zip: string | null; owner_names: string[]; owner_mailing: string | null;
  legal: string | null; subdivision: string | null; prop_type: string | null;
  market_value: number | null; assessed_value: number | null; value_year: string | null;
  source_url: string; source_vintage: string | null; raw: any;
};
export type Resolution = { decision: "accepted" | "review" | "not_found"; reason: string; accepted?: Candidate; candidates: Candidate[]; steps: { filter: string; count: number }[] };

const LAYERS = {
  "29510": "https://maps8.stlouis-mo.gov/arcgis/rest/services/ASSESSOR/PARCEL_PTS/MapServer/0",
  "29183": "https://gis-dev.sccmo.org/scc_gis/rest/services/open_data/Tax_Information_o/FeatureServer/0",  // county open-data portal (gis-sccmo.opendata.arcgis.com)
  "29189": "https://services2.arcgis.com/w657bnjzrjguNyOy/ArcGIS/rest/services/STLCOparcels/FeatureServer/0",
} as const;

// St. Charles publishes the same service on two hosts; maps.sccmo.org sits behind a bot challenge for servers.
// We try the other official host and never try to get past a challenge.
const ALT: Record<string, string> = {};
async function query(layer: string, where: string, outFields = "*"): Promise<{ url: string; rows: any[] }> {
  try { return await query1(layer, where, outFields); }
  catch (e: any) {
    const alt = Object.entries(ALT).find(([a]) => layer.startsWith(a));
    if (alt && /web page|unavailable|fetch failed/.test(e.message)) return query1(layer.replace(alt[0], alt[1]), where, outFields);
    throw e;
  }
}
async function query1(layer: string, where: string, outFields = "*") {
  const params = new URLSearchParams({ where, outFields, returnGeometry: "false", f: "json" });
  const url = `${layer}/query?${params}`;
  for (let a = 0; a < 3; a++) {
    const r = await fetch(url, { cache: "no-store", headers: { Accept: "application/json", "User-Agent": "TJCapital-DataManager/1.0 (parcel lookup; tj.capital.re@gmail.com)" } });
    if (r.status === 429 || r.status >= 500) { await new Promise((s) => setTimeout(s, 1000 * (a + 1))); continue; }
    const text = await r.text();
    if (!text.trim().startsWith("{")) throw new Error(`parcel layer answered ${r.status} with a web page, not data (${(text.match(/<title>([^<]*)/i)?.[1] || "no title").trim().slice(0, 80)})`);
    const j = JSON.parse(text);
    if (j.error) throw new Error(`parcel layer error: ${j.error.message} (${where})`);
    if (j.exceededTransferLimit) throw new Error(`parcel query hit the transfer limit; narrow it (${where})`);
    return { url, rows: (j.features || []).map((f: any) => f.attributes) as any[] };
  }
  throw new Error(`parcel layer unavailable (${layer})`);
}

const up = (s: any) => String(s ?? "").toUpperCase().replace(/\s+/g, " ").trim();
const sq = (s: string) => s.replace(/'/g, "''");
const STOP = new Set(["THE", "OF", "AND", "ADDITION", "SUBDIVISION", "PLAT", "NO", "PHASE", "SECTION", "AT", "A", "CONDOMINIUM", "CONDOMINIUMS", "TOWNHOMES", "ESTATES", "FIRST", "SECOND", "THIRD"]);
// the most distinctive word of a subdivision name, for a LIKE query (the full match is checked afterwards)
const keyWord = (sub: string) => up(sub).replace(/[^A-Z0-9 ]/g, " ").split(" ").filter((w) => w.length > 3 && !STOP.has(w)).sort((a, b) => b.length - a.length)[0] || null;
const NUM: Record<string, string> = { ONE: "1", TWO: "2", THREE: "3", FOUR: "4", FIVE: "5", SIX: "6", SEVEN: "7", EIGHT: "8", NINE: "9", TEN: "10", I: "1", II: "2", III: "3", IV: "4", V: "5", VI: "6", VII: "7", VIII: "8", IX: "9", X: "10" };
const words = (s: string) => up(s).replace(/#\s*/g, " ").replace(/[^A-Z0-9 ]/g, " ").split(" ").filter((w) => w && !STOP.has(w)).map((w) => NUM[w] ?? w.replace(/^0+(\d)/, "$1"));
const subAgrees = (a: string | null, b: string | null) => { if (!a || !b) return false; const A = words(a), B = new Set(words(b)); return A.filter((w) => w.length > 2).every((w) => B.has(w) || Array.from(B).some((x) => x.startsWith(w.slice(0, 4)))); };

export function splitOwners(s: string | null | undefined): string[] {
  return up(s).split(/\s*[*&;]\s*|\s+AND\s+/).map((x) => x.trim()).filter(Boolean);
}
// surnames from "First M Last" (ad) vs "LAST FIRST M" (assessor): agreement on the surname + first initial
export function ownerAgreement(borrowers: string[], owners: string[]) {
  const lasts = borrowers.map((b) => up(b).replace(/[^A-Z ]/g, "").split(" ").filter((p) => !/^(JR|SR|II|III|IV)$/.test(p)).pop() || "");
  const O = owners.map(up).map((o) => o.replace(/\b(H\/W|T\/E|J\/T|ETAL|ET AL|ET UX|TRUSTEES?|TR)\b/g, " ").replace(/\s+/g, " ").trim());
  const surname0 = (O[0] || "").replace(/,/g, " ").split(" ")[0];
  for (let i = 1; i < O.length; i++) if (!lasts.some((l) => l && new RegExp(`\\b${l}\\b`).test(O[i]))) O[i] = `${surname0} ${O[i]}`;
  const per = borrowers.map((b) => {
    const parts = up(b).replace(/[^A-Z ]/g, "").split(" ").filter((p) => !/^(JR|SR|II|III|IV)$/.test(p));
    const last = parts[parts.length - 1], first = parts[0];
    const hit = O.find((o) => new RegExp(`\\b${last}\\b`).test(o) && new RegExp(`\\b${first[0]}`).test(o.replace(new RegExp(`\\b${last}\\b`), "")));
    return { borrower: b, owner: hit ?? null };
  });
  return { all: per.length > 0 && per.every((p) => p.owner), any: per.some((p) => p.owner), per };
}

async function stLouisCity(p: P): Promise<Resolution> {
  const steps: Resolution["steps"] = [];
  if (!p.city_block) return { decision: "review", reason: "no city block in the legal description", candidates: [], steps };
  const [blockNum, suffix] = p.city_block.split(" ");
  const st = p.street ? up(p.street).replace(/\s+(AVENUE|AVE|STREET|ST|DRIVE|DR|BOULEVARD|BLVD|PLACE|PL|COURT|CT|LANE|LN|ROAD|RD|TERRACE|TER)$/, "") : null;
  const fields = "SITEADDR,ZIP,ColCityBlock,ColParcelId,ParcelId,LegalDesc1,LegalDesc2,LegalDesc3,LegalDesc4,LegalDesc5,FRONTAGE,OWNERNAME,OWNERNAME2,StName";
  const b = Number(blockNum);
  const tries = [st ? `UPPER(StName) LIKE '${sq(st.slice(0, 6))}%'` : null, `ColCityBlock >= '${b}00' AND ColCityBlock < '${b + 1}00'`, `ColCityBlock >= ${b}00 AND ColCityBlock < ${b + 1}00`, `ColCityBlock LIKE '${sq(blockNum)}%'`].filter(Boolean) as string[];
  let url = "", rows: any[] = [], where = "", lastErr = "";
  for (const w of tries) { try { const q = await query(LAYERS["29510"], w, fields); url = q.url; rows = q.rows; where = w; if (rows.length) break; } catch (e: any) { lastErr = e.message; } }
  if (!url) throw new Error(lastErr || "city parcel layer gave no answer");
  steps.push({ filter: where, count: rows.length });
  const legalOf = (r: any) => up([r.LegalDesc1, r.LegalDesc2, r.LegalDesc3, r.LegalDesc4, r.LegalDesc5].filter(Boolean).join(" "));
  let c = rows.filter((r) => String(r.ColCityBlock ?? "").replace(/\D.*$/, "").slice(0, -2).replace(/^0+/, "") === blockNum.replace(/^0+/, "") || String(r.ColCityBlock ?? "").replace(/^0+/, "") === blockNum.replace(/^0+/, "") || String(r.ColParcelId ?? "").startsWith(blockNum));
  steps.push({ filter: `city block ${blockNum}`, count: c.length });
  if (suffix) { const s2 = c.filter((r) => up(r.ColCityBlock).includes(suffix) || legalOf(r).includes(`${blockNum}${suffix}`) || legalOf(r).includes(`${blockNum} ${suffix}`) || legalOf(r).includes(`${blockNum}-${suffix}`)); if (s2.length) c = s2; steps.push({ filter: `block suffix ${suffix}`, count: c.length }); }
  if (p.lots.length) { const lot = p.lots[0]; const c2 = c.filter((r) => new RegExp(`\\bLOTS?\\s+(?:[\\w,& ]*\\b)?${lot}\\b`).test(legalOf(r))); if (c2.length) c = c2; steps.push({ filter: `lot ${lot}`, count: c.length }); }
  if (p.frontage_ft && c.length > 1) { const c3 = c.filter((r) => Math.abs(Number(String(r.FRONTAGE).replace(/[^\d.]/g, "")) - p.frontage_ft!) < 0.6 || new RegExp(`\\b${p.frontage_ft}\\s*(FT|FEET)\\b`).test(legalOf(r))); if (c3.length) c = c3; steps.push({ filter: `frontage ${p.frontage_ft} ft`, count: c.length }); }
  const cands = c.map((r): Candidate => ({ jurisdiction: "29510", parcel_ns: "stl_city_collector", parcel_id: String(r.ColParcelId), alt_ids: { assessor_parcel: String(r.ParcelId ?? ""), city_block: String(r.ColCityBlock ?? "") },
    situs: r.SITEADDR ?? null, situs_zip: r.ZIP ? String(r.ZIP) : null, owner_names: [r.OWNERNAME, r.OWNERNAME2].filter(Boolean).flatMap(splitOwners), owner_mailing: null,
    legal: legalOf(r), subdivision: null, prop_type: null, market_value: null, assessed_value: null, value_year: null, source_url: url, source_vintage: "live layer", raw: r }));
  if (cands.length === 1) {
    const r = cands[0]; const frontOk = !p.frontage_ft || Math.abs(Number(String(r.raw.FRONTAGE).replace(/[^\d.]/g, "")) - p.frontage_ft) < 0.6
      || new RegExp(`\\b${p.frontage_ft}\\s*(FT|FEET)\\b`).test(r.legal || "");
    const lotOk = !p.lots.length || new RegExp(`\\b${p.lots[0]}\\b`).test(r.legal || "");
    if (frontOk && lotOk) return { decision: "accepted", reason: "unique city block + lot, frontage agrees", accepted: r, candidates: cands, steps };
    return { decision: "review", reason: `single candidate but ${!lotOk ? "lot" : "frontage"} does not agree`, candidates: cands, steps };
  }
  return { decision: cands.length ? "review" : "not_found", reason: cands.length ? `${cands.length} candidates on block ${blockNum}` : "no parcel on that block/street", candidates: cands, steps };
}

async function stCharles(p: P): Promise<Resolution> {
  const steps: Resolution["steps"] = [];
  const kw = p.subdivision ? keyWord(p.subdivision) : null;
  if (!kw || !p.lots.length) return { decision: "review", reason: "subdivision or lot missing in the legal description", candidates: [], steps };
  const lot = p.lots[0].split(/[ ,&]/)[0];
  const where = `UPPER(Subdivision) LIKE '%${sq(kw)}%' AND UPPER(LotNumber) = '${sq(lot)}'`;
  const { url, rows } = await query(LAYERS["29183"], where);
  steps.push({ filter: where, count: rows.length });
  const c = rows.filter((r) => subAgrees(p.subdivision, r.Subdivision));
  steps.push({ filter: `subdivision agrees with "${p.subdivision}"`, count: c.length });
  const cands = c.map((r): Candidate => ({ jurisdiction: "29183", parcel_ns: "stc_parcel_id", parcel_id: String(r.Parcel_ID), alt_ids: { account: String(r.Account ?? ""), city: String(r.Municipality ?? "") },
    situs: [r.SiteAddress, r.SitusZip].filter(Boolean).join(", ").replace(/\s+,/g, ",") || null, situs_zip: r.SitusZip ? String(r.SitusZip) : null, owner_names: splitOwners(r.Owner), owner_mailing: r.MailingAddress ?? null,
    legal: r.Legal ?? null, subdivision: r.Subdivision ?? null, prop_type: r.PropType ?? null, market_value: r.TotalMarketValue ?? null, assessed_value: r.ResidentialAssessedValue ?? null,
    value_year: null, source_url: url, source_vintage: r.Date ? `county open data, updated ${new Date(r.Date).toISOString().slice(0, 10)}` : "county open data",
    raw: { ...r, last_sale: r.SaleDate1 ? { date: new Date(r.SaleDate1).toISOString().slice(0, 10), book_page: r.BookPage1, from: r.PrevOwner1 } : null } }));
  if (p.partial_lot) return { decision: "review", reason: "partial lot / exception in the legal: needs a person to compare the strips", candidates: cands, steps };
  if (cands.length === 1) return { decision: "accepted", reason: "unique subdivision + lot", accepted: cands[0], candidates: cands, steps };
  return { decision: cands.length ? "review" : "not_found", reason: cands.length ? `${cands.length} candidates (plat ${p.plat_book ?? "?"}/${p.plat_page ?? "?"} must decide)` : "no parcel for that subdivision + lot", candidates: cands, steps };
}

async function stLouisCounty(p: P): Promise<Resolution> {
  const steps: Resolution["steps"] = [];
  const kw = p.subdivision ? keyWord(p.subdivision) : null;
  if (!kw) return { decision: "review", reason: "no subdivision in the legal description", candidates: [], steps };
  let where = `UPPER(SUBDIVISIO) LIKE '%${sq(kw)}%'`;
  if (p.unit && p.building) where += ` AND UPPER(LEGAL) LIKE '%BLDG ${sq(p.building)} %' AND (UPPER(LEGAL) LIKE '%APT ${sq(p.unit)} %' OR UPPER(LEGAL) LIKE '%UNIT ${sq(p.unit)} %')`;
  else if (p.lots.length) where += ` AND (LOTNUM = '${sq(p.lots[0])}' OR UPPER(LEGAL) LIKE '%LOT ${sq(p.lots[0])} %' OR UPPER(LEGAL) LIKE '%LOT ${sq(p.lots[0])}')`;
  else return { decision: "review", reason: "no lot or condo unit in the legal description", candidates: [], steps };
  const { url, rows } = await query(LAYERS["29189"], where);
  steps.push({ filter: where, count: rows.length });
  let c = rows.filter((r) => subAgrees(p.subdivision, r.SUBDIVISIO));
  steps.push({ filter: `subdivision agrees with "${p.subdivision}"`, count: c.length });
  if (p.block && c.length > 1) { const c2 = c.filter((r) => up(r.BLOCKNUM) === up(p.block) || up(r.LEGAL).includes(`BLOCK ${up(p.block)}`)); if (c2.length) c = c2; steps.push({ filter: `block ${p.block}`, count: c.length }); }
  const cands = c.map((r): Candidate => ({ jurisdiction: "29189", parcel_ns: "stl_county_locator", parcel_id: String(r.LOCATOR), alt_ids: { parent_locator: String(r.PARENT_LOC ?? ""), city: String(r.MUNICIPALI ?? "") },
    situs: [r.PROP_ADD, r.PROP_ZIP].filter(Boolean).join(", ") || null, situs_zip: r.PROP_ZIP ? String(r.PROP_ZIP) : null, owner_names: splitOwners(r.OWNER_NAME),
    owner_mailing: [r.OWN_ADD, r.OWN_CITY, r.OWN_STATE, r.OWN_ZIP].filter(Boolean).join(", ") || null, legal: up(r.LEGAL) || null, subdivision: r.SUBDIVISIO ?? null,
    prop_type: r.LUCODE ?? r.PROPCLASS ?? null, market_value: r.TOTAPVAL ?? null, assessed_value: r.TOTASSMT ?? null, value_year: r.TAXYR ? String(r.TAXYR) : null,
    source_url: url, source_vintage: r.TAXYR ? `county GIS copy, tax year ${r.TAXYR}` : "county GIS copy", raw: r }));
  if (p.partial_lot) return { decision: "review", reason: "partial lot / exception in the legal: needs a person to compare the strips", candidates: cands, steps };
  if (cands.length === 1) return { decision: "accepted", reason: p.unit ? "unique condo building + unit in the subdivision" : "unique subdivision + lot", accepted: cands[0], candidates: cands, steps };
  return { decision: cands.length ? "review" : "not_found", reason: cands.length ? `${cands.length} candidates` : "no parcel for that legal", candidates: cands, steps };
}

export async function resolveParcel(p: P): Promise<Resolution> {
  if (p.jurisdiction === "29510") return stLouisCity(p);
  if (p.jurisdiction === "29183") return stCharles(p);
  if (p.jurisdiction === "29189") return stLouisCounty(p);
  return { decision: "review", reason: `jurisdiction ${p.jurisdiction ?? "unknown"}`, candidates: [], steps: [] };
}
