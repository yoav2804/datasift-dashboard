import Nav from "../nav";
import { select } from "@/lib/sb";
import { requestText } from "@/lib/cities/pulls";
import { waiting } from "@/lib/texting";
import { pickQueue, CREDITS_PER_HIT } from "@/lib/skiptrace";
import { Upload, CopyRequest, Requested, Pull } from "./ui";
import RunButtons from "../skip-trace/run";
import { SendToTexting } from "../skip-trace/ui";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Cities, rebuilt one city at a time (2026-12-02). Only onboarded cities show here; every other city keeps its data and
// comes back once it has its own rules. City data never waits for the Sunday pull calendar: when a list arrives it is
// processed and goes straight to texting as fresh data (CSV, one row per property).
//   A = free, the system pulls it itself · B = free, someone downloads / requests it · C = paid (link + estimate)
const n = (v: any) => (v ?? 0).toLocaleString();
const iso = (d: Date) => d.toISOString().slice(0, 10);
const day = (s: string, k: number) => iso(new Date(new Date(s + "T12:00:00Z").getTime() + k * 864e5));
const fmt = (s?: string | null) => s ? new Date(String(s).slice(0, 10) + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : "–";
const monthName = (s: string) => new Date(s.slice(0, 7) + "-15T12:00:00Z").toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
const daysSince = (s?: string | null) => s ? Math.floor((Date.now() - new Date(s).getTime()) / 864e5) : null;
const GROUP = (m: any) => m.decision === "approved" || /paid/.test(m.profile_tier || "") ? "C" : m.channel === "website" && m.muni_id !== "stl-overland" ? "A" : "B";
const HOW: Record<string, string> = { website: "From the city website", portal: "Request on the city portal", email: "Request by email", web_form: "City web form" };
const every = (d?: number | null) => !d ? "once a month" : d <= 31 ? "once a month" : d <= 62 ? "every 2 months" : d <= 93 ? "every 3 months" : `every ${d} days`;
// What a city's lists are (John, 2026-12-07): the record types we actually received from it, then what the city keeps.
const PRETTY = (t: string) => t.replace(/_/g, " ").replace(/^311$/, "311 requests").replace(/^./, (c) => c.toUpperCase());
const keeps = (m: any) => (m.data_types || []).map(PRETTY).join(" · ");
function received(rows: any[]) {
  const c = rows.filter((r) => r.is_condemned).length, cit = rows.filter((r) => !r.is_condemned && r.has_citation).length, open = rows.length - c - cit;
  return [c && `Condemned ${n(c)}`, cit && `Citations ${n(cit)}`, open && `Open violations ${n(open)}`].filter(Boolean).join(" · ");
}
const GROUP_NAME: Record<string, string> = { A: "Free · the system pulls it", B: "Free · we request or download it", C: "Paid" };

// Which days since the start date are not covered by any list (received, requested or empty)? Those are the next request.
function gaps(pulls: any[], start: string, end: string) {
  const cov = pulls.filter((p) => ["received", "requested", "nothing"].includes(p.status) && p.period_from && p.period_to)
    .map((p) => [p.period_from, p.period_to] as [string, string]).sort((a, b) => a[0].localeCompare(b[0]));
  const out: [string, string][] = []; let cur = start;
  for (const [a, b] of cov) { if (b < cur) continue; if (a > cur) out.push([cur, day(a, -1) < end ? day(a, -1) : end]); if (day(b, 1) > cur) cur = day(b, 1); if (cur > end) break; }
  if (cur <= end) out.push([cur, end]);
  return out.filter(([a, b]) => a <= b);
}

async function City({ m }: { m: any }) {
  const today = new Date();
  const lastMonthEnd = iso(new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 0)));
  const [pulls, growth, ready, q, quals, matched, traced] = await Promise.all([
    select("muni_pulls", { muni_id: `eq.${m.muni_id}`, order: "period_from.asc" }),
    select("muni_batch_growth", { muni_id: `eq.${m.muni_id}` }),
    waiting(m.muni_id),
    pickQueue(m.muni_id, 100),
    select("muni_qualifying", { muni_id: `eq.${m.muni_id}`, select: "address_norm" }),
    select("muni_matched", { muni_id: `eq.${m.muni_id}`, select: "address_norm" }),
    select("skip_results", { muni_id: `eq.${m.muni_id}`, select: "address_norm,hit" })]);
  const g = new Map(growth.map((x: any) => [x.list_id, x]));
  const start = m.backfill_from || pulls.map((p: any) => p.period_from).filter(Boolean).sort()[0] || day(lastMonthEnd, -29);
  const missing = gaps(pulls, start, lastMonthEnd);
  const open = pulls.filter((p: any) => p.status === "requested");
  const released = open.filter((p: any) => p.ready_at);
  const nextFirst = iso(new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 1)));
  const cover = missing.length ? [missing[0][0], missing[missing.length - 1][1]] : null;
  const have = cover ? pulls.filter((p: any) => p.status === "received" && p.period_from >= cover[0] && p.period_to <= cover[1]).map((p: any) => p.period_from.slice(0, 7) + "-01") : [];
  const req = cover ? requestText(m, cover[0], cover[1], !pulls.length, have) : null;
  // website cities: the month after the newest report we hold is expected ~5 weeks after it ends; older gaps can only be asked by email
  const lastHeld = pulls.filter((p: any) => p.status === "received").map((p: any) => p.period_from).sort().pop() || null;
  const nextMonth = lastHeld ? iso(new Date(Date.UTC(+lastHeld.slice(0, 4), +lastHeld.slice(5, 7), 1))) : null;
  const expected = nextMonth ? { month: nextMonth, by: day(iso(new Date(Date.UTC(+nextMonth.slice(0, 4), +nextMonth.slice(5, 7), 0))), 35) } : null;
  const expectedLate = !!expected && iso(today) > expected.by;
  const oldGaps = missing.filter(([x]) => !nextMonth || x < nextMonth);
  const gapReq = oldGaps.length ? requestText(m, oldGaps[0][0], oldGaps[oldGaps.length - 1][1], false, pulls.filter((p: any) => p.status === "received" && p.period_from >= oldGaps[0][0] && p.period_to <= oldGaps[oldGaps.length - 1][1]).map((p: any) => p.period_from.slice(0, 7) + "-01")) : null;
  const unique = new Set(quals.map((x: any) => x.address_norm)).size;
  const inDs = new Set(matched.map((x: any) => x.address_norm)).size;
  const phones = ready.rows.reduce((s, r) => s + r.phones.length, 0);

  return (<section className="card" style={{ marginBottom: 28 }}>
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", flexWrap: "wrap", gap: 8 }}>
      <h2 style={{ margin: 0 }}>{m.name} <span className="lid">{m.source_id}</span></h2>
      <span className="muted">{m.channel === "portal" ? "Portal request" : m.channel === "website" ? "City website" : "Email request"} · every {m.cadence_days || 30} days · {/free|no_charge/.test(m.cost_basis || "") ? "free" : m.cost_basis || "cost unknown"}
        {m.portal_url && <> · <a href={m.portal_url} target="_blank">open {m.channel === "website" ? "website" : "portal"} ↗</a></>}</span>
    </div>

    <details style={{ margin: "10px 0" }}><summary><b>Rules for this city</b> <span className="muted">({(m.playbook || []).length})</span></summary>
      <ol style={{ margin: "6px 0 0 18px" }}>{(m.playbook || []).map((t: string, i: number) => <li key={i}>{t}</li>)}</ol></details>

    {/* what needs doing now */}
    {m.channel === "website" ? <>
    <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(260px,1fr))" }}>
      <div className="stat">
        <div className="muted" style={{ marginTop: 0 }}>🌐 City website</div>
        <div style={{ marginTop: 6 }}>The system checks the page every day and loads a new report by itself.</div>
        <div className="muted">Newest report we have: <b>{lastHeld ? monthName(lastHeld) : "–"}</b></div>
        <div style={{ marginTop: 8, display: "flex", gap: 8, flexWrap: "wrap" }}><Pull m={m} from={lastMonthEnd} to={lastMonthEnd} open={false} website /><Upload m={m} /></div>
      </div>
      <div className="stat" style={expectedLate ? { borderColor: "#c0392b" } : {}}>
        <div className="muted" style={{ marginTop: 0 }}>📅 Next report</div>
        {expected ? <><div style={{ marginTop: 6 }}><b>{monthName(expected.month)}</b> · expected by {fmt(expected.by)}</div>
          <div className="muted">{expectedLate ? "⚠️ late: not on the website yet. Check the page, or ask by email." : "Not published yet. It loads by itself when it appears."}</div></> : <div className="muted">–</div>}
      </div>
      <div className="stat" style={oldGaps.length ? { borderColor: "#d68910" } : {}}>
        <div className="muted" style={{ marginTop: 0 }}>🕳 Missing months</div>
        {oldGaps.length ? <>{oldGaps.map(([x, y]) => <div key={x} style={{ marginTop: 6 }}><b>{fmt(x)} – {fmt(y)}</b> <span className="muted">· no longer on the website</span></div>)}
          {gapReq && <div style={{ marginTop: 8, display: "grid", gap: 6, justifyItems: "start" }}>
            <CopyRequest subject={gapReq.subject} body={gapReq.body} url={`mailto:${m.email_to || ""}?subject=${encodeURIComponent(gapReq.subject)}&body=${encodeURIComponent(gapReq.body)}`} label="✉️ Ask by email (opens your mail)" />
            <Requested muni={m.muni_id} from={oldGaps[0][0]} to={oldGaps[oldGaps.length - 1][1]} label="✉️ I sent it" /></div>}</>
          : <div className="muted" style={{ marginTop: 6 }}>None. Every month since {fmt(start)} is in.</div>}
      </div>
    </div>
    </> : <>
    <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(260px,1fr))" }}>
      <div className="stat" style={released.length ? { borderColor: "#c0392b" } : {}}>
        <div className="muted" style={{ marginTop: 0 }}>📬 Released by the city</div>
        {released.length ? released.map((p: any) => <div key={p.list_id} style={{ marginTop: 6 }}><b>{p.list_id}</b> {p.portal_ref && <>#{p.portal_ref}</>} · {fmt(p.ready_at)}
          {(p.download_urls || []).map((u: string, i: number) => <div key={u}><a href={u} target="_blank">⬇ download file {i + 1}</a></div>)}
          {p.portal_ref && m.portal_url && <div><a href={`${String(m.portal_url).replace(/\/$/, "")}/requests/${p.portal_ref}`} target="_blank">open request #{p.portal_ref} ↗</a></div>}
          <div style={{ marginTop: 6 }}><Upload m={m} label="⬆ Upload the file" /></div></div>)
          : <div className="muted">Nothing waiting. When the city's "document released" email arrives, it shows here with the link.</div>}
      </div>

      <div className="stat" style={open.length && !released.length ? { borderColor: "#d68910" } : {}}>
        <div className="muted" style={{ marginTop: 0 }}>⏳ Requests open</div>
        {open.length ? open.map((p: any) => { const t = iso(new Date());
          const due = p.due_by || null, late = due ? t > due : (daysSince(p.requested_at) ?? 0) > 14;
          return <div key={p.list_id} style={{ marginTop: 8 }}><b>{p.list_id}</b> {p.portal_ref && <>#{p.portal_ref}</>}
            <div className="muted">{fmt(p.period_from)} – {fmt(p.period_to)} · asked {fmt(p.requested_at)}</div>
            <div style={{ fontSize: 13 }}>{p.confirmed_at ? <>✅ submitted, confirmed by the portal {fmt(p.confirmed_at)}</> : <span className="muted">○ no submission email yet</span>}</div>
            {p.acknowledged_at && <div style={{ fontSize: 13 }}>✅ city received it {fmt(p.acknowledged_at)} · answer due by <b>{fmt(due)}</b></div>}
            {p.last_city_message && <div className="muted" style={{ fontSize: 12 }}>💬 {fmt(p.last_city_message_at)}: “{String(p.last_city_message).slice(0, 180)}”</div>}
            {late && <div style={{ fontSize: 13, color: "#c0392b" }}>⚠️ {due ? `past the date they gave (${fmt(due)})` : "no answer in 14 days"}: follow up on the portal</div>}
          </div>; })
          : <div className="muted">None.</div>}
      </div>

      <div className="stat" style={cover ? { borderColor: "var(--accent)" } : {}}>
        <div className="muted" style={{ marginTop: 0 }}>📅 Next request</div>
        {cover && req ? <>
          <div style={{ marginTop: 6 }}><b>Due now:</b> {fmt(cover[0])} – {fmt(cover[1])}</div>
          {missing.length > 1 && <div className="muted">Covers {missing.length} gaps: {missing.map(([a, b]) => `${fmt(a)} – ${fmt(b)}`).join(" · ")}</div>}
          <div style={{ marginTop: 8, display: "grid", gap: 6, justifyItems: "start" }}>
            {m.channel === "portal" ? <><CopyRequest subject={req.subject} body={req.body} url={m.portal_url} /><Requested muni={m.muni_id} from={cover[0]} to={cover[1]} /></>
              : <Pull m={m} from={cover[0]} to={cover[1]} open={false} />}
          </div></> : <div className="muted" style={{ marginTop: 6 }}>Everything through {fmt(lastMonthEnd)} is covered. Next request on {fmt(nextFirst)}.</div>}
      </div>
    </div>

    </>}
    {/* every list from this city, with growth against the earlier lists */}
    <h3 style={{ marginTop: 18 }}>Lists from {m.name} <span className="muted">· parent list: {m.name} · {keeps(m) || "code violations"}</span></h3>
    <div className="tablewrap"><table><thead><tr><th>List ID</th><th>Period</th><th>Request</th><th>Requested</th><th>Received</th><th>Records</th><th>Doors</th><th>New doors</th><th>Growth</th><th>Status</th></tr></thead><tbody>
      {pulls.length === 0 && <tr><td colSpan={10} className="muted">No lists yet.</td></tr>}
      {pulls.map((p: any) => { const x: any = g.get(p.list_id);
        return <tr key={p.list_id}><td><span className="lid">{p.list_id}</span></td><td>{fmt(p.period_from)} – {fmt(p.period_to)}</td><td>{p.portal_ref ? `#${p.portal_ref}` : "–"}</td>
          <td>{fmt(p.requested_at)}</td><td>{fmt(p.received_at)}</td><td>{p.records != null ? n(p.records) : "–"}</td>
          <td>{x ? n(x.doors) : "–"}</td><td>{x ? <b>{n(x.new_doors)}</b> : "–"}</td>
          <td>{x ? (x.prior_doors ? `+${Math.round((x.new_doors / x.prior_doors) * 100)}%` : "first list") : "–"}</td>
          <td>{p.status === "requested" ? (p.ready_at ? "📬 released" : "⏳ requested") : p.status === "received" ? "✅ received" : p.status}</td></tr>; })}
    </tbody></table></div>
    <p className="muted">Doors = unique addresses in the list. New doors = never in an earlier {m.name} list. Growth = new doors ÷ the city's unique doors before this list.</p>

    {/* from city records to texting */}
    <h3>To texting</h3>
    <div className="tablewrap"><table><thead><tr><th>Unique doors (open / cited / condemned)</th><th>Already in DataSift</th><th>Owner traced</th><th>Waiting for trace</th><th>Ready, not sent yet</th><th>Mobiles</th><th></th></tr></thead><tbody>
      <tr><td>{n(unique)}</td><td>{n(inDs)}</td><td>{n(new Set(traced.map((x: any) => x.address_norm)).size)} <span className="muted">· {n(new Set(traced.filter((x: any) => x.hit).map((x: any) => x.address_norm)).size)} owners found</span></td><td>{n(q.remaining)}</td><td><b>{n(ready.rows.length)}</b> {ready.rows.some((r) => r.ai_hot) && <span className="tag ai-A">{ready.rows.filter((r) => r.ai_hot).length} HOT</span>}</td><td>{n(phones)}</td>
        <td style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "flex-end" }}>
          {q.remaining > 0 && <RunButtons muni={m.muni_id} limit={Math.min(100, q.remaining)} maxCredits={Math.min(100, q.remaining) * CREDITS_PER_HIT} />}
          {ready.rows.length > 0 && <SendToTexting muni={m.muni_id} count={ready.rows.length} phones={phones} />}</td></tr>
    </tbody></table></div>
    <p className="muted">CSV: one row per property. Phone = primary mobile, Phone 2 / Phone 3 = alternates. DNC kept, litigators and landlines out.</p>
  </section>);
}

export default async function Cities() {
  const [on, parked, quals] = await Promise.all([
    select("municipalities", { onboarded: "eq.true", order: "name.asc" }),
    select("municipalities", { onboarded: "eq.false", select: "muni_id" }),
    select("muni_qualifying", { select: "muni_id,is_condemned,has_citation" })]);
  const groups = ["A", "B", "C"].map((k) => ({ k, cities: on.filter((m: any) => GROUP(m) === k) })).filter((x) => x.cities.length);
  return (<main><Nav on="Cities" />
    <h1>Cities</h1>
    <p className="sub">Distress lists straight from each city (code violations, citations, condemned, vacant and whatever else the city keeps). They never wait for the Sunday pull calendar: a list that arrives is processed and goes to texting as fresh data. Built one city at a time; each city has its own rules.</p>
    <h2>Every city list, one row each</h2>
    <div className="tablewrap"><table><thead><tr><th>City</th><th>List</th><th>How we pull it</th><th>How often</th><th>Next due</th><th>Last received</th><th>Where to pull</th></tr></thead><tbody>
      {on.map((m: any) => { const due = m.next_pull_at && String(m.next_pull_at) <= iso(new Date());
        return <tr key={m.muni_id}><td><b>{m.name}</b> <span className="lid">{m.source_id}</span></td><td>{received(quals.filter((q: any) => q.muni_id === m.muni_id)) || <span className="muted">no list yet</span>}
            {keeps(m) && <div className="muted" style={{ fontSize: 12 }}>They keep: {keeps(m)}</div>}</td>
          <td>{HOW[m.channel] || m.channel || "–"}{/paid/.test(m.profile_tier || "") ? " · paid" : ""}</td><td>{every(m.cadence_days)}</td>
          <td>{due ? <b style={{ color: "var(--bad, #b00)" }}>{fmt(m.next_pull_at)} · due</b> : fmt(m.next_pull_at)}</td><td>{fmt(m.last_received_at)}</td>
          <td>{m.portal_url ? <a href={m.portal_url} target="_blank">open page ↗</a> : m.email_to ? <span className="muted">email {String(m.email_to).split(",")[0]}</span> : "–"}</td></tr>; })}
    </tbody></table></div>
    {groups.map(({ k, cities }) => <div key={k}>
      <div className="week">{k} · {GROUP_NAME[k]} <span className="muted">({cities.length})</span></div>
      {cities.map((m: any) => <City key={m.muni_id} m={m} />)}
    </div>)}
    <p className="muted">{parked.length} other cities are parked while we rebuild: their records, lists and emails are kept and they come back one by one. <a href="/cities/archive">Old Cities page ↗</a></p>
  </main>);
}
