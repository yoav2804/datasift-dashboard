import Nav from "../../nav";
import { select } from "@/lib/sb";
import { cityStates, rules } from "@/lib/cities/followup";
import { Act, Draft, Profile, Pull, Upload, CopyRequest } from "../ui";
import { requestText } from "@/lib/cities/pulls";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Cities: building a permanent data source and a profile for every municipality.
// Mail comes in automatically (Apps Script in Gmail, every 15 min). This page is the work queue:
// decisions that cost money, new replies, follow-ups to approve, cities to call, records to process, and the city tracker.
const n = (v: any) => (v ?? 0).toLocaleString();
const day = (s?: string) => (s ? new Date(s).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "–");
const gmail = (t: string) => `https://mail.google.com/mail/u/0/#all/${t}`;
const MKT: Record<string, string> = { "29189": "St. Louis County", "29183": "St. Charles", "29510": "St. Louis City" };
const KIND: Record<string, [string, string]> = { records: ["Records", "ok"], fee_quote: ["Fee / cost", "warn"], denial: ["No records", "warn"], portal_required: ["Use their portal", "warn"],
  reply: ["Reply", ""], bounce: ["Bounced", "warn"], portal_confirmed: ["Portal receipt", ""], auto_reply: ["Auto-reply", ""] };
const DECISION: Record<string, string> = { open: "Profile open", auto: "Free: pull every month", needs_approval: "Needs your OK ($)", approved: "Approved (paid)", declined: "Declined", red_line: "Below red line" };

function tierOf(m: any, st: any) {
  if (m.decision === "red_line" || m.decision === "declined") return "red";
  if (m.decision === "approved") return "paid";
  if (m.profile_tier) return m.profile_tier;
  if (m.decision === "needs_approval" || (m.cost_monthly ?? 0) > 0) return "paid_decide";
  if (m.cost_monthly === 0 || m.decision === "auto" || st.state === "records") return (m.turnaround_days ?? 99) <= 3 ? "top" : "free_slow";
  return st.firstOut ? "no_answer" : "none";
}
const uniq = (rows: any[], key = (r: any) => `${r.muni_id}|${r.address_norm}`) => { const c = new Map<string, Set<string>>(); for (const r of rows) { const s = c.get(r.muni_id) || new Set(); s.add(key(r)); c.set(r.muni_id, s); } return (id: string) => c.get(id)?.size || 0; };

const TIER: Record<string, string> = { top: "⭐ Top · free + data", free_slow: "Free · small/slow", paid: "Paid · approved", paid_decide: "💲 Your decision", waiting_quote: "⏳ Waiting for them",
  portal: "🔗 Portal only", no_bulk: "No bulk list", no_answer: "No answer yet", red: "Red line", none: "Not contacted" };
const ORDER = ["top", "free_slow", "paid", "paid_decide", "waiting_quote", "portal", "no_answer", "no_bulk", "red"];
const iso = (d: Date) => d.toISOString().slice(0, 10);
const daysFrom = (s?: string | null) => (s ? Math.round((Date.now() - new Date(s).getTime()) / 864e5) : null);
const fmt = (d: string) => new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

export default async function Cities() {
  const [states, R, zips, pst, qual, matched, queue, traced, textable, files, pulls] = await Promise.all([cityStates(), rules(), select("zip_priorities", { select: "zip,deals_6mo" }),
    select("muni_property_status", { select: "muni_id,address_norm" }), select("muni_qualifying", { select: "muni_id,address_norm" }), select("muni_matched", { select: "muni_id,address_norm" }),
    select("muni_skip_queue", { select: "muni_id,address_norm" }), select("skip_results", { select: "muni_id,address_norm" }), select("skip_textable", { select: "muni_id,address_norm" }),
    select("muni_files", { select: "muni_id,period_month,row_count,received_at,list_id", order: "period_month.asc" }), select("muni_pulls", { order: "period_from.desc" })]);
  const P = { all: uniq(pst), qual: uniq(qual), matched: uniq(matched), queue: uniq(queue), traced: uniq(traced), textable: uniq(textable) };
  const dataCities = Array.from(new Set(files.map((f: any) => f.muni_id))).map((id) => states.find((s) => s.m.muni_id === id)).filter(Boolean) as any[];
  const zipDeals = new Map<string, number>(zips.map((z: any) => [String(z.zip), Number(z.deals_6mo) || 0]));
  const weight = (m: any) => (m.zips || []).reduce((s: number, z: string) => s + (zipDeals.get(z) || 0), 0);
  const decide = states.filter((s) => s.m.decision === "needs_approval");
  const unread = states.filter((s) => s.unread.length);
  const drafts = states.flatMap((s) => s.pendingOutbox.filter((o: any) => o.status === "draft").map((o: any) => ({ s, o })));
  const queued = states.flatMap((s) => s.pendingOutbox.filter((o: any) => o.status === "approved").map((o: any) => ({ s, o })));
  const call = states.filter((s) => s.state === "call");
  const lastSync = states.flatMap((s) => s.ms.map((x: any) => x.at)).sort().pop();
  const today = iso(new Date());
  const now = new Date(); const lastMonthEnd = iso(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0)));
  const lastMonthStart = lastMonthEnd.slice(0, 8) + "01";

  // the machine: one row per city we work with
  const rows = states.filter((s) => s.m.profile_tier || s.m.source_id).map((s) => {
    const m = s.m, tier = tierOf(m, s), ps = pulls.filter((p: any) => p.muni_id === m.muni_id);
    const open = ps.find((p: any) => p.status === "requested");
    const got = ps.filter((p: any) => ["received", "nothing"].includes(p.status));
    const lastTo = ps.map((p: any) => p.period_to).filter(Boolean).sort().pop();
    const from = lastTo ? iso(new Date(new Date(lastTo + "T12:00:00Z").getTime() + 864e5)) : (m.backfill_from || lastMonthStart);
    const free = ["top", "free_slow", "paid"].includes(tier);
    const next = free ? (m.next_pull_at || today) : null;
    const inDays = next ? Math.round((new Date(next + "T12:00:00Z").getTime() - Date.now()) / 864e5) : null;
    const portal = !!m.portal_url && ["portal", "web_form", "website"].includes(m.channel || "");
    const draft = s.pendingOutbox.find((o: any) => o.kind === "pull_request");
    return { s, m, tier, ps, open, got, draft, from: from > lastMonthEnd ? lastMonthStart : from, to: lastMonthEnd, next, inDays, portal, free };
  }).sort((a, b) => ORDER.indexOf(a.tier) - ORDER.indexOf(b.tier) || (a.inDays ?? 999) - (b.inDays ?? 999) || weight(b.m) - weight(a.m));

  const duePull = rows.filter((r) => r.free && !r.open && ((r.inDays ?? 0) <= 0 || r.draft));
  const ready = rows.filter((r) => r.open?.ready_at);   // the portal emailed that the files are released
  const portalCheck = rows.filter((r) => r.portal && (r.open || ["portal", "top", "waiting_quote"].includes(r.tier)) && (daysFrom(r.m.portal_checked_at) ?? 99) >= 3);
  const waitingOpen = rows.filter((r) => r.open && (daysFrom(r.open.requested_at) ?? 0) >= 5);
  const withRecords = rows.filter((r) => r.got.some((p: any) => p.status === "received"));
  const tierCount = (t: string) => rows.filter((r) => r.tier === t).length;

  const channel = (r: any) => r.portal
    ? <div><a className="portal" href={r.m.portal_url} target="_blank">🔗 {r.m.channel === "website" ? "Open website" : "Open portal"}</a>
        <div className="muted">{r.m.portal_checked_at ? `checked ${daysFrom(r.m.portal_checked_at)} d ago` : "never checked"}</div></div>
    : r.m.email_to ? <div style={{ fontSize: 13 }}>📧 {String(r.m.email_to).split(/[,;]/)[0]}</div> : <span className="muted">?</span>;
  const nextCell = (r: any) => {
    if (r.open) { const d = daysFrom(r.open.requested_at) ?? 0; return <span className={d >= 10 ? "due" : d >= 5 ? "soon" : ""}>asked {d} d ago<div className="muted">{fmt(r.open.period_from)} – {fmt(r.open.period_to)}</div></span>; }
    if (!r.next) return <span className="muted">–</span>;
    return r.inDays! <= 0 ? <span className="due">due {r.inDays === 0 ? "today" : `${-r.inDays!} d ago`}</span> : <span className={r.inDays! <= 7 ? "soon" : "okd"}>in {r.inDays} d<div className="muted">{fmt(r.next)}</div></span>;
  };

  return (<main><Nav on="Cities" />
    <h1>Cities</h1>
    <p className="sub">Every city we work with, its channel (email or portal), its cycle and every pull it sent us. City mail is read from Gmail every 15 minutes
      ({lastSync ? `latest city mail ${day(lastSync)}` : <a href="/cities/setup">connect Gmail first</a>}). Nothing is sent or paid without your OK.</p>

    <div className="grid">
      <div className="stat c1"><div className="big">{tierCount("top") + tierCount("free_slow")}</div><div className="muted">free sources</div></div>
      <div className="stat c1"><div className="big">{withRecords.length}</div><div className="muted">cities that sent records</div></div>
      <div className="stat c4"><div className="big">{duePull.length}</div><div className="muted">pulls due now</div></div>
      <div className="stat c5"><div className="big">{portalCheck.length}</div><div className="muted">portals to check</div></div>
      <div className="stat c2"><div className="big">{decide.length}</div><div className="muted">need your decision ($)</div></div>
      <div className="stat c3"><div className="big">{tierCount("waiting_quote") + tierCount("no_answer")}</div><div className="muted">waiting for the city</div></div>
    </div>

    <h2 className="sec red">Today</h2>
    {ready.length > 0 && <div className="band red"><h3>📬 Files are ready: download and upload ({ready.length})</h3><ul>
      {ready.map((r) => { const ref = r.open.portal_ref; const req = ref && r.m.portal_url ? `${String(r.m.portal_url).replace(/\/$/, "")}/requests/${ref}` : r.m.portal_url;
        return <li key={r.m.muni_id}><b>{r.m.name}</b> <span className="lid">{r.open.list_id}</span> · released {fmt(String(r.open.ready_at).slice(0, 10))}
          {(r.open.download_urls || []).map((u: string, i: number) => <span key={u}> · <a href={u} target="_blank">⬇ file {i + 1}</a></span>)}
          {req && <span> · <a href={req} target="_blank">open request {ref ? "#" + ref : ""}</a></span>} · <Upload m={r.m} label="⬆ Upload it here" /></li>; })}</ul>
      <p className="muted">Download links in the email work for a month; after that, sign in on the request page.</p></div>}
    {duePull.length > 0 && <div className="band red"><h3>📥 Pulls due ({duePull.length})</h3><ul>
      {duePull.map((r) => <li key={r.m.muni_id}><b>{r.m.name}</b> · {r.portal && r.m.channel !== "website" ? (() => { const t = requestText(r.m, r.from, r.to, !r.got.length, r.got.map((p: any) => p.period_from).filter((d: string) => d >= r.from && d <= r.to)); return <CopyRequest subject={t.subject} body={t.body} url={r.m.portal_url} />; })() : r.portal ? <a href={r.m.portal_url} target="_blank">download from their website</a> : r.draft ? <a href="#followups">request written: approve it below</a> : "send the request email"} for {fmt(r.draft?.period_from || r.from)} – {fmt(r.draft?.period_to || r.to)}
        <span className="muted"> · {r.m.next_step}</span></li>)}</ul></div>}
    {portalCheck.length > 0 && <div className="band purple"><h3>🔗 Log in and check ({portalCheck.length})</h3><ul>
      {portalCheck.map((r) => <li key={r.m.muni_id}><a href={r.m.portal_url} target="_blank"><b>{r.m.name}</b></a> <span className="muted">{r.m.portal_checked_at ? `last checked ${daysFrom(r.m.portal_checked_at)} days ago` : "never checked"} · {r.m.next_step}</span></li>)}</ul></div>}
    {(decide.length > 0 || drafts.length > 0 || unread.length > 0) && <div className="band amber"><h3>✋ Waiting for you</h3><ul>
      {decide.length > 0 && <li><a href="#money">{decide.length} cities asking for money</a></li>}
      {drafts.length > 0 && <li><a href="#followups">{drafts.length} emails to approve (monthly requests and follow-ups)</a></li>}
      {unread.length > 0 && <li><a href="#replies">{unread.length} cities with new replies</a></li>}</ul></div>}
    {waitingOpen.length > 0 && <div className="band blue"><h3>⏳ Asked, no data yet</h3><ul>
      {waitingOpen.map((r) => <li key={r.m.muni_id}><b>{r.m.name}</b> <span className="muted">asked {daysFrom(r.open.requested_at)} days ago</span></li>)}</ul></div>}

    <h2 className="sec wide">All cities: channel, cycle, pulls</h2>
    <p className="sub">Sorted by tier. "✉️ Requested" logs that the request went out (email sent or portal form submitted) for the period shown; "✅ Received" closes it, counts the records and sets the next pull from the city's cycle.
      Every pull is its own list ID, and that ID follows the properties into texting and the Tracker.</p>
    <div className="tablewrap"><table><thead><tr><th>City</th><th>Tier</th><th>Channel</th><th>Cost</th><th>Cycle</th><th>Next pull</th><th>Pulls received</th><th>What they said · next step</th><th></th></tr></thead><tbody>
      {rows.map((r) => <tr key={r.m.muni_id} className={`r-${r.tier}`}>
        <td><b>{r.m.name}</b><div className="muted">{MKT[r.m.county_fips]}</div>{r.m.source_id && <span className="lid">{r.m.source_id}</span>}</td>
        <td><span className={`t t-${r.tier}`}>{TIER[r.tier] || r.tier}</span></td>
        <td>{channel(r)}</td>
        <td>{r.m.cost_monthly == null ? <span className="muted" title={r.m.cost_note || ""}>{r.m.cost_basis === "per_hour" ? "hourly" : "?"}</span> : r.m.cost_monthly === 0 ? <b className="okd">free</b> : <b>${n(r.m.cost_monthly)}</b>}</td>
        <td>{r.free ? `${r.m.cadence_days} d` : <span className="muted">–</span>}</td>
        <td>{nextCell(r)}</td>
        <td>{r.got.length ? r.got.map((p: any) => <div key={p.list_id}><span className="lid">{p.list_id}</span> <span className="muted">{p.records ?? "?"}</span></div>) : <span className="muted">none yet</span>}</td>
        <td style={{ maxWidth: 360, fontSize: 13 }}>{r.m.answer_summary}{r.m.next_step ? <div style={{ marginTop: 4 }}><b>Next:</b> {r.m.next_step}</div> : null}
          {r.m.open_questions?.length ? <div className="muted">❓ {r.m.open_questions.join(" · ")}</div> : null}</td>
        <td style={{ minWidth: 150 }}>{r.draft && <div style={{ marginBottom: 6 }}><a href="#followups" className="t t-paid_decide">✋ request draft waiting</a></div>}{(r.free || r.portal || r.open) && !r.draft && <Pull m={r.m} from={r.from} to={r.to} open={!!r.open} />}<div style={{ marginTop: 6 }}><Profile m={r.m} /></div></td></tr>)}
    </tbody></table></div>

    <h2 className="sec">Pull log (every list ID)</h2>
    <div className="tablewrap"><table><thead><tr><th>List ID</th><th>City</th><th>Period</th><th>Channel</th><th>Requested</th><th>Received</th><th>Records</th><th>Status</th></tr></thead><tbody>
      {pulls.map((p: any) => { const c = states.find((s) => s.m.muni_id === p.muni_id); return <tr key={p.list_id}><td><span className="lid">{p.list_id}</span></td><td>{c?.m.name}</td>
        <td>{p.period_from ? `${fmt(p.period_from)} – ${fmt(p.period_to)}` : "–"}</td><td>{p.channel}</td><td>{day(p.requested_at)}</td><td>{day(p.received_at)}</td><td>{p.records ?? "–"}</td>
        <td><span className={`t ${p.status === "received" ? "t-top" : p.status === "requested" ? "t-waiting_quote" : "t-no_bulk"}`}>{p.status}</span></td></tr>; })}
    </tbody></table></div>

    <h2 className="sec">Properties from city records</h2>
    <p className="sub">Unique addresses per city after merging every file. "In DataSift already" = the same address is already in our property base (not traced again). Texting uses the owner's mobiles (DNC kept); only litigators and landlines are left out.</p>
    <div className="tablewrap"><table><thead><tr><th>City</th><th>Lists</th><th>Unique addresses</th><th>Qualify</th><th>In DataSift already</th><th>New, need owner trace</th><th>Traced</th><th>Ready to text</th></tr></thead><tbody>
      {dataCities.map((s) => { const id = s.m.muni_id; const fs = files.filter((f: any) => f.muni_id === id); return <tr key={id}>
        <td><b>{s.m.name}</b></td><td>{fs.map((f: any) => <span key={f.period_month} className="lid" style={{ marginRight: 4 }}>{f.list_id || f.period_month}</span>)}</td>
        <td>{n(P.all(id))}</td><td>{n(P.qual(id))}</td><td>{n(P.matched(id))}</td><td><b>{n(P.queue(id))}</b></td><td>{n(P.traced(id))}</td><td><b>{n(P.textable(id))}</b></td></tr>; })}
      <tr><td><b>Total</b></td><td></td>{(["all", "qual", "matched", "queue", "traced", "textable"] as const).map((k) => <td key={k}><b>{n(dataCities.reduce((t, s) => t + P[k](s.m.muni_id), 0))}</b></td>)}</tr>
    </tbody></table></div>
    <p className="sub"><a href="/skip-trace">Owner trace and texting →</a></p>

    <h2 className="sec amber" id="money">💲 Your decision: cities asking for money</h2>
    {decide.length === 0 ? <p className="muted">Nothing waiting.</p> :
    <div className="tablewrap"><table><thead><tr><th>City</th><th>Per request</th><th>Time</th><th>What they said</th><th>Deals in ZIPs (6 mo)</th><th></th></tr></thead><tbody>
      {decide.map((s) => { const q = s.ms.filter((x: any) => x.kind === "fee_quote").pop(); return <tr key={s.m.muni_id}>
        <td><b>{s.m.name}</b><div className="muted">{MKT[s.m.county_fips]}</div></td>
        <td>{s.m.cost_monthly != null ? `$${n(s.m.cost_monthly)}` : "?"}</td><td>{s.m.turnaround_days ? `${s.m.turnaround_days} days` : "?"}{s.m.staff_hours ? ` · ${s.m.staff_hours} h` : ""}</td>
        <td style={{ maxWidth: 420 }}>{s.m.cost_note || <span className="muted">{(q?.extracted?.days_text || "")}</span>}{s.m.pay_method ? <div className="muted">Pay: {s.m.pay_method}</div> : null}{s.m.open_questions?.length ? <div className="muted">Unknown: {s.m.open_questions.join(" · ")}</div> : null} {q && <a href={gmail(q.thread_id)} target="_blank">open mail</a>}</td>
        <td>{n(weight(s.m))}</td>
        <td style={{ whiteSpace: "nowrap" }}><Act label="Approve" primary body={{ action: "profile", muni_id: s.m.muni_id, values: { decision: "approved" } }} confirm={`Approve paying ${s.m.name}? Nothing is paid automatically; this marks the city as approved.`} />
          <Act label="Red line" body={{ action: "profile", muni_id: s.m.muni_id, values: { decision: "red_line" } }} /></td></tr>; })}
    </tbody></table></div>}

    <h2 className="sec blue" id="replies">New replies to read</h2>
    {unread.length === 0 ? <p className="muted">Nothing new.</p> :
    <div className="tablewrap"><table><thead><tr><th>City</th><th>What came in</th><th>Picked up automatically</th><th>Profile</th><th></th></tr></thead><tbody>
      {unread.map((s) => <tr key={s.m.muni_id}>
        <td><b>{s.m.name}</b><div className="muted">waited {s.waitedDays ?? "–"} days</div></td>
        <td style={{ maxWidth: 420 }}>{s.unread.map((x: any) => <div key={x.gmail_id} style={{ marginBottom: 6 }}>
          <span className={`tag ${KIND[x.kind]?.[1] || ""}`}>{KIND[x.kind]?.[0] || x.kind}</span> <span className="muted">{day(x.at)}</span> <a href={gmail(x.thread_id)} target="_blank">{x.subject}</a>
          {x.attachments?.length ? <div className="muted">📎 {x.attachments.map((a: any) => a.name).join(", ")}</div> : null}</div>)}</td>
        <td className="muted" style={{ fontSize: 13 }}>{s.unread.map((x: any) => [x.extracted?.amounts && `$${x.extracted.amounts.join(", $")}`, x.extracted?.days_text, x.extracted?.hours && `${x.extracted.hours} h`, x.extracted?.request_no].filter(Boolean).join(" · ")).filter(Boolean).join(" / ") || "–"}</td>
        <td style={{ minWidth: 260 }}><Profile m={s.m} /></td>
        <td><Act label="Done" body={{ action: "handled", muni_id: s.m.muni_id }} /></td></tr>)}
    </tbody></table></div>}

    <h2 className="sec purple" id="followups">Emails to approve: monthly requests and follow-ups</h2>
    <p className="sub"><b>Request</b> = the city's pull is due, so the system wrote the Sunshine request for the period since its last pull. <b>Follow-up</b> = a city that hasn't answered after {R.after_days} days. Gmail sends within 15 minutes of approval, and a sent request opens the pull (list ID) by itself.
      <Act label="Check for due requests now" body={{ action: "queue_pulls" }} />
      Automatic sending is <b>{R.auto_send ? "on" : "off"}</b> {R.auto_send ? <Act label="Turn off" body={{ action: "auto_send", on: false }} /> : <Act label="Turn on (send without asking)" body={{ action: "auto_send", on: true }} confirm="From now on, follow-ups will be sent without asking you each time. OK?" />}
      {drafts.length > 1 && <Act label={`Approve all ${drafts.length}`} primary body={{ action: "approve_all" }} confirm={`Send ${drafts.length} emails to the cities?`} />}</p>
    {drafts.length === 0 ? <p className="muted">Nothing to approve.{queued.length ? ` ${queued.length} approved, waiting for Gmail to send.` : ""}</p> :
    <div className="tablewrap"><table><thead><tr><th>City</th><th>To</th><th>Type</th><th>Message</th></tr></thead><tbody>
      {drafts.map(({ s, o }) => <tr key={o.id}><td><b>{s.m.name}</b></td><td className="muted" style={{ fontSize: 13, maxWidth: 220 }}>{o.to_addrs}</td><td>{o.kind === "pull_request" ? <span className="t t-top">Request{o.period_from ? ` · ${fmt(o.period_from)} – ${fmt(o.period_to)}` : ""}</span> : <span className="t t-no_answer">Follow-up · waited {s.waitedDays} d</span>}</td>
        <td style={{ minWidth: 420 }}><Draft id={o.id} body={o.body} /></td></tr>)}
    </tbody></table></div>}

    <h2 className="sec red">Call these cities</h2>
    {call.length === 0 ? <p className="muted">Nobody to call yet.</p> :
    <div className="tablewrap"><table><thead><tr><th>City</th><th>Who to call</th><th>Waited</th><th>What to say</th></tr></thead><tbody>
      {call.map((s) => <tr key={s.m.muni_id}><td><b>{s.m.name}</b><div className="muted">{MKT[s.m.county_fips]}</div></td>
        <td>{s.m.phone ? <a href={`tel:${s.m.phone}`}>{s.m.phone}</a> : <span className="muted">no phone yet: add it in the profile</span>}<div className="muted">{s.m.contact_name || (s.firstOut?.to_addrs ?? "")}</div></td>
        <td>{s.waitedDays} days, {s.fus} follow-up{s.fus === 1 ? "" : "s"}</td>
        <td style={{ maxWidth: 460, fontSize: 14 }}>"Hi, this is John from TJ Capital. I emailed on {day(s.firstOut.at)} asking for {s.m.name}'s code-enforcement / vacant-property records under the Sunshine Law.
          Who handles that, and is there a report you already keep that you could send monthly?"<div style={{ marginTop: 6 }}><Profile m={s.m} /></div></td></tr>)}
    </tbody></table></div>}

    <p className="muted" style={{ marginTop: 24 }}><a href="/cities/setup">Gmail connection & settings</a></p>
  </main>);
}
