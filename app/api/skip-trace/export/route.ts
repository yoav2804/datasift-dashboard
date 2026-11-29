import { readyForTextivo } from "@/lib/ready";
// CSV of the owners' clean mobiles, ready to import into Textivo. Read only.
const cell = (v: any) => `"${String(v ?? "").replace(/"/g, '""')}"`;
const title = (s: string) => s.toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase());
export async function GET(req: Request) {
  const muni = new URL(req.url).searchParams.get("muni") || "stl-hazelwood";
  const { rows } = await readyForTextivo(muni);
  const list = `${muni.replace(/^stl-/, "").toUpperCase()}-${new Date().toISOString().slice(0, 10)}`;
  const head = ["First Name", "Last Name", "Phone", "Property Address", "City", "State", "Mailing Address", "Phone Rank", "City Record", "Last Inspection", "Absentee", "List", "Source"];
  const lines = [head.map(cell).join(",")];
  for (const r of rows) {
    const [first, ...rest] = r.owner.split(" ");
    for (const p of r.phones) lines.push([first, rest.join(" "), p.phone, title(r.address_norm), "Hazelwood", "MO", r.mailing, p.rank, `${r.why} (${r.status})`, r.last_seen, r.absentee ? "yes" : "no", list, `${muni} code violations + Tracerfy`].map(cell).join(","));
  }
  return new Response(lines.join("\n") + "\n", { headers: { "Content-Type": "text/csv", "Content-Disposition": `attachment; filename="textivo_${list}.csv"` } });
}
