import { readyForTextivo } from "@/lib/ready";
import { select } from "@/lib/sb";
// CSV of the owners' clean mobiles, ready to import into Textivo. Read only.
const cell = (v: any) => `"${String(v ?? "").replace(/"/g, '""')}"`;
const title = (s: string) => s.toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase());
export async function GET(req: Request) {
  const muni = new URL(req.url).searchParams.get("muni") || "stl-hazelwood";
  const { rows } = await readyForTextivo(muni);
  const [m] = await select("municipalities", { muni_id: `eq.${muni}`, select: "name,source_id" });
  const source = m?.source_id || muni.toUpperCase();
  const list = `${source}-TX-${new Date().toISOString().slice(0, 10)}`;   // one ID per texting batch; the city's source ID is its prefix
  const head = ["First Name", "Last Name", "Phone", "Property Address", "City", "State", "Mailing Address", "Phone Rank", "City Record", "Last Inspection", "Absentee", "List", "Source", "Tags", "AI Reason"];
  const lines = [head.map(cell).join(",")];
  for (const r of rows) {
    const [first, ...rest] = r.owner.split(" ");
    for (const p of r.phones) lines.push([first, rest.join(" "), p.phone, title(r.address_norm), m?.name || "", "MO", r.mailing, p.rank, `${r.why} (${r.status})`, r.last_seen, r.absentee ? "yes" : "no", list, `${source} code violations + Tracerfy`, r.ai_hot ? `AI-HOT,${source}` : source, r.ai_hot ? r.ai_reasons : ""].map(cell).join(","));
  }
  return new Response(lines.join("\n") + "\n", { headers: { "Content-Type": "text/csv", "Content-Disposition": `attachment; filename="textivo_${list}.csv"` } });
}
