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

export function pdfRuns(buf: Buffer): Run[] {
  const runs: Run[] = []; let k = 0;
  // a page's content can be split across streams in the middle of an operator, so the text streams are read as one
  const all = streams(buf).filter((c) => /\b(BT|ET|TJ|Tj|Tm|Td)\b/.test(c) && !/\/Type\s*\/(Font|ObjStm|XRef|Metadata)/.test(c)).join("\n");
  for (const c of [all]) {
    const tok = c.match(/\[(?:\\.|[^\]\\])*\]|\((?:\\.|[^)\\])*\)|<[0-9A-Fa-f]*>|\/[^\s\/\[\]()<>]+|-?\d*\.?\d+|[A-Za-z'"*]+/g) || [];
    let st: string[] = [], a = 1, d = 1, lx = 0, ly = 0, x = 0, y = 0;
    for (const t of tok) {
      if (t === "Tm") { const v = st.slice(-6).map(Number); a = v[0]; d = v[3]; lx = x = v[4]; ly = y = v[5]; st = []; }
      else if (t === "Td" || t === "TD") { const v = st.slice(-2).map(Number); lx += v[0] * a; ly += v[1] * d; x = lx; y = ly; st = []; }
      else if (t === "TJ") { const arr = st[st.length - 1] || ""; runs.push({ x, y, s: (arr.match(/\((?:\\.|[^)\\])*\)/g) || []).map(unesc).join(""), k: k++ }); st = []; }
      else if (t === "Tj") { runs.push({ x, y, s: unesc(st[st.length - 1] || ""), k: k++ }); st = []; }
      else if (/^(BT|ET|BDC|EMC|Tf|Tc|Tw|TL|Tz|Ts|Tr|T\*|cm|q|Q|re|f|W|n|g|G|rg|RG|w|m|l|S|gs|Do|cs|CS|sc|SC|scn|SCN|BMC|MP|DP)$/.test(t)) st = [];
      else st.push(t);
    }
  }
  return runs;
}
