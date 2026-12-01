// "Ready for Textivo": per traced property, the owner's mobiles (max 3, best rank first, so phone 1 = the primary phone).
// Rule (Johnny): DNC does not matter. Only litigators and landlines are left out.
// Owner trace (tracerfy-advanced) wins; the instant trace counts only when it marked the person as the owner.
import { select } from "./sb";

export type ReadyRow = { address_norm: string; owner: string; mailing: string | null; absentee: boolean; method: string;
  phones: { phone: string; carrier: string | null; rank: number | null; type: string | null; dnc: boolean | null }[]; status: string; last_seen: string; why: string; zip: string | null;
  ai_hot: boolean; ai_reasons: string };

export async function readyForTextivo(muni_id: string) {
  const [tx, results, qual, ai] = await Promise.all([
    select("skip_textable", { muni_id: `eq.${muni_id}`, order: "rank.asc.nullslast" }),
    select("skip_results", { muni_id: `eq.${muni_id}`, select: "provider,address_norm,hit,zip:response->0->>zip" }),
    select("muni_qualifying", { muni_id: `eq.${muni_id}`, select: "address_norm,latest_status,last_seen,is_condemned,has_citation,violation_types" }),
    select("muni_ai_priority", { muni_id: `eq.${muni_id}`, select: "address_norm,ai_hot,ai_reasons" })]);
  const air = new Map(ai.map((r: any) => [r.address_norm, r]));
  const q = new Map(qual.map((r: any) => [r.address_norm, r]));
  const traced = Array.from(new Set(results.map((r: any) => r.address_norm)));
  const rows: ReadyRow[] = [], notReady: { address_norm: string; reason: string }[] = [];
  for (const a of traced) {
    const adv = tx.filter((p: any) => p.address_norm === a && p.provider === "tracerfy-advanced");
    const inst = tx.filter((p: any) => p.address_norm === a && p.provider === "tracerfy" && p.owner === true);
    const pick = adv.length ? adv : inst;
    const rec: any = q.get(a) || {};
    if (!pick.length) {
      const anyHit = results.some((r: any) => r.address_norm === a && r.hit);
      notReady.push({ address_norm: a, reason: anyHit ? "Owner found, but only landlines (or litigator)" : "Owner not found (likely LLC / bank): check county records" });
      continue;
    }
    const seen = new Set<string>();
    pick.sort((x: any, y: any) => (x.rank ?? 99) - (y.rank ?? 99));
    const phones = pick.filter((p: any) => !seen.has(p.phone) && seen.add(p.phone)).slice(0, 3).map((p: any) => ({ phone: p.phone, carrier: p.carrier, rank: p.rank, type: p.phone_type ?? null, dnc: p.dnc ?? null }));
    const mailing = pick[0].mailing_address as string | null;
    const num = a.split(" ")[0];
    rows.push({ address_norm: a, owner: pick[0].person_name, mailing, absentee: !!mailing && !mailing.toUpperCase().startsWith(num + " "),
      method: adv.length ? "Owner trace" : "Instant trace", phones, status: rec.latest_status || "", last_seen: rec.last_seen || "",
      ai_hot: !!(air.get(a) as any)?.ai_hot, ai_reasons: (air.get(a) as any)?.ai_reasons || "",
      zip: (results.find((x: any) => x.address_norm === a && x.zip) as any)?.zip?.slice(0, 5) || null,
      why: rec.is_condemned ? "Condemned" : rec.has_citation ? "Citation" : (rec.violation_types || []).slice(0, 2).join(", ") });
  }
  return { rows, notReady };
}
