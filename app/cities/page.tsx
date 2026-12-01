import Nav from "../nav";
import { select } from "@/lib/sb";
import { cityStates, rules } from "@/lib/cities/followup";
import { Act, Draft, Profile } from "./ui";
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

export default async function Cities() {
  const [states, R, zips, pst, qual, matched, queue, traced, textable, files] = await Promise.all([cityStates(), rules(), select("zip_priorities", { select: "zip,deals_6mo" }),
    select("muni_property_status", { select: "muni_id,address_norm" }), select("muni_qualifying", { select: "muni_id,address_norm" }), select("muni_matched", { select: "muni_id,address_norm" }),
    select("muni_skip_queue", { select: "muni_id,address_norm" }), select("skip_results", { select: "muni_id,address_norm" }), select("skip_textable", { select: "muni_id,address_norm" }),
    select("muni_files", { select: "muni_id,period_month,row_count,received_at", order: "period_month.asc" })]);
  const P = { all: uniq(pst), qual: uniq(qual), matched: uniq(matched), queue: uniq(queue), traced: uniq(traced), textable: uniq(textable) };
  const dataCities = Array.from(new Set(files.map((f: any) => f.muni_id))).map((id) => states.find((s) => s.m.muni_id === id)).filter(Boolean) as any[];
  const readyToPull = states.filter((s) => ["top", "free_slow"].includes(tierOf(s.m, s)) && s.m.decision !== "red_line");
  const zipDeals = new Map<string, number>(zips.map((z: any) => [String(z.zip), Number(z.deals_6mo) || 0]));
  const weight = (m: any) => (m.zips || []).reduce((s: number, z: string) => s + (zipDeals.get(z) || 0), 0);
  const contacted = states.filter((s) => s.firstOut);
  const decide = states.filter((s) => s.m.decision === "needs_approval");
  const unread = states.filter((s) => s.unread.length);
  const drafts = states.flatMap((s) => s.pendingOutbox.filter((o: any) => o.status === "draft").map((o: any) => ({ s, o })));
  const queued = states.flatMap((s) => s.pendingOutbox.filter((o: any) => o.status === "approved").map((o: any) => ({ s, o })));
  const call = states.filter((s) => s.state === "call");
  const records = states.filter((s) => s.ms.some((x: any) => x.kind === "records"));
  const waiting = states.filter((s) => s.state === "waiting");
  const lastSync = states.flatMap((s) => s.ms.map((x: any) => x.at)).sort().pop();
  const tiers: [string, string, string][] = [["top", "Top: free and fast, real data", "Pull every 2 months (6 months back the first time)."], ["free_slow", "Free but slow or small", ""],
    ["paid", "Paid, approved by you", ""], ["paid_decide", "Costs money: your decision", "Nothing is paid without your OK."], ["waiting_quote", "Answered, waiting for their estimate or data", ""],
    ["portal", "Must use their portal or self-serve site", ""], ["no_bulk", "No bulk list (only per address / not kept)", "Candidates for the red line."],
    ["no_answer", "No answer yet", "Follow-up after 5 days, call after 10."], ["red", "Below the red line", "Too expensive or too slow. Pulled only if you decide to."]];
  return (<main><Nav on="Cities" />
    <h1>Cities</h1>
    <p className="sub">A permanent data source and a profile for every city. City mail is read automatically from Gmail every 15 minutes
      ({lastSync ? `latest city mail ${day(lastSync)}` : <a href="/cities/setup">connect Gmail first</a>}). A city that hasn't answered after {R.after_days} days gets one follow-up; still nothing after {R.call_after_days} days → call list.
      Anything that costs money waits for your OK.</p>

    <div className="grid">
      <div className="stat"><div className="big">{n(contacted.length)}</div><div className="muted">cities contacted</div></div>
      <div className="stat"><div className="big">{n(decide.length)}</div><div className="muted">need your decision ($)</div></div>
      <div className="stat"><div className="big">{n(unread.length)}</div><div className="muted">with new replies to read</div></div>
      <div className="stat"><div className="big">{n(drafts.length)}</div><div className="muted">follow-ups to approve</div></div>
      <div className="stat"><div className="big">{n(call.length)}</div><div className="muted">to call</div></div>
      <div className="stat"><div className="big">{n(waiting.length)}</div><div className="muted">waiting (inside {R.after_days} days)</div></div>
    </div>

    <h2>Properties from city records</h2>
    <p className="sub">Unique addresses per city after merging every file. "In DataSift already" = the same address is already in our property base (not traced again). Owner phones come only from the advanced owner trace; texting needs owner mobiles that are not on DNC.</p>
    <div className="tablewrap"><table><thead><tr><th>City</th><th>Months loaded</th><th>Unique addresses</th><th>Qualify</th><th>In DataSift already</th><th>New, need owner trace</th><th>Traced</th><th>Ready to text</th></tr></thead><tbody>
      {dataCities.map((s) => { const id = s.m.muni_id; const fs = files.filter((f: any) => f.muni_id === id); return <tr key={id}>
        <td><b>{s.m.name}</b></td><td className="muted">{fs.map((f: any) => new Date(f.period_month).toLocaleDateString("en-US", { month: "short", year: "2-digit", timeZone: "UTC" })).join(", ")}</td>
        <td>{n(P.all(id))}</td><td>{n(P.qual(id))}</td><td>{n(P.matched(id))}</td><td><b>{n(P.queue(id))}</b></td><td>{n(P.traced(id))}</td><td><b>{n(P.textable(id))}</b></td></tr>; })}
      <tr><td><b>Total</b></td><td></td>{(["all", "qual", "matched", "queue", "traced", "textable"] as const).map((k) => <td key={k}><b>{n(dataCities.reduce((t, s) => t + P[k](s.m.muni_id), 0))}</b></td>)}</tr>
    </tbody></table></div>
    <p className="sub"><a href="/skip-trace">Owner trace and texting →</a></p>

    <h2>Ready to pull (free sources)</h2>
    <div className="tablewrap"><table><thead><tr><th>City</th><th>How</th><th>Every</th><th>Next step</th></tr></thead><tbody>
      {readyToPull.map((s) => <tr key={s.m.muni_id}><td><b>{s.m.name}</b><div className="muted">{MKT[s.m.county_fips]}</div></td><td>{s.m.delivery || "?"}</td><td>{s.m.cadence_days ? `${s.m.cadence_days} days` : "?"}</td><td style={{ maxWidth: 520 }}>{s.m.next_step}</td></tr>)}
    </tbody></table></div>

    <h2>1 · Your decision: cities asking for money</h2>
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

    <h2>2 · New replies to read</h2>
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

    <h2>3 · Follow-ups to approve</h2>
    <p className="sub">One polite follow-up in the same thread to cities that haven't answered after {R.after_days} days. Gmail sends it within 15 minutes of approval.
      Automatic sending is <b>{R.auto_send ? "on" : "off"}</b> {R.auto_send ? <Act label="Turn off" body={{ action: "auto_send", on: false }} /> : <Act label="Turn on (send without asking)" body={{ action: "auto_send", on: true }} confirm="From now on, follow-ups will be sent without asking you each time. OK?" />}
      {drafts.length > 1 && <Act label={`Approve all ${drafts.length}`} primary body={{ action: "approve_all" }} confirm={`Send ${drafts.length} follow-up emails?`} />}</p>
    {drafts.length === 0 ? <p className="muted">Nothing to approve.{queued.length ? ` ${queued.length} approved, waiting for Gmail to send.` : ""}</p> :
    <div className="tablewrap"><table><thead><tr><th>City</th><th>To</th><th>Waited</th><th>Message</th></tr></thead><tbody>
      {drafts.map(({ s, o }) => <tr key={o.id}><td><b>{s.m.name}</b></td><td className="muted" style={{ fontSize: 13, maxWidth: 220 }}>{o.to_addrs}</td><td>{s.waitedDays} days</td>
        <td style={{ minWidth: 420 }}><Draft id={o.id} body={o.body} /></td></tr>)}
    </tbody></table></div>}

    <h2>4 · Call these cities</h2>
    {call.length === 0 ? <p className="muted">Nobody to call yet.</p> :
    <div className="tablewrap"><table><thead><tr><th>City</th><th>Who to call</th><th>Waited</th><th>What to say</th></tr></thead><tbody>
      {call.map((s) => <tr key={s.m.muni_id}><td><b>{s.m.name}</b><div className="muted">{MKT[s.m.county_fips]}</div></td>
        <td>{s.m.phone ? <a href={`tel:${s.m.phone}`}>{s.m.phone}</a> : <span className="muted">no phone yet: add it in the profile</span>}<div className="muted">{s.m.contact_name || (s.firstOut?.to_addrs ?? "")}</div></td>
        <td>{s.waitedDays} days, {s.fus} follow-up{s.fus === 1 ? "" : "s"}</td>
        <td style={{ maxWidth: 460, fontSize: 14 }}>"Hi, this is John from TJ Capital. I emailed on {day(s.firstOut.at)} asking for {s.m.name}'s code-enforcement / vacant-property records under the Sunshine Law.
          Who handles that, and is there a report you already keep that you could send monthly?"<div style={{ marginTop: 6 }}><Profile m={s.m} /></div></td></tr>)}
    </tbody></table></div>}

    <h2>5 · Records received</h2>
    {records.length === 0 ? <p className="muted">None yet.</p> :
    <div className="tablewrap"><table><thead><tr><th>City</th><th>When</th><th>Files</th><th></th></tr></thead><tbody>
      {records.map((s) => { const r = s.ms.filter((x: any) => x.kind === "records").pop(); return <tr key={s.m.muni_id}><td><b>{s.m.name}</b></td><td>{day(r.at)}</td>
        <td>{(r.attachments || []).map((a: any) => a.name).join(", ") || r.subject}</td><td><a href={gmail(r.thread_id)} target="_blank">open mail</a></td></tr>; })}
    </tbody></table></div>}

    <h2>6 · City tracker</h2>
    <p className="sub">Each city's profile and where it stands. Campaign results per city (wrong numbers, interested, qualified, deals) fill in as their lists are texted.</p>
    {tiers.map(([key, title, note]) => { const list = states.filter((s) => tierOf(s.m, s) === key).sort((a, b) => weight(b.m) - weight(a.m)); if (!list.length) return null; return (<div key={key}>
      <div className="week">{title} <span className="muted">{list.length} cities{note ? ` · ${note}` : ""}</span></div>
      <div className="tablewrap"><table><thead><tr><th>City</th><th>What they said</th><th>Per request</th><th>Days</th><th>Delivery</th><th>Next step · still unknown</th><th>Deals in ZIPs</th><th></th></tr></thead><tbody>
        {list.map((s) => <tr key={s.m.muni_id}>
          <td><b>{s.m.name}</b><div className="muted">{MKT[s.m.county_fips]}</div><div className="muted">{DECISION[s.m.decision] || s.m.decision}</div></td>
          <td style={{ maxWidth: 380, fontSize: 14 }}>{s.m.answer_summary || <span className="muted">{s.state.replace(/_/g, " ")}</span>}{s.m.referrals ? <div className="muted">Elsewhere: {s.m.referrals}</div> : null}</td>
          <td>{s.m.cost_monthly == null ? (s.m.cost_note ? <span className="muted" title={s.m.cost_note}>{s.m.cost_basis === "per_hour" ? "hourly" : "?"}</span> : "?") : s.m.cost_monthly === 0 ? "free" : `$${n(s.m.cost_monthly)}`}</td>
          <td>{s.m.turnaround_days ?? "?"}</td><td style={{ fontSize: 13 }}>{s.m.delivery || "?"}</td>
          <td style={{ maxWidth: 340, fontSize: 14 }}>{s.m.next_step}{s.m.open_questions?.length ? <div className="muted">❓ {s.m.open_questions.join(" · ")}</div> : null}</td>
          <td>{n(weight(s.m))}</td><td style={{ minWidth: 200 }}><Profile m={s.m} /></td></tr>)}
      </tbody></table></div></div>); })}
    <p className="muted" style={{ marginTop: 24 }}><a href="/cities/setup">Gmail connection & settings</a></p>
  </main>);
}
