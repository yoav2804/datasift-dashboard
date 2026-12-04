import { select } from "@/lib/sb";

// Tracker · Cities (John, 2026-12-05): one block per city. Top row = the city all-time; under it one row per pull (list ID).
// Pull side: records, unique properties, new vs earlier pulls (growth). Trace side: traced, owner found. Texting side: what was sent
// (texting batches) and what happened to those phones after they went out (messages + GHL / Textivo outcomes), per property.
const n = (v: any) => (v ?? 0).toLocaleString();
const pct = (a: number, b: number) => (b ? `${((a / b) * 100).toFixed(1)}%` : "–");
const ym = (s: string) => new Date(String(s).slice(0, 7) + "-15T12:00:00Z").toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });

type K = { records: number; props: Set<string>; fresh: Set<string>; prior: number; traced: Set<string>; found: Set<string>; sent: Set<string>;
  texted: Set<string>; delivered: Set<string>; failed: Set<string>; replied: Set<string>; interested: Set<string>; leads: Set<string>; wrong: Set<string>; optout: Set<string> };
const blank = (): K => ({ records: 0, props: new Set(), fresh: new Set(), prior: 0, traced: new Set(), found: new Set(), sent: new Set(), texted: new Set(),
  delivered: new Set(), failed: new Set(), replied: new Set(), interested: new Set(), leads: new Set(), wrong: new Set(), optout: new Set() });

export default async function CityTracker() {
  const [munis, files, recs, firstPull, traced, batchRows, results] = await Promise.all([
    select("municipalities", { source_id: "not.is.null", select: "muni_id,name" }),
    select("muni_files", { list_id: "not.is.null", select: "file_id,muni_id,list_id,period_month,row_count", order: "period_month.asc" }),
    select("muni_records", { select: "file_id,address_norm" }),
    select("muni_property_pull", { select: "muni_id,address_norm,pull_id" }).catch(() => []),
    select("skip_results", { select: "muni_id,address_norm,hit" }),
    select("texting_batch_rows", { select: "muni_id,address_norm,pull_id" }).catch(() => []),
    select("city_texting_results", {}).catch(() => [])]);
  const name = new Map(munis.map((m: any) => [m.muni_id, m.name]));
  const fileOf = new Map(files.map((f: any) => [f.file_id, f]));
  const pullOf = new Map(firstPull.map((p: any) => [`${p.muni_id}|${p.address_norm}`, p.pull_id]));
  const blocks = new Map<string, { all: K; pulls: Map<string, K & { period: string }> }>();
  const B = (muni: string) => { if (!blocks.has(muni)) blocks.set(muni, { all: blank(), pulls: new Map() }); return blocks.get(muni)!; };
  const P = (muni: string, list: string, period = "") => { const b = B(muni); if (!b.pulls.has(list)) b.pulls.set(list, { ...blank(), period }); const p = b.pulls.get(list)!; if (period && !p.period) p.period = period; return p; };

  // pull side
  for (const f of files) { const p = P(f.muni_id, f.list_id, f.period_month); p.records += f.row_count || 0; B(f.muni_id).all.records += f.row_count || 0; }
  for (const r of recs) { const f: any = fileOf.get(r.file_id); if (!f) continue; P(f.muni_id, f.list_id).props.add(r.address_norm); B(f.muni_id).all.props.add(r.address_norm); }
  for (const b of Array.from(blocks.values())) {
    const seen = new Set<string>();
    for (const [, p] of Array.from(b.pulls.entries()).sort((x, y) => x[1].period.localeCompare(y[1].period) || x[0].localeCompare(y[0]))) {
      p.prior = seen.size; p.props.forEach((a) => { if (!seen.has(a)) p.fresh.add(a); }); p.props.forEach((a) => seen.add(a));
    }
    b.all.fresh = new Set(b.all.props);
  }
  // trace side (a property counts under the first pull it appeared in)
  const at = (muni: string, a: string) => { const l = pullOf.get(`${muni}|${a}`); return l ? [B(muni).all, P(muni, l)] : [B(muni).all]; };
  for (const t of traced) { if (!blocks.has(t.muni_id)) continue; for (const k of at(t.muni_id, t.address_norm)) { k.traced.add(t.address_norm); if (t.hit) k.found.add(t.address_norm); } }
  // texting side
  for (const s of batchRows) for (const k of [B(s.muni_id).all, ...(s.pull_id ? [P(s.muni_id, s.pull_id)] : [])]) k.sent.add(s.address_norm);
  for (const r of results) {
    const ks = [B(r.muni_id).all, ...(r.pull_id ? [P(r.muni_id, r.pull_id)] : [])], ev: string[] = r.events || [], a = r.address_norm;
    for (const k of ks) {
      if (r.texted) k.texted.add(a); if (r.delivered) k.delivered.add(a); if (r.failed && !r.delivered) k.failed.add(a);
      if (r.replied || ev.includes("replied")) k.replied.add(a); if (ev.includes("interested")) k.interested.add(a); if (ev.includes("qualified")) k.leads.add(a);
      if (ev.includes("wrong_number")) k.wrong.add(a); if (ev.includes("opt_out")) k.optout.add(a);
    }
  }

  const row = (label: any, k: K, top = false, growth?: string, key = "all") => <tr key={key} style={top ? { fontWeight: 700, background: "var(--soft, #f6f6f6)" } : {}}>
    <td>{label}</td><td>{n(k.records)}</td><td>{n(k.props.size)}</td><td>{top ? "" : n(k.fresh.size)}</td><td>{growth ?? ""}</td>
    <td>{n(k.traced.size)}</td><td>{n(k.found.size)} <span className="muted">{pct(k.found.size, k.traced.size)}</span></td><td><b>{n(k.sent.size)}</b></td>
    <td>{n(k.texted.size)}</td><td>{n(k.delivered.size)} <span className="muted">{pct(k.delivered.size, k.texted.size)}</span></td><td>{n(k.failed.size)}</td>
    <td>{n(k.replied.size)} <span className="muted">{pct(k.replied.size, k.texted.size)}</span></td><td>{n(k.interested.size)}</td><td><b>{n(k.leads.size)}</b></td>
    <td>{n(k.wrong.size)} <span className="muted">{pct(k.wrong.size, k.texted.size)}</span></td><td>{n(k.optout.size)}</td></tr>;
  const order = Array.from(blocks.entries()).sort((x, y) => y[1].all.sent.size - x[1].all.sent.size || y[1].all.props.size - x[1].all.props.size);

  return (<>
    <h2>Cities</h2>
    <p className="sub">One block per city: the first row is the city all-time, then one row per pull (list ID). Growth = new properties ÷ the city's properties before that pull.
      Texting results count only the phones we sent, from the day the list went out. A property counts under the first pull it appeared in.</p>
    <div className="tablewrap"><table><thead><tr><th>City · pull</th><th>Records</th><th>Unique properties</th><th>New</th><th>Growth</th><th>Owner traced</th><th>Owner found</th>
      <th>Sent to texting</th><th>Texted</th><th>Delivered</th><th>Failed</th><th>Replied</th><th>Interested</th><th>Leads</th><th>Wrong #</th><th>Opt outs</th></tr></thead>
      {order.map(([muni, b]) => <tbody key={muni}>
        {row(<>{name.get(muni) || muni} <span className="muted">all-time</span></>, b.all, true)}
        {Array.from(b.pulls.entries()).sort((x, y) => y[1].period.localeCompare(x[1].period)).map(([list, p]) =>
          row(<span style={{ paddingLeft: 14 }}><span className="lid">{list}</span> <span className="muted">{p.period ? ym(p.period) : ""}</span></span>, p, false,
            p.prior ? `+${Math.round((p.fresh.size / p.prior) * 100)}%` : "first list", list))}
      </tbody>)}
      {!order.length && <tbody><tr><td colSpan={16} className="muted">No city lists yet.</td></tr></tbody>}
    </table></div>
  </>);
}
