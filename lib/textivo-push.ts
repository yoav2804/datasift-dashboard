// City texting batch -> straight into a Textivo list (John, 2026-12-08). Replaces "download the file, import it by hand".
// WRITES ONLY CONTACTS AND LIST MEMBERSHIP. Nothing is texted, no campaign is created, launched or changed, nothing is validated
// (validation costs money and runs in Textivo when a campaign is set up).
// Rules kept from the texting export:
//  - one property = one Textivo contact, on its PRIMARY phone (Phone 1). Each property gets one outreach message.
//  - the list is named by the batch ID (e.g. CITY_HAZELWOOD-TX-2026-12-08), and every contact carries it in the "batch" field,
//    so every reply, opt-out and lead in Textivo links back to the batch and the city pull.
// Safe to run again: Textivo contacts are keyed by phone (a second push updates, never duplicates) and list membership ignores repeats.
import { select, update } from "./sb";
import { contactRow, ContactInput } from "./contact-export";
import { key, send } from "./textivo";

const PARALLEL = 4;

export async function pushBatch(batch_id: string) {
  const [b] = await select("texting_batches", { batch_id: `eq.${batch_id}` });
  if (!b) throw new Error("unknown batch " + batch_id);
  if (b.platform !== "textivo") throw new Error(`${batch_id} is a ${b.platform} batch, not Textivo`);
  if (b.push_status === "pushing" && b.pushed_at && Date.now() - new Date(b.pushed_at).getTime() < 5 * 60e3) throw new Error("This batch is being sent to Textivo right now");
  const rows = await select("texting_batch_rows", { batch_id: `eq.${batch_id}`, select: "contact", order: "address_norm.asc" });
  const k = await key();
  await update("texting_batches", { batch_id: `eq.${batch_id}` }, { push_status: "pushing", pushed_at: new Date().toISOString(), push_error: null });

  try {
    // the list: created once, reused on a retry
    let listId: string = b.textivo_list_id;
    if (!listId) {
      const j = await send(k, "POST", "/lists", { name: batch_id,
        description: `Data Manager batch ${batch_id} · ${b.properties} properties · primary phone only · sent ${String(b.sent_at).slice(0, 10)}` });
      listId = String(j?.data?.id ?? j?.id ?? "");
      if (!listId) throw new Error("Textivo created the list but returned no id");
      await update("texting_batches", { batch_id: `eq.${batch_id}` }, { textivo_list_id: listId });
    }

    // the contacts, a few at a time
    const items = rows.map((r: any) => r.contact as ContactInput);
    const ids: string[] = []; const failed: { phone: string; error: string }[] = []; let noPhone = 0;
    for (let i = 0; i < items.length; i += PARALLEL) {
      await Promise.all(items.slice(i, i + PARALLEL).map(async (c) => {
        const r = contactRow(c);
        if (!r.Phone) { noPhone++; return; }
        try {
          const j = await send(k, "POST", "/contacts", {
            phone: r.Phone, firstName: r["First Name"] || undefined, lastName: r["Last Name"] || undefined,
            city: r.City || undefined, state: r.State || undefined, postalCode: r["Postal Code"] || undefined,
            leadSource: `Data Manager · ${r["DS Source"]}`,
            propertyAddress: { line1: r.Address, city: r.City, state: r.State, postalCode: r["Postal Code"] || null },
            customFields: { batch: batch_id, property_address_custom: r["Property Address For AI"] },
          });
          const id = j?.data?.id ?? j?.id;
          if (id) ids.push(String(id)); else failed.push({ phone: r.Phone, error: "no id returned" });
        } catch (e: any) {
          if (/\(403\)/.test(e.message)) throw e;            // no write access: stop, don't repeat it 500 times
          failed.push({ phone: r.Phone, error: String(e.message).slice(0, 160) });
        }
      }));
    }

    // list membership, in chunks
    let added = 0;
    for (let i = 0; i < ids.length; i += 200) {
      const j = await send(k, "POST", `/lists/${listId}/contacts`, { contactIds: ids.slice(i, i + 200) });
      added += Number(j?.data?.added ?? 0);
    }

    const counts = { properties: items.length, contacts: ids.length, added_to_list: added, failed: failed.length, no_phone: noPhone, failed_sample: failed.slice(0, 10) };
    const status = failed.length === 0 ? "done" : ids.length ? "partial" : "failed";
    await update("texting_batches", { batch_id: `eq.${batch_id}` }, { push_status: status, push_counts: counts, pushed_at: new Date().toISOString(),
      push_error: failed.length ? `${failed.length} contacts were not accepted (first: ${failed[0].phone}: ${failed[0].error})` : null });
    return { ok: status !== "failed", batch_id, listId, status, ...counts };
  } catch (e: any) {
    await update("texting_batches", { batch_id: `eq.${batch_id}` }, { push_status: "failed", push_error: String(e.message).slice(0, 1000) });
    throw e;
  }
}
