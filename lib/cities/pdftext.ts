import { inflateSync } from "zlib";

// Minimal PDF text reader for city reports exported from Word/Excel: inflates every content stream and returns
// each text run with its page position. Enough for table-shaped reports; no fonts with custom encodings.
export type Run = { x: number; y: number; s: string; k: number };

function streams(buf: Buffer): string[] {
  const s = buf.toString("latin1"), out: string[] = [];
  const re = /stream\r?\n/g; let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    const st = m.index + m[0].length, en = s.indexOf("endstream", st);
    if (en < 0) break;
    let raw = buf.subarray(st, en);
    for (let cut = 0; cut <= 3; cut++) {
      try { out.push(inflateSync(raw.subarray(0, raw.length - cut)).toString("latin1")); break; } catch { /* try a shorter slice */ }
    }
    re.lastIndex = en + 9;
  }
  return out;
}

const unesc = (t: string) => t.replace(/^\(|\)$/g, "").replace(/\\([()\\])/g, "$1").replace(/\\(\d{3})/g, (_, o) => String.fromCharCode(parseInt(o, 8)));

// Fonts embedded as Identity-H (DevExpress, Crystal): text is glyph ids in <hex>; their ToUnicode maps turn them back into letters.
function cmaps(all: string[]): Record<number, string> {
  const map: Record<number, string> = {};
  for (const c of all.filter((x) => /begincmap/.test(x))) {
    for (const b of c.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) for (const m of b[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)) map[parseInt(m[1], 16)] = String.fromCharCode(parseInt(m[2], 16));
    for (const b of c.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) for (const m of b[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)) {
      const lo = parseInt(m[1], 16), hi = parseInt(m[2], 16), d = parseInt(m[3], 16); for (let g = lo; g <= hi; g++) map[g] = String.fromCharCode(d + g - lo);
    }
  }
  return map;
}

export function pdfRuns(buf: Buffer, opts: { shiftOnly?: boolean } = {}): Run[] {
  const runs: Run[] = []; let k = 0;
  const every = streams(buf), cm = opts.shiftOnly ? {} as Record<number, string> : cmaps(every);
  const hex = (h: string) => { h = h.replace(/[<>\s]/g, ""); let o = ""; for (let i = 0; i + 4 <= h.length; i += 4) { const g = parseInt(h.slice(i, i + 4), 16); o += cm[g] ?? String.fromCharCode(g + 29); } return o; };
  const piece = (q: string) => (q.startsWith("<") ? hex(q) : unesc(q));
  // a page's content can be split across streams in the middle of an operator, so the text streams are read as one
  const all = every.filter((c) => /\b(BT|ET|TJ|Tj|Tm|Td)\b/.test(c) && !/\/Type\s*\/(Font|ObjStm|XRef|Metadata)/.test(c) && !/begincmap/.test(c)).join("\n");
  for (const c of [all]) {
    const tok = c.match(/\[(?:\\.|[^\]\\])*\]|\((?:\\.|[^)\\])*\)|<[0-9A-Fa-f]*>|\/[^\s\/\[\]()<>]+|-?\d*\.?\d+|[A-Za-z'"*]+/g) || [];
    let st: string[] = [], a = 1, d = 1, lx = 0, ly = 0, x = 0, y = 0;
    for (const t of tok) {
      if (t === "BT") { a = d = 1; lx = ly = x = y = 0; st = []; }
      else if (t === "Tm") { const v = st.slice(-6).map(Number); a = v[0]; d = v[3]; lx = x = v[4]; ly = y = v[5]; st = []; }
      else if (t === "Td" || t === "TD") { const v = st.slice(-2).map(Number); lx += v[0] * a; ly += v[1] * d; x = lx; y = ly; st = []; }
      else if (t === "TJ") { const arr = st[st.length - 1] || ""; runs.push({ x, y, s: (arr.match(/<[0-9A-Fa-f]*>|\((?:\\.|[^)\\])*\)/g) || []).map(piece).join(""), k: k++ }); st = []; }
      else if (t === "Tj") { runs.push({ x, y, s: piece(st[st.length - 1] || ""), k: k++ }); st = []; }
      else if (/^(ET|BDC|EMC|Tf|Tc|Tw|TL|Tz|Ts|Tr|T\*|cm|q|Q|re|f|W|n|g|G|rg|RG|w|m|l|c|h|s|S|gs|Do|cs|CS|sc|SC|scn|SCN|BMC|MP|DP)$/.test(t)) st = [];
      else st.push(t);
    }
  }
  return runs;
}
