import Nav from "../nav";
import { select } from "@/lib/sb";
import SyncButton from "./sync";
import Lifecycle from "./lifecycle";
import { RecyclingTable } from "../recycling";
import ZipCoverage from "../zipcoverage";
import CityTracker from "./cities";
import TextivoCampaigns from "./textivo";
import GhlSync from "./ghl";
import { loadRecycling } from "@/lib/recycling";
import type { By } from "@/lib/lifecycle";
import { marketShort } from "@/lib/lists";
import { ORIGINS, originOf, Origin } from "@/lib/origin";
import { normAddr } from "@/lib/cities/reports";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const n = (v: any) => (v ?? 0).toLocaleString();
const STEPS = ["contacted", "replied", "interested", "qualified", "wrong_number", "opt_out", "contract", "closed"];
type Row = { sent: Set<string>; ev: Record<string, Set<string>> };
const blank = (): Row => ({ sent: new Set(), ev: Object.fromEntries(STEPS.map((s) => [s, new Set<string>()])) });
const per = (doors: number, hits: number) => (hits ? Math.round(doors / hits).toLocaleString() : "–");
const pct = (a: number, b: number) => (b ? `${((a / b) * 100).toFixed(1)}%` : "–");

function Table({ title, rows, label, extra, extraLabel = "DataSift doors/deal" }: { title: string; rows: [string, Row][]; label: string; extra?: (k: string) => any; extraLabel?: string }) {
  return (<><h2>{title}</h2>
    <div className="tablewrap"><table><thead><tr><th>{label}</th>{extra && <th>{extraLabel}</th>}<th>Sent to GHL</th><th>Texted</th><th>Replied</th><th>Leads</th>
      <th>Leads per 100 texted</th><th>Doors per lead</th><th>Contracts</th><th>Doors per contract</th><th>Closed</th><th>Doors per deal</th><th>Wrong #</th><th>Wrong # % of texted</th><th>Opt outs</th></tr></thead><tbody>
      {rows.map(([k, r]) => { const t = r.ev.contacted.size, q = r.ev.qualified.size;
        return (<tr key={k}><td>{k}{t > 0 && t < 300 && <span className="tag warn" style={{ marginLeft: 6 }}>small sample</span>}</td>{extra && <td>{extra(k)}</td>}
          <td>{n(r.sent.size)}</td><td>{n(t)}</td><td>{n(r.ev.replied.size)} <span className="muted">{pct(r.ev.replied.size, t)}</span></td><td><b>{n(q)}</b></td>
          <td><b>{t ? ((q / t) * 100).toFixed(2) : "–"}</b></td><td>{per(t, q)}</td><td>{n(r.ev.contract.size)}</td><td>{per(t, r.ev.contract.size)}</td>
          <td>{n(r.ev.closed.size)}</td><td>{per(t, r.ev.closed.size)}</td><td>{n(r.ev.wrong_number.size)}</td><td><b>{pct(r.ev.wrong_number.size, t)}</b></td><td>{n(r.ev.opt_out.size)}</td></tr>); })}
      {!rows.length && <tr><td colSpan={15} className="muted">Nothing yet. Numbers appear after your first upload is imported into GHL and texting starts.</td></tr>}
    </tbody></table></div></>);
}

export default async function Tracker({ searchParams }: { searchParams: { by?: string } }) {
  const by = (["list", "market", "origin", "source", "provider"].includes(searchParams?.by || "") ? searchParams.by : "list") as By;
  let [exported, batches, tasks, profiles, zips, markets, outcomes, ups, sources] = await Promise.all([
    select("export_rows", { bucket: "eq.new", select: "property_id,batch_id" }), select("export_batches", { approved: "eq.true", voided_at: "is.null", select: "batch_id,pull_id,counts,created_at", order: "created_at.asc" }),
    select("pull_tasks", { select: "pull_id,profile_id,market_fips,zip_group,status,planned_date" }), select("profiles", { select: "profile_id,name,market_fips,doors_per_deal" }),
    select("zip_priorities", { select: "market_fips,zip,zip_group,doors_per_deal" }), select("markets", {}), select("outcomes", { select: "property_id,pull_id,event" }),
    select("uploads", { status: "eq.confirmed", select: "pull_id,skip_trace_provider,original_source_id,report" }), select("sources", {})]);
  // where each pull came from and who skip traced it
  const srcName = new Map(sources.map((s: any) => [s.source_id, s.name]));
  const pullProv = new Map(ups.map((u: any) => [u.pull_id, u.skip_trace_provider || "Unknown"]));
  const pullSrc = new Map(ups.map((u: any) => [u.pull_id, u.original_source_id ? `${u.original_source_id} · ${srcName.get(u.original_source_id) || ""}` : "Unknown"]));
  const srcRow = new Map(sources.map((s: any) => [s.source_id, s]));
  const originOfUpload = (u: any): Origin => originOf(srcRow.get(u?.original_source_id) || { source_id: u?.original_source_id });
  const pullOrigin = new Map<string, Origin>(ups.map((u: any) => [u.pull_id, originOfUpload(u)]));
  const recycling = await loadRecycling();
  const recNames = new Map(Array.from(recycling.values()).map((R) => { const pr: any = profiles.find((p: any) => p.profile_id === R.profileId);
    return [R.key, `${pr?.name || R.profileId} (${marketShort(R.market)})${R.zipGroup !== "ALL" ? ` · ZIP group ${R.zipGroup}` : ""}`]; }));
  const bPull = new Map(batches.map((b: any) => [b.batch_id, b.pull_id]));
  exported = exported.filter((e: any) => bPull.has(e.batch_id));  // only confirmed, not voided exports count
  const tk = new Map(tasks.map((t: any) => [t.pull_id, t])); const pf = new Map(profiles.map((p: any) => [p.profile_id, p]));
  const mk = new Map(markets.map((m: any) => [m.fips, m.name]));
  const pids = Array.from(new Set([...exported.map((e: any) => e.property_id), ...outcomes.map((o: any) => o.property_id)].filter(Boolean)));
  const prop = new Map<string, any>();
  const parts: string[][] = []; for (let i = 0; i < pids.length; i += 150) parts.push(pids.slice(i, i + 150) as string[]);
  for (let i = 0; i < parts.length; i += 12)   // 12 lookups at a time instead of one by one
    for (const rows of await Promise.all(parts.slice(i, i + 12).map((part) => select("properties", { property_id: `in.(${part.join(",")})`, select: "property_id,zip,market_fips,address" }))))
      for (const p of rows) prop.set(p.property_id, p);
  // AI rating of city-list doors: does a higher tier really bring more leads per door texted?
  const aiTier = new Map<string, string>();
  for (const r of await select("muni_ai_priority", { select: "address_norm,ai_hot" }).catch(() => [])) if (r.ai_hot || !aiTier.has(r.address_norm)) aiTier.set(r.address_norm, r.ai_hot ? "AI-HOT" : "No tag");
  const zinfo = new Map(zips.map((z: any) => [`${z.market_fips}|${z.zip}`, z]));

  // primary attribution: the first pull that exported the property
  const firstPull = new Map<string, string>();
  for (const e of exported) { const pl = bPull.get(e.batch_id); if (pl && !firstPull.has(e.property_id)) firstPull.set(e.property_id, pl as string); }
  const all = blank(), byM = new Map<string, Row>(), byL = new Map<string, Row>(), byZ = new Map<string, Row>(), byP = new Map<string, Row>(), byS = new Map<string, Row>(), byO = new Map<string, Row>(), byI = new Map<string, Row>(), byA = new Map<string, Row>();
  const keys = (pid: string, pullId?: string) => {
    const pl = pullId || firstPull.get(pid) || "";
    const p = prop.get(pid) || {}; const t: any = tk.get(pl) || {}; const pr: any = pf.get(t.profile_id);
    const m = mk.get(p.market_fips) || "Other";
    const z = zinfo.get(`${p.market_fips}|${p.zip}`);
    const at = p.address ? aiTier.get(normAddr(p.address)) : undefined;
    return { a: at ? `${at} (city list)` : "", m, o: (pullOrigin.get(pl) as string) || "provider", sp: (pullProv.get(pl) as string) || "Unknown", so: (pullSrc.get(pl) as string) || "Unknown", l: pr ? `${pr.name} (${marketShort(pr.market_fips)})` : "Test / no list", i: pl || "No list ID", z: `${p.zip || "?"} · ${marketShort(p.market_fips)}${z ? ` · group ${z.zip_group}` : ""}` };
  };
  const get = (map: Map<string, Row>, k: string) => { if (!map.has(k)) map.set(k, blank()); return map.get(k)!; };
  for (const e of exported) { const k = keys(e.property_id); for (const r of [all, get(byM, k.m), get(byL, k.l), get(byZ, k.z), get(byP, k.sp), get(byS, k.so), get(byO, k.o), get(byI, k.i), ...(k.a ? [get(byA, k.a)] : [])]) r.sent.add(e.property_id); }
  for (const o of outcomes) { if (!o.property_id || !STEPS.includes(o.event)) continue; const k = keys(o.property_id, o.pull_id);
    for (const r of [all, get(byM, k.m), get(byL, k.l), get(byZ, k.z), get(byP, k.sp), get(byS, k.so), get(byO, k.o), get(byI, k.i), ...(k.a ? [get(byA, k.a)] : [])]) r.ev[o.event].add(o.property_id); }
  // data mix: how much of our data comes from providers, cities, county offices and courts
  const mix = new Map<Origin, { uploads: number; props: number }>(ORIGINS.map((o) => [o.key, { uploads: 0, props: 0 }]));
  for (const u of ups as any[]) { const c = mix.get(originOfUpload(u))!; c.uploads++; c.props += u.report?.unique_properties || 0; }
  const mixTot = { uploads: 0, props: 0 }; mix.forEach((c) => { mixTot.uploads += c.uploads; mixTot.props += c.props; });
  // skip trace coverage per provider, from the upload reports
  const cov = new Map<string, any>();
  for (const u of ups as any[]) { const r = u.report || {}; const k = u.skip_trace_provider || "Unknown";
    const c = cov.get(k) || { uploads: 0, props: 0, withPhone: 0, pairs: 0, phones: 0, landlines: 0, invalid: 0 };
    c.uploads++; c.props += r.unique_properties || 0; c.withPhone += r.properties_with_any_phone || 0; c.pairs += r.property_phone_pairs || 0;
    c.phones += r.unique_valid_phones || 0; c.landlines += r.landlines || 0; c.invalid += r.invalid_numbers || 0; cov.set(k, c); }
  const sort = (m: Map<string, Row>) => Array.from(m.entries()).sort((a, b) => b[1].ev.contacted.size - a[1].ev.contacted.size || b[1].sent.size - a[1].sent.size);
  const dsByList = new Map(profiles.map((p: any) => [`${p.name} (${marketShort(p.market_fips)})`, p.doors_per_deal]));
  const t = all.ev.contacted.size, q = all.ev.qualified.size;
  const city = markets.find((m: any) => m.fips === "29510");

  return (<>
    <Nav on="Tracker" />
    <h1>Tracker</h1>
    <p className="sub">Every number counts doors (properties), not people or messages. A lead is a seller who reached Qualified in GHL. Only contacts that came from a pull in this system are counted.</p>
    <div className="grid">
      <div className="stat"><div className="big">{n(all.sent.size)}</div><div className="muted">doors prepared for export (see lifecycle for confirmed imports)</div></div>
      <div className="stat"><div className="big">{n(t)}</div><div className="muted">doors texted</div></div>
      <div className="stat"><div className="big">{pct(all.ev.replied.size, t)}</div><div className="muted">reply rate</div></div>
      <div className="stat"><div className="big">{n(q)}</div><div className="muted">qualified leads</div></div>
      <div className="stat"><div className="big">{per(t, q)}</div><div className="muted">doors per lead</div></div>
      <div className="stat"><div className="big">{per(t, all.ev.contract.size)}</div><div className="muted">doors per contract</div></div>
      <div className="stat"><div className="big">{per(t, all.ev.closed.size)}</div><div className="muted">doors per deal</div></div>
    </div>
    <h2>Where our data comes from</h2>
    <p className="sub">Every confirmed upload by the origin of its data: an external provider, a city, a county office or a court. Properties are counted per upload (a property on two pulls counts twice);
      exported, texted and leads count each door once, under the first pull that exported it.</p>
    <div className="tablewrap"><table><thead><tr><th>Origin</th><th>Uploads</th><th>Properties</th><th>% of properties</th><th>Doors exported</th><th>% of exported</th><th>Doors texted</th><th>% of texted</th><th>Leads</th><th>% of leads</th></tr></thead><tbody>
      {ORIGINS.map((o) => { const c = mix.get(o.key)!; const r = byO.get(o.key) || blank();
        return <tr key={o.key}><td><b>{o.label}</b> <span className="muted">{o.examples}</span></td><td>{n(c.uploads)}</td><td>{n(c.props)}</td><td><b>{pct(c.props, mixTot.props)}</b></td>
          <td>{n(r.sent.size)}</td><td>{pct(r.sent.size, all.sent.size)}</td><td>{n(r.ev.contacted.size)}</td><td>{pct(r.ev.contacted.size, t)}</td>
          <td>{n(r.ev.qualified.size)}</td><td>{pct(r.ev.qualified.size, q)}</td></tr>; })}
      <tr style={{ fontWeight: 700 }}><td>Total</td><td>{n(mixTot.uploads)}</td><td>{n(mixTot.props)}</td><td>{mixTot.props ? "100%" : "–"}</td><td>{n(all.sent.size)}</td><td></td><td>{n(t)}</td><td></td><td>{n(q)}</td><td></td></tr>
    </tbody></table></div>
    <CityTracker />
    <TextivoCampaigns />
    <GhlSync />
    <Lifecycle by={by} />
    <h2>Skip trace quality</h2>
    <div className="grid">
      <div className="stat"><div className="big">{n(all.ev.wrong_number.size)}</div><div className="muted">doors with a wrong number</div></div>
      <div className="stat"><div className="big">{pct(all.ev.wrong_number.size, t)}</div><div className="muted">wrong number rate (of texted doors)</div></div>
    </div>
    <h2>By skip trace provider</h2>
    <p className="sub">Who found the phone numbers. Coverage comes from the uploaded files; wrong numbers and replies come from GHL.</p>
    <div className="tablewrap"><table><thead><tr><th>Provider</th><th>Uploads</th><th>Properties</th><th>% with a valid phone</th><th>Phones per property</th><th>Landline % of phones</th><th>Invalid numbers</th><th>Texted</th><th>Reply rate</th><th>Wrong # % of texted</th><th>Leads</th></tr></thead><tbody>
      {Array.from(cov.entries()).map(([k, c]) => { const r = byP.get(k) || blank(); const tx = r.ev.contacted.size;
        return <tr key={k}><td><b>{k}</b>{tx > 0 && tx < 300 && <span className="tag warn" style={{ marginLeft: 6 }}>small sample</span>}</td><td>{c.uploads}</td><td>{n(c.props)}</td><td>{pct(c.withPhone, c.props)}</td>
          <td>{c.props ? (c.pairs / c.props).toFixed(2) : "–"}</td><td>{pct(c.landlines, c.pairs)}</td><td>{n(c.invalid)}</td>
          <td>{n(tx)}</td><td>{pct(r.ev.replied.size, tx)}</td><td><b>{pct(r.ev.wrong_number.size, tx)}</b></td><td>{n(r.ev.qualified.size)}</td></tr>; })}
      {!cov.size && <tr><td colSpan={11} className="muted">Shows up after the first confirmed upload.</td></tr>}
    </tbody></table></div>
    <p className="muted" style={{ marginTop: 8 }}>Counted from the Wrong Number stage and the "wrong number" tag. A number that never replies is unknown, so the real wrong rate is likely higher than shown.</p>
    <div className="card" style={{ marginTop: 16 }}><div className="row"><div>
      <div><b>Contracts and closed deals</b> happen in TJ Capital, so they show once that account is connected (read only).</div>
      <div className="muted" style={{ marginTop: 6 }}>Results refresh every night. {city?.notes?.match(/Last GHL sync[^,]*/)?.[0] || ""}</div></div>
      <SyncButton /></div></div>
    <RecyclingTable rows={Array.from(recycling.values()).sort((x, y) => x.nextDate.localeCompare(y.nextDate))} names={recNames} />
    <ZipCoverage />
    <Table title="By market" rows={sort(byM)} label="Market" />
    <Table title="By original source" rows={sort(byS)} label="Source ID · where the list came from (CITY_… = a city)" />
    <Table title="AI-HOT vs the rest (city lists)" rows={Array.from(byA.entries()).sort((x, y) => x[0].localeCompare(y[0]))} label="AI-HOT = the city is pressing the owner (condemned, citation / court, or 4+ failed inspections over 3+ months, still open)" />
    <Table title="By list ID" rows={sort(byI)} label="List ID (pull)" extra={(k) => pullSrc.get(k) || ""} extraLabel="Source" />
    <Table title="By list" rows={sort(byL)} label="List" extra={(k) => dsByList.get(k) ?? ""} />
    <Table title="By ZIP" rows={sort(byZ)} label="ZIP" />
  </>);
}
