// Missouri Lawyers Media public-notice index (publisher-hosted, Asentech). John confirmed permission for scheduled scanning.
// Public listing + public Ad Text only: no login, no subscriber fields, no CAPTCHA handling.
// Paging is ASP.NET postback: we resubmit the page's own form fields for the next page number, like a browser does.
import { createHash } from "crypto";

export const SOURCE = "molw";
const BASE = "https://publicnotices.molw.asentechllc.net";
export const RESULTS_URL = `${BASE}/search/results.aspx?PublicationStates=MO&nocache=True&stid=2147483647`;
export const detailUrl = (id: string) => `${BASE}/search/detail.aspx?detail=${id}`;
const UA = "TJCapital-DataManager/1.0 (scheduled public-notice intake; contact tj.capital.re@gmail.com)";

export type ListingRow = { ad_id: string; county: string; section: string; category: string; summary: string; posted: string | null };

const decode = (s: string) => s.replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
export const strip = (h: string) => decode(h.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, " ")).replace(/[ \t]+/g, " ").replace(/\s*\n\s*/g, "\n").trim();
export const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const mdY = (s: string) => { const m = s.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/); return m ? `${m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}` : null; };

class Session {
  cookies = new Map<string, string>();
  async req(url: string, init: RequestInit = {}) {
    for (let a = 0; a < 4; a++) {
      const r = await fetch(url, { ...init, redirect: "follow", cache: "no-store",
        headers: { "User-Agent": UA, Cookie: Array.from(this.cookies, ([k, v]) => `${k}=${v}`).join("; "), ...(init.headers || {}) } });
      const sc = (r.headers as any).getSetCookie?.() ?? [];
      for (const c of sc) { const [kv] = c.split(";"); const i = kv.indexOf("="); if (i > 0) this.cookies.set(kv.slice(0, i).trim(), kv.slice(i + 1)); }
      if (r.status === 429 || r.status >= 500) { await new Promise((s) => setTimeout(s, 1500 * (a + 1))); continue; }
      if (!r.ok) throw new Error(`publisher ${r.status} on ${url.replace(BASE, "")}`);
      return r.text();
    }
    throw new Error(`publisher kept failing on ${url.replace(BASE, "")}`);
  }
}

function parseRows(html: string): ListingRow[] {
  const grid = html.match(/id="MainContent_InnerMainContent_srGrid1"[\s\S]*?<\/table>/)?.[0];
  if (!grid) return [];
  const rows: ListingRow[] = [];
  for (const tr of grid.match(/<tr>[\s\S]*?<\/tr>/g) || []) {
    const td = (tr.match(/<td[^>]*>[\s\S]*?<\/td>/g) || []).map(strip);
    if (td.length < 9 || !/^\d{5,}$/.test(td[1])) continue;
    rows.push({ ad_id: td[1], county: td[4], section: td[5], category: td[6], summary: td[7].slice(0, 300), posted: mdY(td[8]) });
  }
  return rows;
}
const totalOf = (html: string) => Number(strip(html.match(/Total records:\s*[\s\S]{0,80}?(\d[\d,]*)/)?.[0] ?? "").replace(/\D/g, "")) || null;

function formFields(html: string) {
  const form = html.match(/<form[\s\S]*?<\/form>/)?.[0] || html;
  const f: Record<string, string> = {};
  for (const m of form.matchAll(/<input[^>]*type="hidden"[^>]*>/g)) {
    const name = m[0].match(/name="([^"]+)"/)?.[1]; const value = m[0].match(/value="([^"]*)"/)?.[1] ?? "";
    if (name) f[name] = decode(value);
  }
  const action = decode(form.match(/<form[^>]*action="([^"]+)"/)?.[1] || "");
  return { f, action };
}
function nextTarget(html: string, page: number) {
  for (const m of html.matchAll(/<a[^>]*href="javascript:__doPostBack\(&#39;([^&]+)&#39;,&#39;([^&]*)&#39;\)"[^>]*>\s*(\d+|\.\.\.)\s*<\/a>/g))
    if (m[3] === String(page)) return { target: m[1], arg: m[2] };
  for (const m of html.matchAll(/<a[^>]*href="javascript:__doPostBack\('([^']+)','([^']*)'\)"[^>]*>\s*(\d+)\s*<\/a>/g))
    if (m[3] === String(page)) return { target: m[1], arg: m[2] };
  return null;
}

// Walks the newest-first listing until every row on a page is older than `from` (whole boundary day included).
export async function discover(from: string, maxPages = 80) {
  const s = new Session();
  let html = await s.req(RESULTS_URL);
  const total = totalOf(html);
  const all: ListingRow[] = [];
  let page = 1, complete = false, reason = "", olderPages = 0;
  for (;;) {
    const rows = parseRows(html);
    if (!rows.length) { reason = page === 1 ? "first page had no rows (layout changed?)" : `page ${page} had no rows`; break; }
    all.push(...rows);
    // stop only after a whole page is older than the window, plus one extra page (order is not trusted blindly)
    const newest = rows.map((r) => r.posted || "0000").sort().pop()!;
    if (newest < from) { olderPages++; if (olderPages >= 2) { complete = true; reason = `two full pages older than ${from} (page ${page})`; break; } }
    else olderPages = 0;
    if (page >= maxPages) { reason = `page cap ${maxPages}`; break; }
    const nt = nextTarget(html, page + 1);
    if (!nt) { complete = all.length >= (total ?? Infinity) || true; reason = `no page ${page + 1} link (end of list)`; break; }
    const { f, action } = formFields(html);
    f["__EVENTTARGET"] = nt.target; f["__EVENTARGUMENT"] = nt.arg;
    const url = action ? new URL(action, `${BASE}/search/`).toString() : RESULTS_URL;
    html = await s.req(url, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(f).toString() });
    page++;
    await new Promise((r) => setTimeout(r, 400)); // polite pacing
  }
  return { rows: all, pages: page, total, complete, reason };
}

export async function fetchDetail(ad_id: string) {
  const s = new Session();
  const html = await s.req(detailUrl(ad_id));
  const page = strip(html);
  const at = html.indexOf('class="span12 adtext"');
  const end = [html.indexOf("div-gpt-ad-bottombanner", at), html.indexOf('id="footer', at), html.length].filter((i) => i > at)[0];
  let ad = at >= 0 ? strip(html.slice(at, end).replace(/^[^>]*>/, "")) : "";
  // keep only the ad body: after the "Ad Text" header + date line, before any footer text
  ad = ad.replace(/^[\s\S]*?Ad Text\s*/i, "").replace(/(©|Use of this website)[\s\S]*$/i, "").trim();
  return {
    ad_id, url: detailUrl(ad_id),
    category: page.match(/Category:\s*([^\n]+)/)?.[1]?.trim() ?? null,
    posted: mdY(page.match(/Posted:\s*([\d/]+)/)?.[1] ?? ""),
    insertion_order: page.match(/Insertion Order:\s*(\d+)/)?.[1] ?? null,
    ad_text: ad,
  };
}

const AREA = /^(st\.?|saint)\s+(louis|charles)(\s+city)?$/i;
export const inArea = (county: string) => AREA.test(county.trim());
export const isTrusteeSale = (r: ListingRow) => /real estate/i.test(r.section) && /trustee/i.test(r.category);
