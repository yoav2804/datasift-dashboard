// Trustee-sale ad text -> structured fields. Verbatim text is stored separately; this only extracts.
// Unknowns stay null and are listed in `issues`; nothing is guessed.
export const PARSER_VERSION = "fc-parse-1";

const MONTHS = "January|February|March|April|May|June|July|August|September|October|November|December";
const DATE = `(?:${MONTHS})\\.?\\s+\\d{1,2},?\\s+\\d{4}`;

export function toISO(s?: string | null): string | null {
  if (!s) return null;
  const d = new Date(s.replace(/\./g, "").replace(/,/g, "") + " 12:00 UTC");
  return isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}
const clean = (s?: string | null) => (s ? s.replace(/\s+/g, " ").trim() : null);
const grab = (t: string, re: RegExp, i = 1) => clean(t.match(re)?.[i] ?? null);

// Where the land is: the recording office / "situated in" text, never the publisher, trustee or courthouse.
export function jurisdictionOf(text?: string | null): string | null {
  if (!text) return null;
  const s = text.toUpperCase().replace(/SAINT/g, "ST.").replace(/ST\s/g, "ST. ").replace(/\s+/g, " ");
  if (/ST\. ?LOUIS CITY|CITY OF ST\. ?LOUIS/.test(s)) return "29510";
  if (/ST\. ?LOUIS COUNTY|COUNTY OF ST\. ?LOUIS/.test(s)) return "29189";
  if (/ST\. ?CHARLES COUNTY|COUNTY OF ST\. ?CHARLES/.test(s)) return "29183";
  if (/COUNTY|CITY/.test(s)) return "other";
  return null;
}

export type Parsed = ReturnType<typeof parseAd>;
export function parseAd(raw: string) {
  const t = raw.replace(/\s+/g, " ").replace(/[’‘]/g, "'").replace(/[“”]/g, '"');
  const issues: string[] = [];
  const recorder = grab(t, /Recorder of Deeds (?:of|for) ([A-Za-z.\s]+?),\s*Missouri/i);
  const situated = grab(t, /situated in (?:the )?([A-Za-z.\s]+?),\s*State of Missouri/i);
  const jRec = jurisdictionOf(recorder), jSit = jurisdictionOf(situated);
  let jurisdiction = jSit || jRec;
  if (jRec && jSit && jRec !== jSit) { issues.push(`recorder (${recorder}) and land (${situated}) disagree`); jurisdiction = "review"; }
  if (!jurisdiction) issues.push("jurisdiction not stated");

  const legal = grab(t, /to wit:?\s*(.+?)\s*(?:to satisfy said debt|subject to|commonly known as)/i);
  const L = (legal || "").toUpperCase();
  const plat = L.match(/PLAT BOOK\s*(\w+)[,\s]*(?:AT\s*)?PAGES?\(?S?\)?\s*(\w+)/);
  const unit = L.match(/UNIT\s+([\w-]+)\s+(?:IN|OF)\s+BUILDING\s+([\w-]+)/);
  const cityBlock = L.match(/(?:IN\s+)?(?:CITY\s+)?BLOCK\s+(\d+(?:\s*-?\s*[A-Z])?)\s+OF THE CITY OF ST\.? LOUIS/);
  const front = L.match(/FRONTING\s+([\d.]+)\s+FEET\s+ON THE\s+(\w+)\s+LINE OF\s+([A-Z0-9 .']+?)(?:,|\s+BY)/);
  const depth = L.match(/DEPTH\s+\w*\s*OF\s+([\d.]+)\s+FEET/);
  const lots = Array.from(L.matchAll(/\bLOTS?\s+((?:\d+[A-Z]?|[A-Z]\b)(?:\s*(?:,|AND|&)\s*(?:\d+[A-Z]?))*)/g)).map((m) => m[1].replace(/\s+/g, " "));
  const block = L.match(/\bBLOCK\s+([\w-]+)(?!\s+OF THE CITY)/);
  const subdivision = clean(L.match(/(?:OF|IN)\s+(?:THE\s+)?"?([A-Z0-9 '&.\-]+?)"?,?\s+(?:A SUBDIVISION|ACCORDING TO|AS PER|AS RECORDED|PLAT BOOK|SUBDIVISION|CONDOMINIUM)/)?.[1]
    ?? L.match(/LOT\s+\w+\s+OF\s+(?:THE\s+)?"?([A-Z0-9 '&.\-]+?)"?\s+AND IN\s+BLOCK/)?.[1] ?? null);
  const unitSub = clean(L.match(/BUILDING\s+[\w-]+\s+OF\s+(?:THE\s+)?"?([A-Z0-9 '&.\-]+?)"?,?\s+(?:ACCORDING|AS PER|CONDOMINIUM)/)?.[1] ?? null);
  const partial = /\b(NORTH|SOUTH|EAST|WEST|N|S|E|W)\.?\s+[\d.]+\s+(FEET|FT)\b|\bPART OF\b|\bEXCEPT\b/.test(L);

  const saleDayDate = t.match(new RegExp(`will on\\s+(?:\\w+day,?\\s+)?(${DATE})`, "i"));
  const saleTime = grab(t, /specific time of\s+([\d:]+\s*[AP]\.?M\.?)/i) || grab(t, /at\s+([\d:]+\s*[ap]\.?m\.?)\s*,?\s*at the/i);
  const fileNo = grab(t, /File No\.?:?\s*([\w.\-\/]+)/i);
  const trustee = grab(t, /([A-Z][A-Z&.' ]{2,}[A-Z.](?:,\s*(?:P\.?\s?C|L\.?L\.?C|LLC|P\.?A|INC|LLP)\.?)?),\s*(?:Successor\s+|Substitute\s+)?Trustee\b/)
    || grab(t, /undersigned\s+(?:Successor\s+|Substitute\s+)?Trustee,?\s+([A-Z][A-Za-z&.,' ]+?),\s/);
  const book = t.match(/Book\s+([\w-]+),?\s*(?:at\s+)?Page\s+([\w-]+)/i);
  const instrument = grab(t, /(?:Document|Instrument|Doc\.?)\s*(?:No\.?|Number|#)\s*:?\s*([\w-]{6,})/i);
  const deedDate = grab(t, new RegExp(`executed by .+? dated\\s+(${DATE})`, "i"));
  const borrowerText = grab(t, /executed by\s+(.+?)\s+dated/i);
  const address = grab(t, /commonly known as:?\s*(.+?)(?:\.\s|,\s*(?:Missouri|MO)\b|$)/i)
    || grab(t, /property address:?\s*(.+?)(?:\.\s|$)/i);
  const kind = /\b(postpone|continued|adjourn)/i.test(t) ? "postponement"
    : /\b(cancel|withdrawn|rescind)/i.test(t) ? "cancellation" : "sale";

  const parsed = {
    kind, jurisdiction, recorder, situated,
    borrowers_text: borrowerText,
    borrowers: borrowerText ? borrowerText
      .replace(/,?\s*(?:as\s+)?(?:joint tenants|tenants)[^,]*/gi, "").replace(/,?\s*not as tenants in common/gi, "")
      .replace(/,?\s*(?:husband and wife|wife and husband|as tenants by the entirety|an? (?:single|married|unmarried|divorced|widowed) (?:man|woman|person)|unmarried|single|married|divorced|widowed|individually|his wife|her husband|a widow(?:er)?)\b/gi, "")
      .replace(/\b(?:man|woman|person|spouse)\b/gi, "")
      .split(/,\s*|\s+and\s+|;\s*/i).map((s) => s.trim()).filter((s) => s.length > 2 && /\s/.test(s)) : [],
    deed_date: toISO(deedDate), deed_book: book?.[1] ?? null, deed_page: book?.[2] ?? null, deed_instrument: instrument,
    modified: /modif/i.test(t), partial_release: /partial release/i.test(t),
    sale_date: toISO(saleDayDate?.[1] ?? null), sale_time: saleTime, sale_place: grab(t, /\(at the specific time of[^)]*\),\s*at the (.+?),\s*(?:sell|will sell)/i)
      || grab(t, /(?:a\.m\.|p\.m\.|AM|PM)\)?,?\s*at the ((?:[^,]*(?:Door|Court ?House|Courthouse|Building))[^]*?),\s*(?:sell|will sell)/i),
    trustee, file_number: fileNo,
    legal, stated_address: address,
    lots, block: cityBlock ? null : block?.[1] ?? null, subdivision: unitSub ?? subdivision,
    city_block: cityBlock ? cityBlock[1].replace(/\s+/g, "").replace(/-/, " ").replace(/^(\d+)([A-Z])$/, "$1 $2") : null,
    unit: unit?.[1] ?? null, building: unit?.[2] ?? null,
    plat_book: plat?.[1] ?? null, plat_page: plat?.[2] ?? null,
    frontage_ft: front ? Number(front[1]) : null, frontage_side: front?.[2] ?? null, street: front ? clean(front[3]) : null,
    depth_ft: depth ? Number(depth[1]) : null,
    partial_lot: partial,
  };
  if (!parsed.sale_date && kind === "sale") issues.push("sale date not found");
  if (!parsed.file_number) issues.push("file number not found");
  if (!parsed.legal) issues.push("legal description not found");
  if (!parsed.deed_book && !parsed.deed_instrument) issues.push("deed reference not found");
  return { parsed, issues, version: PARSER_VERSION };
}
