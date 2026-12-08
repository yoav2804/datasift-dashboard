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
import { key, send, all } from "./textivo";

const PARALLEL = 8;
// Launch rules (Johnny, 2026-12-08): a business owner's first name is "there", so the hook reads "Hey there, ...".
const BUSINESS = /\b(LLC|L\s?L\s?C|INC|CORP|CORPORATION|COMPANY|CO|TRUST|TRUSTEES?|ESTATE OF|PROPERTIES|HOLDINGS|INVESTMENTS?|GROUP|LP|LLP|LTD|BANK|CHURCH|ASSOCIATION|PARTNERS(HIP)?|REALTY|MANAGEMENT|FUND|AUTHORITY|HOUSING|MINISTRIES|ENTERPRISES?|VENTURES?|CAPITAL|DEVELOPMENT)\b/i;
export const isBusiness = (first: string, last: string) => BUSINESS.test(`${first} ${last}`);
const BUDGET_MS = 230e3;   // stop well before the 300 s server limit; the next call picks up where this one stopped

export async function pushBatch(batch_id: string, opts: { resume?: boolean; refresh?: boolean } = {}) {
  const [b] = await select("texting_batches", { batch_id: `eq.${batch_id}` });
  if (!b) throw new Error("unknown batch " + batch_id);
  if (b.platform !== "textivo") throw new Error(`${batch_id} is a ${b.platform} batch, not Textivo`);
  if (b.push_status === "pushing" && !opts.resume && b.pushed_at && Date.now() - new Date(b.pushed_at).getTime() < 5 * 60e3) throw new Error("This batch is being sent to Textivo right now");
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

    // already in the list (an earlier call that stopped halfway): skip them
    // refresh = send every contact again (fixes fields on contacts already there; phone is the identity, so nothing doubles)
    const inList = opts.refresh ? new Set<string>() : new Set((await all(k, "/contacts", { listId }, 100)).map((c: any) => String(c.phone)));
    const items = rows.map((r: any) => r.contact as ContactInput);
    // opted out anywhere in Textivo (PASS / STOP / legal) = never texted again: not added to any new list
    const optedOut = new Set((await all(k, "/opt-outs")).map((o: any) => String(o.phone)));
    const all_ = items.map((c) => contactRow(c));
    const skippedOptOut = all_.filter((r) => r.Phone && optedOut.has(r.Phone)).length;
    // a number that is already a Textivo contact belongs to an earlier list or campaign: never overwritten, never re-added
    // (launch rule: never touch other campaigns). It is reported, not sent. On a refresh only our own contacts count.
    const existing = new Set((await all(k, "/contacts", {}, 500)).filter((c: any) => !inList.has(String(c.phone)) && !(opts.refresh && c.customFields?.batch === batch_id)).map((c: any) => String(c.phone)));
    const skippedExisting = all_.filter((r) => r.Phone && existing.has(r.Phone) && !optedOut.has(r.Phone)).length;
    const todo = all_.filter((r) => r.Phone && !inList.has(r.Phone) && !optedOut.has(r.Phone) && !existing.has(r.Phone));
    const noPhone = items.filter((c) => !contactRow(c).Phone).length;
    const owners = new Set(all_.filter((r) => r.Phone).map((r) => r.Phone));
    const multi = new Map<string, number>(); for (const r of all_) if (r.Phone) multi.set(r.Phone, (multi.get(r.Phone) || 0) + 1);
    const collapsed = { owners: Array.from(multi.values()).filter((n) => n > 1).length, properties: Array.from(multi.values()).filter((n) => n > 1).reduce((s, n) => s + n, 0) };
    const business = all_.filter((r) => isBusiness(r["First Name"], r["Last Name"])).length;
    const failed: { phone: string; error: string }[] = []; let added = 0, created = 0, more = false;
    const t0 = Date.now();
    // a few at a time; each block of contacts joins the list right away, so progress is never lost
    for (let i = 0; i < todo.length; i += 100) {
      if (Date.now() - t0 > BUDGET_MS) { more = true; break; }
      const block = todo.slice(i, i + 100); const ids: string[] = [];
      for (let j = 0; j < block.length; j += PARALLEL) {
        await Promise.all(block.slice(j, j + PARALLEL).map(async (r) => {
          try {
            const biz = isBusiness(r["First Name"], r["Last Name"]);
            const res = await send(k, "POST", "/contacts", {
              phone: r.Phone, firstName: biz || !r["First Name"] ? "there" : r["First Name"], lastName: biz ? undefined : r["Last Name"] || undefined,
              company: biz ? `${r["First Name"]} ${r["Last Name"]}`.trim() : undefined,
              city: r.City || undefined, state: r.State || undefined, postalCode: r["Postal Code"] || undefined,
              leadSource: `Data Manager · ${r["DS Source"]}`,
              propertyAddress: r.Address,   // a plain street line ("932 Russell"): it fills {{property_address}} in the texts
              customFields: { batch: batch_id, property_address_custom: r["Property Address For AI"] },
            });
            const id = res?.data?.id ?? res?.id;
            if (id) ids.push(String(id)); else failed.push({ phone: r.Phone, error: "no id returned" });
          } catch (e: any) {
            if (/\(403\)/.test(e.message)) throw e;            // no write access: stop, don't repeat it 800 times
            failed.push({ phone: r.Phone, error: String(e.message).slice(0, 160) });
          }
        }));
      }
      if (ids.length) { const j = await send(k, "POST", `/lists/${listId}/contacts`, { contactIds: ids }); added += Number(j?.data?.added ?? ids.length); created += ids.length; }
      await update("texting_batches", { batch_id: `eq.${batch_id}` }, { push_counts: { properties: items.length, owners: owners.size, in_list: inList.size + added, failed: failed.length, no_phone: noPhone } });
    }

    const inListNow = opts.refresh ? Math.max(added, Number(b.push_counts?.in_list ?? b.push_counts?.contacts ?? 0)) : inList.size + added;
    const counts = { properties: items.length, owners: owners.size, contacts: inListNow, in_list: inListNow, this_call: created, failed: failed.length, no_phone: noPhone,
      skipped_opted_out: skippedOptOut, skipped_already_in_textivo: skippedExisting, multi_property_owners: collapsed.owners, multi_owner_properties: collapsed.properties, business_owners: business, failed_sample: failed.slice(0, 10) };
    const status = more ? "pushing" : failed.length === 0 ? "done" : inListNow ? "partial" : "failed";
    await update("texting_batches", { batch_id: `eq.${batch_id}` }, { push_status: status, push_counts: counts, pushed_at: new Date().toISOString(),
      push_error: failed.length ? `${failed.length} contacts were not accepted (first: ${failed[0].phone}: ${failed[0].error})` : null });
    return { ok: status !== "failed", batch_id, listId, status, more, ...counts };
  } catch (e: any) {
    await update("texting_batches", { batch_id: `eq.${batch_id}` }, { push_status: "failed", push_error: String(e.message).slice(0, 1000) });
    throw e;
  }
}
