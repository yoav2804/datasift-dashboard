// The one contact-export format for texting (GHL / Textivo), whatever list or skip-trace provider it came from.
// PERMANENT RULE: one unique property = one contact = one CSV row. A property's numbers go on the same row:
//   Phone (primary, phone 1) · Phone 2 (secondary) · Phone 3 (third), each with its type; a missing number stays blank.
// A property is never split into several contacts because it has several numbers.
// Column names match the PropStream workflow's Outreach Import (lib/process.ts), which GHL already maps:
// Phone -> the contact's phone, Phone 2 / Phone 3 -> the "Phone 2" / "Phone 3" custom fields, DS ... -> the DS custom fields.
export const CONTACT_HEAD = ["First Name", "Last Name", "Phone", "Phone Type", "Phone 2", "Phone 2 Type", "Phone 3", "Phone 3 Type",
  "Address", "City", "State", "Postal Code", "Property Address For AI", "Mailing Address", "Absentee Owner", "City Record", "Last Inspection",
  "Tags", "AI Reason", "DS Property ID", "DS Pull ID", "DS Market", "DS Skip Trace", "DS Source", "DS Status"] as const;

export type ContactPhone = { phone: string; type?: string | null };
export type ContactInput = { propertyKey: string; first: string; last: string; phones: ContactPhone[]; address: string; city: string; state: string; zip?: string | null;
  mailing?: string | null; absentee?: boolean; record?: string; lastInspection?: string; tags: string[]; aiReason?: string; pullId: string; market?: string; skipTrace: string; source: string };

const cell = (v: any) => `"${String(v ?? "").replace(/"/g, '""')}"`;

export function contactRow(c: ContactInput): Record<(typeof CONTACT_HEAD)[number], string> {
  const seen = new Set<string>();
  const ph = c.phones.filter((p) => p.phone && !seen.has(p.phone) && seen.add(p.phone)).slice(0, 3);   // already sorted: [0] = primary
  return { "First Name": c.first, "Last Name": c.last,
    Phone: ph[0]?.phone || "", "Phone Type": ph[0]?.type || "", "Phone 2": ph[1]?.phone || "", "Phone 2 Type": ph[1]?.type || "", "Phone 3": ph[2]?.phone || "", "Phone 3 Type": ph[2]?.type || "",
    Address: c.address, City: c.city, State: c.state, "Postal Code": c.zip || "", "Property Address For AI": [c.address, c.city, `${c.state} ${c.zip || ""}`.trim()].filter(Boolean).join(", "),
    "Mailing Address": c.mailing || "", "Absentee Owner": c.absentee ? "Yes" : "No", "City Record": c.record || "", "Last Inspection": c.lastInspection || "",
    Tags: c.tags.filter(Boolean).join(","), "AI Reason": c.aiReason || "", "DS Property ID": c.propertyKey, "DS Pull ID": c.pullId, "DS Market": c.market || "",
    "DS Skip Trace": c.skipTrace, "DS Source": c.source, "DS Status": "New" };
}

// Builds the CSV and enforces the rule: exactly one row per property, every row has a primary phone.
export function contactsCsv(items: ContactInput[]) {
  const byKey = new Map<string, ContactInput>();
  for (const c of items) { const prev = byKey.get(c.propertyKey); byKey.set(c.propertyKey, prev ? { ...prev, phones: [...prev.phones, ...c.phones] } : c); }
  const rows = Array.from(byKey.values()).map(contactRow).filter((r) => r.Phone);
  const keys = new Set(rows.map((r) => r["DS Property ID"]));
  if (keys.size !== rows.length) throw new Error(`Export rule broken: ${rows.length} rows for ${keys.size} properties`);
  const csv = [CONTACT_HEAD.map(cell).join(","), ...rows.map((r) => CONTACT_HEAD.map((h) => cell(r[h])).join(","))].join("\n") + "\n";
  return { csv, contacts: rows.length, phones: rows.reduce((s, r) => s + [r.Phone, r["Phone 2"], r["Phone 3"]].filter(Boolean).length, 0) };
}
