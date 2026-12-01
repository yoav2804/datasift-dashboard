-- 2026-12-01 · City profiles from the first wave of replies (42 cities, mail of Nov 26-30), reviewed by hand
-- against the reading rules agreed with John (rules 1-18, see claude/cities-reading-rules.md).
-- Additive only: new columns, profile values, corrected message kinds, Black Jack + Edmundson records. Nothing is deleted.
begin;

alter table municipalities
  add column if not exists profile_tier    text,      -- top | free_slow | paid_decide | waiting_quote | portal | no_bulk | no_answer
  add column if not exists answer_summary  text,      -- what the city actually said, in short
  add column if not exists next_step       text,      -- the one next action
  add column if not exists open_questions  text[] not null default '{}',  -- what they did NOT say (rule 12: unknown, not guessed)
  add column if not exists categories      text,      -- what data they hold
  add column if not exists referrals       text,      -- what they say is held elsewhere (rule 9)
  add column if not exists pay_method      text,      -- check by mail | online link | none
  add column if not exists cost_basis      text,      -- explicit_free | no_charge_asked | per_request | per_hour | unknown
  add column if not exists cadence_days    int,       -- 60 = every two months (rule 18)
  add column if not exists backfill_from   date,      -- first request goes back to this date (rule 18)
  add column if not exists inquiry_answered boolean,  -- rule 11: which of our two mails got the answer
  add column if not exists request_answered boolean,
  add column if not exists profile_reviewed_at timestamptz;

alter table muni_records
  add column if not exists owner_name text,
  add column if not exists owner_flag text,           -- renter | company (rule 16)
  add column if not exists court_action boolean,
  add column if not exists first_violation date;

-- ---------- profiles: cities that answered ----------
update municipalities set profile_tier='top', decision='auto', cost_monthly=0, cost_basis='explicit_free', turnaround_days=2, delivery='email (on request)',
  contact_name='Ricki Marking-Camuto (MarkingCamutoR@town-and-country.org)', categories='All: code violations, vacant/abandoned, unsafe/condemned, damaged, failed occupancy, structural, demolition, property maintenance',
  answer_summary='Free. Report on request, 2 business days. No portal; each report is a new manual search. Cases logged within 3 business days of inspection. They suggest every 2 months or quarterly.',
  next_step='Send the formal Sunshine request, June 1 - Nov 30, 2026 (draft waits for John''s approval). Then every 2 months.',
  open_questions='{}', cadence_days=60, backfill_from='2026-06-01', inquiry_answered=true, request_answered=null, pay_method='none', profile_reviewed_at=now()
where name='Town and Country';

update municipalities set profile_tier='top', decision='auto', cost_monthly=0, cost_basis='no_charge_asked', turnaround_days=4, delivery='email (PDF)',
  contact_name='Allicia Hines, City Clerk (cityclerk@cityofblackjack.com); Joseph Lancey, code enforcement', phone='314-355-7258',
  categories='Code violations with owner name, dates, violation, pass/fail, court action',
  referrals='Vacant properties: St. Louis County. Liens and special assessments: "City and Village".',
  answer_summary='Sent the October code-enforcement sheet (6 properties, all failed re-inspection, all with court action). No fee asked. Inquiry got only an auto-reply.',
  next_step='Load the 6 properties (done). Ask for June-Sep + Nov 2026 (draft waits for John''s approval). Then every 2 months.',
  open_questions='{"What is \"City and Village\" (liens and special assessments)?"}', cadence_days=60, backfill_from='2026-06-01',
  inquiry_answered=false, request_answered=true, pay_method='none', profile_reviewed_at=now()
where name='Black Jack';

update municipalities set profile_tier='paid_decide', decision='needs_approval', cost_monthly=31.66, cost_basis='per_request', turnaround_days=4, delivery=null,
  contact_name='Sarah Piel, City Clerk (spiel@woodsonterrace.net)', cost_note='October list: $31.66 = 1 staff hour at $31.66/h + $0.10/page. Based on one month only.',
  categories='Code violations, vacant registrations, condemned/unsafe, failed occupancy', referrals='Everything else: St. Louis County.',
  answer_summary='October list is ready. $31.66, paid by check or money order by mail; records released after payment.',
  next_step='Manager decision: pay $31.66/request or red line. Nothing is paid now.',
  open_questions='{"Are the records sent by email after payment?","Can we pay online / by card instead of check?","Typical cost per monthly request? (the inquiry was not answered)"}',
  inquiry_answered=false, request_answered=true, pay_method='check / money order by mail', profile_reviewed_at=now()
where name='Woodson Terrace';

update municipalities set profile_tier='free_slow', decision='auto', cost_monthly=0, cost_basis='no_charge_asked', turnaround_days=4, delivery='email (text)',
  contact_name='Ronda Phelps, City Clerk', categories='Citations: nuisance, code, unsafe, demolition, occupancy, liens',
  answer_summary='October: no citations at all. Very small city (860 residents, under 1 sq mi). No fee asked.',
  next_step='Low volume: ask once for June-Sep + Nov to confirm, then quarterly at most.', open_questions='{}',
  cadence_days=90, backfill_from='2026-06-01', request_answered=true, pay_method='none', profile_reviewed_at=now()
where name='Edmundson';

update municipalities set profile_tier='waiting_quote', decision='open', cost_monthly=null, cost_basis='per_hour',
  cost_note='Research $44.38/h + $0.10/page. They only warn in advance if the total will be over $50.',
  answer_summary='Both mails acknowledged with the standard fee notice; they are reviewing what they have.',
  next_step='Wait for their estimate. Reply asking for a written estimate before ANY charge (their notice says they only warn above $50).',
  open_questions='{"Cost of the October request?","Will they confirm before charging under $50?","Format and turnaround?"}',
  inquiry_answered=true, request_answered=true, pay_method=null, profile_reviewed_at=now()
where name='Brentwood';

update municipalities set profile_tier='waiting_quote', decision='open', cost_basis='per_hour', cost_note='Staff time $23.65/h on any records request; estimate + payment link first.',
  contact_name='Lori A. Stone, Deputy City Clerk', pay_method='online payment link',
  answer_summary='Every request is billed at $23.65/h. They send an estimate with a payment link; records after payment.',
  next_step='Only the inquiry was sent. Send a formal request (Oct-Nov) to get a real estimate.',
  open_questions='{"Estimated hours for one month of code-enforcement records?","Format and turnaround?"}',
  inquiry_answered=true, request_answered=null, profile_reviewed_at=now()
where name='Sunset Hills';

update municipalities set profile_tier='paid_decide', decision='needs_approval', cost_monthly=25, cost_basis='per_request',
  cost_note='$25 per monthly report, paid before release. $150 deposit when a request covers several reports (a 6-month backfill = 6 reports).',
  contact_name='Christina Rogers, Deputy City Clerk', pay_method='prepaid (method not stated)',
  answer_summary='$25 per monthly report, prepaid; $150 deposit for multi-report requests. They asked us to resend the request we referred to.',
  next_step='Manager decision ($25/month). If yes: resend our request to Christina Rogers and ask for the estimate.',
  open_questions='{"How do we pay (online/card/check)?","Turnaround after payment?","Format (Excel/PDF)?"}',
  inquiry_answered=true, request_answered=true, profile_reviewed_at=now()
where name='St. Ann';

update municipalities set profile_tier='no_bulk', decision='open', cost_basis='per_hour', cost_note='Staff time $33.59-$52.01/h. Every request is a new application; no standing requests.',
  contact_name='Stacey Seymour, City Clerk', categories='Code enforcement / property maintenance violations only (no vacant registry, no occupancy inspections)',
  answer_summary='No registry of vacant or unsafe homes; no occupancy inspections. Code-enforcement records only via a new Sunshine application each time, billed hourly; estimate within 3 business days.',
  next_step='Manager decision: try one paid application for code-enforcement activity Jun-Nov, or red line.',
  open_questions='{"Hours for one month of code-enforcement activity?"}', inquiry_answered=true, request_answered=null, profile_reviewed_at=now()
where name='Ladue';

update municipalities set profile_tier='no_bulk', decision='open', cost_basis='unknown',
  contact_name='Zoe Williams, Deputy City Clerk',
  answer_summary='No report or database of matching properties. They will only research a list of specific addresses we send.',
  next_step='No bulk list available. Suggest red line (or use only for checking specific addresses).',
  open_questions='{}', inquiry_answered=null, request_answered=true, profile_reviewed_at=now()
where name='Kirkwood';

update municipalities set profile_tier='portal', decision='open', cost_basis='unknown',
  contact_name='Kellie Henke, City Clerk', delivery='public portal (LAMA Rio) + request',
  categories='Unsafe/uninhabitable, condemned, failed occupancy, structural, demolition, code violations',
  referrals='Fire incidents: Creve Coeur Fire Protection District.',
  answer_summary='Open code violations are searchable for free on their LAMA Rio permit portal. Other records by Sunshine request; cost depends on volume and staff time. They asked us to narrow categories and dates.',
  next_step='Check the free LAMA Rio portal first; then send a narrowed request (code violations + condemned, Jun-Nov).',
  open_questions='{"Can the portal list all open violations (export)?","Cost for a narrowed monthly request?"}',
  inquiry_answered=true, request_answered=null, profile_reviewed_at=now()
where name='Creve Coeur';

update municipalities set profile_tier='no_bulk', decision='open', cost_basis='unknown', contact_name='John Heitman (building dept)',
  answer_summary='Records are kept per property in iWorqs. Batch reports could be built but they do not generate them; office badly understaffed, no timeline.',
  next_step='Low chance. One call to ask for a plain iWorqs export; otherwise red line.',
  open_questions='{"Can iWorqs export a case list as-is (no custom report)?"}', inquiry_answered=true, request_answered=true, profile_reviewed_at=now()
where name='Bellefontaine Neighbors';

update municipalities set profile_tier='waiting_quote', decision='open', contact_name='Bill Bales, City Manager',
  answer_summary='Confirmed receipt; expects to send the information this week. No fee mentioned.',
  next_step='Wait (they promised this week).', open_questions='{"Cost?","Format?"}', inquiry_answered=false, request_answered=true, profile_reviewed_at=now()
where name='St. John';

update municipalities set profile_tier='waiting_quote', decision='open', contact_name='Latoshia Roberson, Administrative Assistant',
  answer_summary='Acknowledged (City Hall was closed for Thanksgiving). Reviewing which SmartGov reports/exports exist; will send turnaround and any fee estimate.',
  next_step='Wait for their estimate.', open_questions='{"Is there a SmartGov export?","Cost?","Turnaround?"}', inquiry_answered=true, request_answered=true, profile_reviewed_at=now()
where name='Dellwood';

update municipalities set profile_tier='no_bulk', decision='open', cost_basis='per_hour', cost_note='They charge for any request over 1 staff hour; payment in full before release.',
  contact_name='Vickie McGownd, City Clerk', categories='Service requests (SeeClickFix); no vacant/abandoned tracking',
  answer_summary='They do not track vacant or abandoned homes. Pointed to their public SeeClickFix service-request site. Only the inquiry was sent, so no records yet.',
  next_step='Check SeeClickFix (free, public). Send a formal request for code violations only if worth it.',
  open_questions='{"Do they keep a code-violation case list?"}', inquiry_answered=true, request_answered=null, profile_reviewed_at=now()
where name='Chesterfield';

update municipalities set profile_tier='waiting_quote', decision='open', contact_name='Katie Nakazono, City Clerk',
  answer_summary='Forwarded to Planning & Development; the clerk will send a cost estimate and answers.',
  next_step='Wait for the estimate.', open_questions='{"Cost?","Format?","Turnaround?"}', inquiry_answered=true, request_answered=null, profile_reviewed_at=now()
where name='Webster Groves';

update municipalities set profile_tier='waiting_quote', decision='open', delivery='portal',
  answer_summary='Request received and forwarded to the department; research and copy fees may apply.',
  next_step='Wait for availability and cost.', open_questions='{"Cost?","Turnaround?"}', inquiry_answered=true, request_answered=null, profile_reviewed_at=now()
where name='St. Peters';

update municipalities set profile_tier='waiting_quote', decision='open', delivery='portal (JustFOIA)',
  answer_summary='Logged in JustFOIA; Mr. Boyer''s team is reviewing and will give guidance. One cc address bounced (anne.murphy@).',
  next_step='Wait for guidance.', open_questions='{"Cost?","Format?"}', inquiry_answered=true, request_answered=null, profile_reviewed_at=now()
where name='St. Charles';

update municipalities set profile_tier='portal', decision='open', delivery='portal (NextRequest)',
  answer_summary='Records only through their NextRequest portal.', next_step='Submit the request on their NextRequest portal (John: needs an account).',
  open_questions='{"Cost?"}', inquiry_answered=true, request_answered=null, profile_reviewed_at=now()
where name='Jennings';

update municipalities set profile_tier='portal', decision='open', delivery='portal (MyGov)',
  answer_summary='Sunshine requests only through their MyGov portal; email requests are not accepted.', next_step='Submit the request on the MyGov portal (John: needs an account).',
  open_questions='{"Cost?"}', inquiry_answered=true, request_answered=null, profile_reviewed_at=now()
where name='Ballwin';

update municipalities set profile_tier='waiting_quote', decision='open', delivery='portal (NextRequest)',
  answer_summary='Request #26-734 submitted on their portal (due date pushed by the holiday).', next_step='Watch the portal for the response.',
  open_questions='{"Cost?"}', request_answered=null, profile_reviewed_at=now()
where name='Berkeley';

update municipalities set profile_tier='waiting_quote', decision='open', delivery='web form',
  answer_summary='Two requests submitted through their website (fire-department incidents, Sep-Oct 2026). Only our own form copies so far.',
  next_step='Wait.', open_questions='{"Cost?","Turnaround?"}', request_answered=null, profile_reviewed_at=now()
where name='Olivette';

update municipalities set profile_tier='no_bulk', decision='open', cost_basis='unknown',
  answer_summary='No monthly delinquent report and no custom reports; tax data is online per parcel only.',
  next_step='Red line for email requests. Delinquent list would have to come from the online data.', open_questions='{}', inquiry_answered=true, profile_reviewed_at=now()
where name='St. Charles County Collector of Revenue (delinquent taxes)';

update municipalities set profile_tier='paid_decide', decision='open', cost_basis='per_hour',
  cost_note='St. Louis County code enforcement research: per copy + research time, invoiced from a signed request form. Permits/inspections 2008-present are free on the Citizen Access Portal.',
  answer_summary='The reply came from County Public Works (Michelle Smith), not the Collector: sign and return their request form (with a date range); fees per copy and research. Free alternative: Citizen Access Portal.',
  next_step='Try the free Citizen Access Portal first; the paid form needs John''s signature.',
  open_questions='{"Can the Citizen Access Portal list code violations by date?","Delinquent tax list: still no answer from the Collector"}', profile_reviewed_at=now()
where name='St. Louis County Collector of Revenue (delinquent taxes)';

update municipalities set profile_tier='no_answer', decision='open',
  answer_summary='One cc address bounced (dale.nicolas@); the main recipients received it. No reply yet.', next_step='Follow-up after 5 days.',
  profile_reviewed_at=now() where name='Wentzville';
update municipalities set profile_tier='no_answer', decision='open',
  answer_summary='rwinchester@lakesaintlouis.com blocked our mail; the .gov addresses received it. No reply yet.', next_step='Follow-up to the .gov addresses only.',
  profile_reviewed_at=now() where name='Lake Saint Louis';


-- ---------- cities known from earlier history (June-November), not in the last 30 days of mail ----------
update municipalities set profile_tier='top', decision='auto', cost_monthly=0, cost_basis='explicit_free', delivery='city website (monthly report, ~10th)',
  answer_summary='Free monthly code-violation report posted on the city website around the 10th; the clerk also emails it. April-September already loaded.',
  next_step='Pull October (posted ~Nov 10) and November (~Dec 10).', open_questions='{}', cadence_days=30, profile_reviewed_at=now()
where muni_id='stl-hazelwood';
update municipalities set profile_tier='top', decision='auto', cost_monthly=0, cost_basis='explicit_free', delivery='city website (Document Center, monthly PDF)',
  answer_summary='Free monthly Code Compliance Reports in the Document Center, one folder per year. No vacant-registration list exists.',
  next_step='Download June-November reports and load them (not loaded yet).', open_questions='{}', cadence_days=30, profile_reviewed_at=now()
where muni_id='stl-overland';
update municipalities set profile_tier='paid_decide', decision='needs_approval', cost_basis='per_request',
  cost_note='Past invoices on NextRequest: #26-326 about $724.60, #26-484 $1,184.98. Not paid.',
  answer_summary='Expensive: two invoices ($724.60, $1,184.98), not paid. Nov 26 inquiry not answered yet.',
  next_step='Manager decision. Suggest red line unless they offer a cheaper existing export.', profile_reviewed_at=now()
where muni_id='stl-ferguson';
update municipalities set profile_tier='paid_decide', decision='needs_approval', cost_basis='per_hour',
  cost_note='#26-815 invoice about $117.52 = 4 staff hours. Not paid.',
  answer_summary='NextRequest. One invoice of about $117.52 (4 staff hours), not paid. Nov 26 inquiry not answered yet.',
  next_step='Manager decision on about $117 per request.', profile_reviewed_at=now()
where muni_id='stl-florissant';
update municipalities set profile_tier='top', decision='auto', cost_monthly=0, cost_basis='no_charge_asked', delivery='portal (NextRequest PDF)',
  answer_summary='Two earlier requests fulfilled free on NextRequest (#26-334, #26-517, PDF). #26-734 open now.',
  next_step='Watch #26-734; download the PDF when released (needs the portal account).', profile_reviewed_at=now()
where muni_id='stl-berkeley';
update municipalities set answer_summary='June request: clerk asked staff for an hours estimate (Jul 7), never followed up. Nov 26 inquiry not answered yet.',
  next_step='Follow-up after 5 days; call after 10.', profile_reviewed_at=now()
where muni_id='stl-university-city';

-- everyone else we wrote to and who has not answered
update municipalities m set profile_tier='no_answer', answer_summary=coalesce(m.answer_summary,'No reply yet.'), next_step=coalesce(m.next_step,'Follow-up after 5 days; call after 10.'), profile_reviewed_at=now()
where m.profile_tier is null and exists (select 1 from muni_messages x where x.muni_id=m.muni_id and x.direction='out');

-- ---------- message kinds corrected by hand (rules 6, 7, 13, 14) ----------
update muni_messages x set kind='fee_quote'  from municipalities m where m.muni_id=x.muni_id and x.direction='in' and m.name in ('Woodson Terrace','St. Ann') and x.kind='records';
update muni_messages x set kind='fee_quote'  from municipalities m where m.muni_id=x.muni_id and x.direction='in' and m.name='Sunset Hills' and x.kind='denial';
update muni_messages x set kind='reply'      from municipalities m where m.muni_id=x.muni_id and x.direction='in' and m.name='Ladue' and x.kind='denial';
update muni_messages x set kind='reply'      from municipalities m where m.muni_id=x.muni_id and x.direction='in' and m.name='St. Charles' and x.kind='fee_quote';
update muni_messages x set kind='denial'     from municipalities m where m.muni_id=x.muni_id and x.direction='in' and m.name='Bellefontaine Neighbors' and x.kind='reply';
update muni_messages x set kind='portal_confirmed', handled=true from municipalities m where m.muni_id=x.muni_id and x.direction='in' and m.name='Olivette';
update muni_messages x set kind='auto_reply', handled=true from municipalities m where m.muni_id=x.muni_id and x.direction='in' and m.name='Kirkwood' and x.kind='portal_confirmed';
update muni_messages x set kind='auto_reply', handled=true from municipalities m where m.muni_id=x.muni_id and x.direction='in' and m.name='St. Louis County Collector of Revenue (delinquent taxes)' and x.kind='reply';
update muni_messages x set kind='reply'      from municipalities m where m.muni_id=x.muni_id and x.direction='in' and m.name='St. Louis County Collector of Revenue (delinquent taxes)' and x.kind='fee_quote';

-- ---------- records received ----------
insert into muni_files(file_id,muni_id,filename,sha256,gmail_message_id,period_month,received_at,parser_version,row_count,address_count,status_counts,loaded_at)
values ('stl-black-jack-2026-10','stl-black-jack','Code Enforcement Sheet.pdf','blackjack-1a22db28fe5832af-code-enforcement-sheet','1a22db28fe5832af','2026-10-01','2026-11-30T18:23:19Z','manual-1',6,6,'{"citation": 6}'::jsonb,now()),
       ('stl-edmundson-2026-10','stl-edmundson','(email text: no citations in October)','edmundson-2026-10-none','edmundson-2026-10','2026-10-01','2026-11-30T17:07:00Z','manual-1',0,0,'{}'::jsonb,now())
on conflict (file_id) do nothing;

insert into muni_records(file_id,muni_id,source_row,address_norm,event_date,status,violation_type,owner_name,owner_flag,court_action,first_violation) values
('stl-black-jack-2026-10','stl-black-jack',1,norm_addr('2 Calderabby Ct'),'2026-10-12','citation','Remove dead tree from front property','Lynn Johnson',null,true,'2026-06-09'),
('stl-black-jack-2026-10','stl-black-jack',2,norm_addr('5176 Edgemere Dr'),'2026-11-16','citation','Remove overgrowth from property','Latricie Sawyer',null,true,'2026-10-16'),
('stl-black-jack-2026-10','stl-black-jack',3,norm_addr('4886 Persimmon Bend Ln'),'2026-10-19','citation','Remove excess overgrowth from fence & house foundation','Kathleen Jensen',null,true,'2026-08-03'),
('stl-black-jack-2026-10','stl-black-jack',4,norm_addr('12195 Rollingsford'),'2026-11-06','citation','Cut overgrowth/limbs from street & mailbox','VB One LLC c/o Evergreen Residential','company',true,'2026-10-26'),
('stl-black-jack-2026-10','stl-black-jack',5,norm_addr('12205 Rollingsford'),'2026-11-06','citation','Remove cans in street/front exterior','Carlton Stevenson','renter',true,'2026-10-26'),
('stl-black-jack-2026-10','stl-black-jack',6,norm_addr('5219 Trailoaks'),'2026-10-12','citation','Repair driveway cracks','Dewey Rice',null,true,'2025-12-11')
on conflict (file_id, source_row) do nothing;

commit;
