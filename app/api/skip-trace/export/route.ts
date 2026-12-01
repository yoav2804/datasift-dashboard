import { readyForTextivo } from "@/lib/ready";
import { select } from "@/lib/sb";
import { contactsCsv, ContactInput } from "@/lib/contact-export";
// Texting import file for city lists. One property = one contact = one row (lib/contact-export.ts). Read only.
// ?muni=all -> every city with traced owners in one file; each city keeps its own list ID (CITY_<NAME>-TX-date) in DS Pull ID.
const title = (s: string) => s.toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase());
const MARKET: Record<string, string> = { "29189": "St. Louis County", "29510": "St. Louis City", "29183": "St. Charles County" };
export async function GET(req: Request) {
  const want = new URL(req.url).searchParams.get("muni") || "stl-hazelwood";
  const munis = want === "all" ? Array.from(new Set((await select("skip_results", { provider: "eq.tracerfy-advanced", hit: "eq.true", select: "muni_id" })).map((r: any) => r.muni_id))) : [want];
  const date = new Date().toISOString().slice(0, 10);
  const items: ContactInput[] = [];
  let single = "";
  for (const muni of munis) {
    const { rows } = await readyForTextivo(muni);
    const [m] = await select("municipalities", { muni_id: `eq.${muni}`, select: "name,source_id,county_fips,zips" });
    const source = m?.source_id || muni.toUpperCase();
    const list = (single = `${source}-TX-${date}`);
    for (const r of rows) {
      const [first, ...rest] = r.owner.split(" ");
      items.push({ propertyKey: `${source}|${r.address_norm}`, first, last: rest.join(" "),
        phones: r.phones.map((p) => ({ phone: p.phone, type: p.type || "Mobile" })),
        address: title(r.address_norm), city: m?.name || "", state: "MO", zip: r.zip || ((m?.zips || []).length === 1 ? m.zips[0] : ""),
        mailing: r.mailing, absentee: r.absentee, record: `${r.why} (${r.status})`, lastInspection: r.last_seen,
        tags: [r.ai_hot ? "AI-HOT" : "", source, "city code violation"], aiReason: r.ai_hot ? r.ai_reasons : "",
        pullId: list, market: MARKET[m?.county_fips] || "", skipTrace: "Tracerfy (owner trace)", source });
    }
  }
  const { csv } = contactsCsv(items);
  const name = want === "all" ? `textivo_CITIES-TX-${date}` : `textivo_${single}`;
  return new Response(csv, { headers: { "Content-Type": "text/csv", "Content-Disposition": `attachment; filename="${name}.csv"` } });
}
