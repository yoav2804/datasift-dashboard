// Foreclosure worker: discover -> stage -> fetch notice -> parse -> case -> parcel -> ownership.
// The same function runs on schedule and on "Run now". Paid traces and GHL writes are separate later stages
// and are NOT done here unless explicitly enabled (they are not wired yet: phase 1 is read + decide only).
import { select, upsert, update } from "../sb";
import { SOURCE, discover, fetchDetail, hash, inArea, isTrusteeSale } from "./source";
import { parseAd, PARSER_VERSION } from "./parse";
import { resolveParcel, ownerAgreement } from "./parcels";

const today = () => new Date().toISOString().slice(0, 10);
const daysAgo = (d: string, n: number) => new Date(new Date(d + "T12:00:00Z").getTime() - n * 864e5).toISOString().slice(0, 10);
const OVERLAP_DAYS = 7;

export async function runWorker(opts: { trigger: "schedule" | "manual" | "replay"; from?: string; maxDetails?: number; skipDiscovery?: boolean; reresolve?: boolean }) {
  const counts: Record<string, number> = {};
  const bump = (k: string, n = 1) => (counts[k] = (counts[k] || 0) + n);
  const [cp] = await select("fc_checkpoints", { source: `eq.${SOURCE}`, jurisdiction: "eq.all" });
  const from = opts.from || (cp?.complete_through ? daysAgo(cp.complete_through, OVERLAP_DAYS) : daysAgo(today(), OVERLAP_DAYS));
  const [run] = await upsert("fc_runs", [{ trigger: opts.trigger, dry_run: true, window_from: from, window_to: today() }], { returning: true });
  const errors: string[] = [];
  try {
    // 1. discovery: every listing row in the window is stored before the checkpoint can move
    if (!opts.skipDiscovery) {
      try {
        const d = await discover(from);
        bump("listing_rows", d.rows.length); bump("pages", d.pages);
        const rows = d.rows.filter((r) => !r.posted || r.posted >= from).map((r) => ({ source: SOURCE, ad_id: r.ad_id, county_listed: r.county, section: r.section, category: r.category,
          summary: r.summary, posted_date: r.posted, last_seen: new Date().toISOString(), relevant: isTrusteeSale(r) && inArea(r.county) }));
        await upsert("fc_listing", rows, { onConflict: "source,ad_id" });   // existing rows keep first_seen / detail_state
        bump("relevant_rows", rows.filter((r) => r.relevant).length);
        if (d.complete) await upsert("fc_checkpoints", [{ source: SOURCE, jurisdiction: "all", complete_through: today(), last_run_id: run.run_id, last_ok_at: new Date().toISOString(), last_error: null }], { onConflict: "source,jurisdiction" });
        else { errors.push(`discovery incomplete: ${d.reason}`); await upsert("fc_checkpoints", [{ source: SOURCE, jurisdiction: "all", last_run_id: run.run_id, last_error: d.reason }], { onConflict: "source,jurisdiction" }); }
        counts.discovery_complete = d.complete ? 1 : 0;
      } catch (e: any) {
        errors.push(`discovery failed: ${e.message}`);
        await upsert("fc_checkpoints", [{ source: SOURCE, jurisdiction: "all", last_run_id: run.run_id, last_error: e.message }], { onConflict: "source,jurisdiction" });
      }
    }

    // 2. fetch + process notices still pending (oldest first); the rest wait for the next run
    const pending = await select("fc_listing", { source: `eq.${SOURCE}`, relevant: "eq.true", detail_state: "in.(pending,failed)", detail_attempts: "lt.5", order: "posted_date.asc,ad_id.asc", limit: String(opts.maxDetails ?? 40) });
    for (const L of pending) {
      try {
        const d = await fetchDetail(L.ad_id);
        if (!d.ad_text || d.ad_text.length < 200) throw new Error("ad text missing or too short (page layout changed?)");
        const h = hash(d.ad_text);
        const [existing] = await select("fc_notices", { source: `eq.${SOURCE}`, ad_id: `eq.${L.ad_id}`, content_hash: `eq.${h}` });
        if (existing) { await update("fc_notices", { notice_id: `eq.${existing.notice_id}` }, { last_seen: new Date().toISOString() }); bump("seen_again"); }
        else {
          const prior = await select("fc_notices", { source: `eq.${SOURCE}`, ad_id: `eq.${L.ad_id}`, select: "notice_id" });
          const { parsed, issues } = parseAd(d.ad_text);
          const [n] = await upsert("fc_notices", [{ source: SOURCE, ad_id: L.ad_id, insertion_order: d.insertion_order, county_listed: L.county_listed, section: L.section,
            category: d.category ?? L.category, posted_date: d.posted ?? L.posted_date, url: d.url, ad_text: d.ad_text, content_hash: h, extraction_version: PARSER_VERSION,
            jurisdiction: parsed.jurisdiction, parsed, parse_issues: issues, status: "parsed" }], { onConflict: "source,ad_id,content_hash", returning: true });
          bump(prior.length ? "changed_notices" : "new_notices");
          await processNotice(n, parsed, issues, bump);
        }
        await update("fc_listing", { source: `eq.${SOURCE}`, ad_id: `eq.${L.ad_id}` }, { detail_state: "fetched", detail_error: null, detail_attempts: (L.detail_attempts || 0) + 1 });
      } catch (e: any) {
        bump("detail_errors");
        await update("fc_listing", { source: `eq.${SOURCE}`, ad_id: `eq.${L.ad_id}` }, { detail_state: "failed", detail_error: String(e.message).slice(0, 300), detail_attempts: (L.detail_attempts || 0) + 1 });
      }
      await new Promise((r) => setTimeout(r, 300));
    }
    // 3. retry parcel lookups that failed for technical reasons (layer down / blocked), using the stored notice
    const retry = opts.reresolve
      ? await select("fc_cases", { or: "(property_status.eq.review,ownership_status.eq.review)", limit: "60" })
      : await select("fc_cases", { property_status: "eq.review", review_question: "like.Parcel lookup failed*", limit: "20" });
    for (const c of retry) {
      const [n] = await select("fc_notices", { case_id: `eq.${c.case_id}`, order: "posted_date.desc", limit: "1" });
      if (n?.parsed) { bump("parcel_retries"); const p2 = opts.reresolve && n.ad_text ? parseAd(n.ad_text).parsed : n.parsed;
        if (opts.reresolve) { await update("fc_notices", { notice_id: `eq.${n.notice_id}` }, { parsed: p2 }); await update("fc_cases", { case_id: `eq.${c.case_id}` }, { borrowers: p2.borrowers }); }
        await resolveForCase(c, p2, bump); }
    }
    const left = await select("fc_listing", { source: `eq.${SOURCE}`, relevant: "eq.true", detail_state: "in.(pending,failed)", detail_attempts: "lt.5", select: "ad_id" });
    counts.queue_left = left.length;
    const status = errors.length ? "partial" : "ok";
    await update("fc_runs", { run_id: `eq.${run.run_id}` }, { status, counts, error: errors.join(" | ") || null, finished_at: new Date().toISOString() });
    return { ok: true, run_id: run.run_id, status, from, counts, errors };
  } catch (e: any) {
    await update("fc_runs", { run_id: `eq.${run.run_id}` }, { status: "failed", counts, error: String(e.message).slice(0, 500), finished_at: new Date().toISOString() });
    throw e;
  }
}

async function processNotice(n: any, p: any, issues: string[], bump: (k: string, n?: number) => void) {
  if (!["29510", "29189", "29183"].includes(p.jurisdiction)) {
    await update("fc_notices", { notice_id: `eq.${n.notice_id}` }, { status: p.jurisdiction === "review" ? "review" : "out_of_area" });
    bump(p.jurisdiction === "review" ? "jurisdiction_review" : "out_of_area"); return;
  }
  if (!p.trustee || !p.file_number) {
    await update("fc_notices", { notice_id: `eq.${n.notice_id}` }, { status: "review" });
    bump("case_identity_review"); return;   // no stable case key: a person links it
  }
  // case identity: jurisdiction + trustee + file number (deed + collateral corroborate, checked below)
  const [found] = await select("fc_cases", { jurisdiction: `eq.${p.jurisdiction}`, trustee: `eq.${p.trustee}`, file_number: `eq.${p.file_number}` });
  let c = found;
  if (!c) {
    [c] = await upsert("fc_cases", [{ jurisdiction: p.jurisdiction, trustee: p.trustee, file_number: p.file_number, deed_book: p.deed_book, deed_page: p.deed_page,
      deed_instrument: p.deed_instrument, deed_date: p.deed_date, borrowers: p.borrowers, stated_address: p.stated_address, sale_date: p.sale_date, sale_time: p.sale_time,
      sale_place: p.sale_place, legal_key: [p.subdivision, p.city_block && `CB ${p.city_block}`, p.lots.join("/") && `LOT ${p.lots.join("/")}`, p.building && `BLDG ${p.building}`, p.unit && `UNIT ${p.unit}`].filter(Boolean).join(" | ") }],
      { onConflict: "jurisdiction,trustee,file_number", returning: true });
    await upsert("fc_case_events", [{ case_id: c.case_id, notice_id: n.notice_id, kind: "first_notice", detail: { sale_date: p.sale_date, ad_id: n.ad_id } }]);
    bump("new_cases");
  } else {
    const deedMismatch = c.deed_book && p.deed_book && (c.deed_book !== p.deed_book || c.deed_page !== p.deed_page);
    if (deedMismatch) { await update("fc_cases", { case_id: `eq.${c.case_id}` }, { property_status: "review", review_question: `Notice ${n.ad_id} has the same trustee file number but a different deed (${p.deed_book}/${p.deed_page} vs ${c.deed_book}/${c.deed_page}). Same case?` }); bump("case_identity_review"); }
    const kind = p.kind === "cancellation" ? "cancelled" : p.kind === "postponement" ? "postponed" : p.sale_date && c.sale_date && p.sale_date !== c.sale_date ? "date_change" : "republication";
    await upsert("fc_case_events", [{ case_id: c.case_id, notice_id: n.notice_id, kind, detail: { old_sale_date: c.sale_date, new_sale_date: p.sale_date, ad_id: n.ad_id } }]);
    const patch: any = { updated_at: new Date().toISOString() };
    if (kind === "date_change" || kind === "postponed") { patch.sale_date = p.sale_date; patch.sale_time = p.sale_time; patch.sale_status = kind === "postponed" ? "postponed" : "advertised"; }
    if (kind === "cancelled") patch.sale_status = "cancelled";
    await update("fc_cases", { case_id: `eq.${c.case_id}` }, patch);
    bump(kind === "republication" ? "republications" : "changed_dates");
  }
  await update("fc_notices", { notice_id: `eq.${n.notice_id}` }, { case_id: c.case_id, status: "linked" });
  if (found && found.property_status === "resolved") return;   // collateral already settled for this case

  await resolveForCase(c, p, bump);
}

async function resolveForCase(c: any, p: any, bump: (k: string, n?: number) => void) {
  // property identity
  let res;
  try { res = await resolveParcel(p); } catch (e: any) { bump("parcel_errors"); await update("fc_cases", { case_id: `eq.${c.case_id}` }, { property_status: "review", review_question: `Parcel lookup failed: ${e.message}` }); return; }
  const rows = res.candidates.slice(0, 20).map((k) => ({ case_id: c.case_id, jurisdiction: k.jurisdiction, parcel_ns: k.parcel_ns, parcel_id: k.parcel_id, alt_ids: k.alt_ids,
    situs: k.situs, situs_zip: k.situs_zip, owner_names: k.owner_names, owner_mailing: k.owner_mailing, legal: k.legal, subdivision: k.subdivision, prop_type: k.prop_type,
    market_value: k.market_value, assessed_value: k.assessed_value, value_year: k.value_year, source_url: k.source_url, source_vintage: k.source_vintage,
    decision: res.accepted && k.parcel_id === res.accepted.parcel_id ? "accepted" : "candidate", evidence: { steps: res.steps, reason: res.reason } }));
  if (rows.length) await upsert("fc_parcels", rows, { onConflict: "case_id,parcel_ns,parcel_id" });
  if (res.decision !== "accepted") {
    await update("fc_cases", { case_id: `eq.${c.case_id}` }, { property_status: "review", review_question: `Which parcel is this? ${res.reason}. Legal: "${(p.legal || "").slice(0, 200)}"` });
    bump("property_review"); return;
  }
  bump("parcels_resolved");
  // ownership: name agreement with a current assessor record = operational owner match (not deed-confirmed title)
  const own = ownerAgreement(p.borrowers, res.accepted!.owner_names);
  const ownership_status = own.all ? "match" : "review";
  await update("fc_cases", { case_id: `eq.${c.case_id}` }, { property_status: "resolved", ownership_status,
    review_question: own.all ? null : `Owner on record (${res.accepted!.owner_names.join(" & ")}) vs borrowers (${p.borrowers.join(" & ")}): ${own.any ? "only some names agree" : "no name agrees"}. Who owns it now?` });
  bump(own.all ? "owner_match" : "ownership_review");
}
