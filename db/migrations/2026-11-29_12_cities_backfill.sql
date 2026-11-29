-- 2026-11-29 · Cities: full Gmail history (June–November 2026) beyond the first 30-day load. Adds events, contacts and what each city taught us.
-- Writes only to municipalities / muni_events. Event dates come from the Gmail message ids.
insert into municipalities (muni_id, name, county_fips, kind, zips) values
 ('mo-psc', 'Missouri Public Service Commission (state)', '29189', 'state_office', '{}')
on conflict (muni_id) do nothing;
update municipalities set contacts = '[{"email": "contactus@cityofwildwood.com", "status": "ok"}, {"email": "brian@cityofwildwood.com", "status": "ok"}]'::jsonb where muni_id = 'stl-wildwood' and contacts = '[]'::jsonb;
update municipalities set contacts = '[{"email": "ldohack@ellisville.mo.us", "status": "ok"}, {"email": "cityhall@ellisville.mo.us", "status": "ok"}]'::jsonb where muni_id = 'stl-ellisville' and contacts = '[]'::jsonb;
update municipalities set contacts = '[{"email": "cityclerkoffice@brentwoodmo.org", "status": "ok"}, {"email": "dgummersheimer@brentwoodmo.org", "status": "ok"}]'::jsonb where muni_id = 'stl-brentwood' and contacts = '[]'::jsonb;
update municipalities set contacts = '[{"email": "khenke@crevecoeurmo.gov", "status": "ok"}, {"email": "gtate@crevecoeurmo.gov", "status": "ok"}]'::jsonb where muni_id = 'stl-creve-coeur' and contacts = '[]'::jsonb;
update municipalities set contacts = '[{"email": "cityclerk@desperesmo.org", "status": "ok"}]'::jsonb where muni_id = 'stl-des-peres' and contacts = '[]'::jsonb;
update municipalities set contacts = '[{"email": "cityclerk@chesterfield.mo.us", "status": "ok"}]'::jsonb where muni_id = 'stl-chesterfield' and contacts = '[]'::jsonb;
update municipalities set contacts = '[{"email": "aschelb@kirkwoodmo.org", "status": "ok"}, {"email": "bldginspections@kirkwoodmo.org", "status": "ok"}]'::jsonb where muni_id = 'stl-kirkwood' and contacts = '[]'::jsonb;
update municipalities set contacts = '[{"email": "smann@cityofladue-mo.gov", "status": "ok"}]'::jsonb where muni_id = 'stl-ladue' and contacts = '[]'::jsonb;
update municipalities set contacts = '[{"email": "cityhall@manchestermo.gov", "status": "ok"}]'::jsonb where muni_id = 'stl-manchester' and contacts = '[]'::jsonb;
update municipalities set contacts = '[{"email": "inspections@ballwin.mo.us", "status": "ok"}]'::jsonb where muni_id = 'stl-ballwin' and contacts = '[]'::jsonb;
update municipalities set contacts = '[{"email": "lstone@sunset-hills.com", "status": "ok"}]'::jsonb where muni_id = 'stl-sunset-hills' and contacts = '[]'::jsonb;
update municipalities set contacts = '[{"email": "mcnamaraan@town-and-country.org", "status": "ok"}]'::jsonb where muni_id = 'stl-town-and-country' and contacts = '[]'::jsonb;
update municipalities set contacts = '[{"email": "nakazonok@webstergrovesmo.gov", "status": "ok"}]'::jsonb where muni_id = 'stl-webster-groves' and contacts = '[]'::jsonb;
update municipalities set contacts = '[{"email": "jconrad@olivettemo.com", "status": "ok"}]'::jsonb where muni_id = 'stl-olivette' and contacts = '[]'::jsonb;
update municipalities set contacts = '[{"email": "cityclerk@cityofpagedale.org", "status": "ok"}]'::jsonb where muni_id = 'stl-pagedale' and contacts = '[]'::jsonb;
update municipalities set contacts = '[{"email": "vstevenson@pinelawn.org", "status": "ok"}]'::jsonb where muni_id = 'stl-pine-lawn' and contacts = '[]'::jsonb;
update municipalities set contacts = '[{"email": "sbabalola@cityofnormandy.gov", "status": "ok"}]'::jsonb where muni_id = 'stl-normandy' and contacts = '[]'::jsonb;
update municipalities set contacts = '[{"email": "cdixon@cityofnorthwoods.com", "status": "ok"}]'::jsonb where muni_id = 'stl-northwoods' and contacts = '[]'::jsonb;
update municipalities set contacts = '[{"email": "jlwatts@hazelwoodmo.org", "status": "ok"}, {"email": "jalowery@hazelwoodmo.org", "status": "ok"}, {"email": "jlchappie@hazelwoodmo.org", "status": "ok"}, {"email": "cityclerk@hazelwoodmo.org", "status": "ok"}]'::jsonb where muni_id = 'stl-hazelwood' and contacts = '[]'::jsonb;
update municipalities set contacts = '[{"email": "mburton@overlandmo.org", "status": "ok"}, {"email": "barba@overlandmo.org", "status": "ok"}]'::jsonb where muni_id = 'stl-overland' and contacts = '[]'::jsonb;
update municipalities set contacts = contacts || '[{"email": "sburton@florissantmo.com", "status": "ok"}]'::jsonb where muni_id = 'stl-florissant' and not contacts @> '[{"email": "sburton@florissantmo.com"}]'::jsonb;
update municipalities set contacts = contacts || '[{"email":"opittman@fergusoncity.com","status":"bounced: undeliverable"}]'::jsonb where muni_id = 'stl-ferguson' and not contacts @> '[{"email":"opittman@fergusoncity.com"}]'::jsonb;
update municipalities set tier = 'A', channel = 'portal', portal_url = 'https://www.hazelwoodmo.org', data_types = array['code_violations'], cadence_days = 30,
  formats = 'XLSX / PDF monthly report', notes = 'Monthly code violation report posted on the City website around the 10th of the next month (clerk also emails it). June XLSX and September PDF received.'
  where muni_id = 'stl-hazelwood';
update municipalities set tier = 'A', channel = 'portal', portal_url = 'https://www.overlandmo.org/documentcenter', data_types = array['code_violations'], cadence_days = 30,
  formats = 'PDF monthly Code Compliance Report', notes = 'Free monthly Code Compliance Reports in the Document Center (folder per year). No vacant-registration list exists.'
  where muni_id = 'stl-overland';
update municipalities set tier = 'C', channel = 'portal', portal_url = 'https://fergusoncity.nextrequest.com', fees = 'Invoices: #26-484 $1,184.98; #26-326 ~$724.60 (closed). Not paid.',
  notes = 'NextRequest. Expensive; ask for cheaper existing exports.' where muni_id = 'stl-ferguson';
update municipalities set tier = 'C', channel = 'portal', portal_url = 'https://cityofflorissant-mo.nextrequest.com', fees = '#26-815 invoice ~$117.52 (4 staff hours). Not paid.',
  notes = 'NextRequest: #26-772, #26-815, #26-1124.' where muni_id = 'stl-florissant';
update municipalities set tier = 'C', channel = 'portal', notes = 'NextRequest: #26-334 and #26-517 fulfilled (PDF released); #26-734 open.' where muni_id = 'stl-berkeley';
update municipalities set notes = 'June 22 Sunshine request: clerk asked staff for an hours/time estimate (Jul 7).' where muni_id = 'stl-university-city';
update municipalities set tier = 'D', notes = 'Request #1397 returned no responsive municipal property records. Do not repeat.' where muni_id = 'mo-psc';
update municipalities set channel = 'web_form', portal_url = 'https://www.olivettemo.com/FormCenter' where muni_id = 'stl-olivette';
update municipalities set channel = 'email' where channel is null and contacts <> '[]'::jsonb;

insert into muni_events (muni_id, at, kind, subject, ref, detail)
select v.* from (values
('stl-hazelwood','2026-07-14T18:32:07Z'::timestamptz,'request_sent','Sunshine Law Request – Code Enforcement Cases (April–July 2026)','gmail:19f61e68efc75ca9','to cityclerk@hazelwoodmo.org'),
('stl-hazelwood','2026-07-14T18:49:00Z'::timestamptz,'request_sent','FOIA (Sunshine Law) request – code enforcement cases opened Apr 1 onward','gmail:19f61f604a7a5638',''),
('stl-hazelwood','2026-07-21T13:23:53Z'::timestamptz,'records_received','Code violation reports attached (June)','gmail:19f84d8df58a7b18','Clerk: reports are posted on the City website on the 10th of each month. July not ready yet.'),
('stl-hazelwood','2026-09-09T20:38:53Z'::timestamptz,'request_sent','Public Records Request – Code Enforcement Records 07/21–09/09/2026','gmail:1a087e5191e3a129','request form attached'),
('stl-hazelwood','2026-09-10T13:24:34Z'::timestamptz,'reply','Reports are on the City website','gmail:1a08b7dd4765a2b0','September will be uploaded in October.'),
('stl-hazelwood','2026-10-25T20:01:11Z'::timestamptz,'follow_up_sent','Asked for September and October reports','gmail:1a174a71c57f7b86',''),
('stl-hazelwood','2026-10-26T14:47:14Z'::timestamptz,'reply','Reports are updated by the 10th of the next month','gmail:1a178ae0a436bdf5',''),
('stl-hazelwood','2026-10-26T18:21:21Z'::timestamptz,'records_received','September code violations attached','gmail:1a1797213dfc3ac1','October expected Nov 10.'),
('stl-jennings','2026-09-09T20:51:30Z'::timestamptz,'request_sent','Public Records Request – Code Enforcement Records 07/21–09/09/2026','gmail:1a087f0a667ae01e','to rmccaw@cityofjennings.org'),
('stl-overland','2026-06-22T15:43:58Z'::timestamptz,'portal_confirmed','Website form: Request for Public Records/Sunshine Request (vacant housing registration)','gmail:19ef000b3b8c7a23',''),
('stl-overland','2026-06-22T18:22:11Z'::timestamptz,'reply','No records responsive (vacant housing registration)','gmail:19ef0918cb8609e7','City has no responsive vacant-registration list.'),
('stl-overland','2026-07-20T18:28:01Z'::timestamptz,'follow_up_sent','Could not find code enforcement reports','gmail:19f80c8f5b52ad8c',''),
('stl-overland','2026-07-20T18:50:49Z'::timestamptz,'reply','Code Compliance Reports are in the Document Center','gmail:19f80ddd3a71e2c1','overlandmo.org/documentcenter → "Code Compliance Reports" folder, by year. Free, self-serve.'),
('stl-overland','2026-07-06T19:49:38Z'::timestamptz,'inquiry_sent','Public Property records (group email to 9 offices)','gmail:19f38faa817295d2',''),
('stl-hazelwood','2026-07-06T19:49:38Z'::timestamptz,'inquiry_sent','Public Property records (group email to 9 offices)','gmail:19f38faa817295d2',''),
('stl-berkeley','2026-07-06T19:49:38Z'::timestamptz,'inquiry_sent','Public Property records (group email to 9 offices)','gmail:19f38faa817295d2',''),
('stl-jennings','2026-07-06T19:49:38Z'::timestamptz,'inquiry_sent','Public Property records (group email to 9 offices)','gmail:19f38faa817295d2',''),
('stl-dellwood','2026-07-06T19:49:38Z'::timestamptz,'inquiry_sent','Public Property records (group email to 9 offices)','gmail:19f38faa817295d2',''),
('stl-st-ann','2026-07-06T19:49:38Z'::timestamptz,'inquiry_sent','Public Property records (group email to 9 offices)','gmail:19f38faa817295d2',''),
('stl-riverview','2026-07-06T19:49:38Z'::timestamptz,'inquiry_sent','Public Property records (group email to 9 offices)','gmail:19f38faa817295d2',''),
('stl-moline-acres','2026-07-06T19:49:38Z'::timestamptz,'inquiry_sent','Public Property records (group email to 9 offices)','gmail:19f38faa817295d2',''),
('mo-psc','2026-07-06T19:49:38Z'::timestamptz,'inquiry_sent','Public Property records (group email to 9 offices)','gmail:19f38faa817295d2',''),
('stl-ferguson','2026-06-22T15:25:05Z'::timestamptz,'portal_confirmed','NextRequest #26-326 submitted','#26-326',''),
('stl-ferguson','2026-06-25T19:32:27Z'::timestamptz,'reply','Message on #26-326','#26-326',''),
('stl-ferguson','2026-06-26T16:20:41Z'::timestamptz,'fee_requested','Invoice created on #26-326','#26-326','Estimate $724.60 (per notes). Not paid.'),
('stl-ferguson','2026-06-26T17:07:57Z'::timestamptz,'follow_up_sent','Replied on #26-326 invoice','#26-326',''),
('stl-ferguson','2026-07-01T21:12:59Z'::timestamptz,'reply','Message on #26-326','#26-326',''),
('stl-ferguson','2026-07-14T18:27:31Z'::timestamptz,'follow_up_sent','Replied on #26-326','#26-326',''),
('stl-ferguson','2026-07-14T19:33:57Z'::timestamptz,'reply','Message on #26-326','#26-326',''),
('stl-ferguson','2026-07-20T17:51:03Z'::timestamptz,'follow_up_sent','Replied on #26-326','#26-326',''),
('stl-ferguson','2026-07-20T21:50:13Z'::timestamptz,'fee_requested','Second invoice on #26-326','#26-326','Not paid.'),
('stl-ferguson','2026-07-06T19:17:34Z'::timestamptz,'inquiry_sent','Code Enforcement Data – A Few Questions','gmail:19f38dd4a217877d','to opittman@fergusoncity.com'),
('stl-ferguson','2026-07-07T19:27:12Z'::timestamptz,'bounce','opittman@fergusoncity.com undeliverable','opittman@fergusoncity.com',''),
('stl-ferguson','2026-09-09T19:06:18Z'::timestamptz,'portal_confirmed','NextRequest #26-484 submitted','#26-484',''),
('stl-ferguson','2026-09-11T15:44:28Z'::timestamptz,'reply','Message on #26-484','#26-484',''),
('stl-ferguson','2026-10-06T17:45:45Z'::timestamptz,'fee_requested','Invoice created on #26-484','#26-484','Invoice $1,184.98. Not paid.'),
('stl-florissant','2026-06-21T18:07:01Z'::timestamptz,'portal_confirmed','NextRequest #26-772 submitted','#26-772',''),
('stl-florissant','2026-07-06T19:10:02Z'::timestamptz,'inquiry_sent','Public Records Process Questions','gmail:19f38d66379045d5','to sburton@florissantmo.com'),
('stl-florissant','2026-07-01T19:43:18Z'::timestamptz,'portal_confirmed','NextRequest #26-815 submitted','#26-815',''),
('stl-florissant','2026-07-07T14:42:44Z'::timestamptz,'reply','Message on #26-815','#26-815',''),
('stl-florissant','2026-07-08T16:46:51Z'::timestamptz,'reply','Message on #26-815','#26-815',''),
('stl-florissant','2026-07-08T22:31:40Z'::timestamptz,'follow_up_sent','Replied on #26-815','#26-815',''),
('stl-florissant','2026-07-09T13:29:15Z'::timestamptz,'reply','Message on #26-815','#26-815',''),
('stl-florissant','2026-07-20T17:26:02Z'::timestamptz,'follow_up_sent','Replied on #26-815','#26-815',''),
('stl-florissant','2026-09-09T19:00:23Z'::timestamptz,'portal_confirmed','NextRequest #26-1124 submitted','#26-1124',''),
('stl-florissant','2026-10-26T14:49:16Z'::timestamptz,'reply','Message on #26-772: Property Maintenance and Public Nuisance','#26-772',''),
('stl-florissant','2026-10-26T14:57:29Z'::timestamptz,'fee_requested','Invoice created on #26-815','#26-815','About $117.52 for 4 staff hours (per notes). Not paid.'),
('stl-berkeley','2026-06-22T15:53:51Z'::timestamptz,'portal_confirmed','NextRequest #26-334 submitted','#26-334',''),
('stl-berkeley','2026-06-29T16:31:40Z'::timestamptz,'records_received','Document released on #26-334','#26-334',''),
('stl-berkeley','2026-06-30T22:13:36Z'::timestamptz,'records_received','Document released on #26-334 (second)','#26-334',''),
('stl-berkeley','2026-06-29T16:31:56Z'::timestamptz,'closed','#26-334 closed (fulfilled)','#26-334',''),
('stl-berkeley','2026-09-09T20:42:07Z'::timestamptz,'portal_confirmed','NextRequest #26-517 submitted','#26-517',''),
('stl-berkeley','2026-09-10T15:04:15Z'::timestamptz,'records_received','Document released on #26-517 (PDF)','#26-517','The document link may expire; needs the portal account.'),
('stl-berkeley','2026-09-10T15:04:38Z'::timestamptz,'closed','#26-517 closed (fulfilled)','#26-517',''),
('stl-university-city','2026-07-07T18:55:09Z'::timestamptz,'reply','2026-06-22 Sunshine request: estimate requested','gmail:19f3def226b810e3','Clerk asked staff for an estimate of hours and time frame.'),
('stl-county-collector','2026-06-22T15:46:13Z'::timestamptz,'request_sent','Missouri Sunshine Law Request (delinquent taxes)','gmail:19ef002c4110194e','No reply.'),
('stl-county-collector','2026-07-07T21:27:46Z'::timestamptz,'inquiry_sent','Request for Information Regarding St. Louis County Property Related Public Records','gmail:19f3e7adc2c0321e',''),
('mo-psc','2026-07-09T17:18:36Z'::timestamptz,'reply','PSC Request 1397 response','#1397','No responsive municipal property records. Do not repeat.'),
('stl-wildwood','2026-11-28T06:52:00Z'::timestamptz,'inquiry_sent','Monthly Property Records: Availability, Cost and Turnaround','gmail:1a220eccf0df7787',''),
('stl-ellisville','2026-11-28T06:51:58Z'::timestamptz,'inquiry_sent','Monthly Property Records: Availability, Cost and Turnaround','gmail:1a220ecc87052c3a',''),
('stl-brentwood','2026-11-28T06:52:10Z'::timestamptz,'inquiry_sent','Monthly Property Records: Availability, Cost and Turnaround','gmail:1a220ecf63954062',''),
('stl-creve-coeur','2026-11-28T06:51:55Z'::timestamptz,'inquiry_sent','Monthly Property Records: Availability, Cost and Turnaround','gmail:1a220ecbe28ddcb8',''),
('stl-des-peres','2026-11-28T06:52:03Z'::timestamptz,'inquiry_sent','Monthly Property Records: Availability, Cost and Turnaround','gmail:1a220ecdb3633c2a',''),
('stl-chesterfield','2026-11-28T06:51:56Z'::timestamptz,'inquiry_sent','Monthly Property Records: Availability, Cost and Turnaround','gmail:1a220ecc20223628',''),
('stl-kirkwood','2026-11-28T06:52:06Z'::timestamptz,'inquiry_sent','Monthly Property Records: Availability, Cost and Turnaround','gmail:1a220ece79432246',''),
('stl-ladue','2026-11-28T06:52:08Z'::timestamptz,'inquiry_sent','Monthly Property Records: Availability, Cost and Turnaround','gmail:1a220ecf0f876ccd',''),
('stl-manchester','2026-11-28T06:52:01Z'::timestamptz,'inquiry_sent','Monthly Property Records: Availability, Cost and Turnaround','gmail:1a220ecd4bd78c92',''),
('stl-ballwin','2026-11-28T06:52:11Z'::timestamptz,'inquiry_sent','Monthly Property Records: Availability, Cost and Turnaround','gmail:1a220ecfbf0ca7b1',''),
('stl-sunset-hills','2026-11-28T06:52:12Z'::timestamptz,'inquiry_sent','Monthly Property Records: Availability, Cost and Turnaround','gmail:1a220ed012529741',''),
('stl-town-and-country','2026-11-28T06:52:04Z'::timestamptz,'inquiry_sent','Monthly Property Records: Availability, Cost and Turnaround','gmail:1a220ece1d4cc14f',''),
('stl-webster-groves','2026-11-28T06:52:07Z'::timestamptz,'inquiry_sent','Monthly Property Records: Availability, Cost and Turnaround','gmail:1a220ececbfe5f85',''),
('stl-brentwood','2026-11-28T06:53:30Z'::timestamptz,'request_sent','Sunshine Law Request – September–October 2026 Residential Property Records','gmail:1a220ee30a434b66',''),
('stl-kirkwood','2026-11-28T06:53:29Z'::timestamptz,'request_sent','Sunshine Law Request – September–October 2026 Residential Property Records','gmail:1a220ee2acbd964a',''),
('stl-creve-coeur','2026-11-28T06:51:59Z'::timestamptz,'auto_reply','Out of office','khenke@',''),
('stl-ballwin','2026-11-28T06:52:15Z'::timestamptz,'auto_reply','Thank you for your email (auto)','inspections@',''),
('stl-sunset-hills','2026-11-28T06:52:27Z'::timestamptz,'auto_reply','Automatic reply','lstone@',''),
('stl-olivette','2026-11-28T05:41:03Z'::timestamptz,'request_sent','Sunshine Law Request – Vacant, Uninhabitable and Damaged Residential Properties','gmail:1a220abdba673595','to jconrad@olivettemo.com'),
('stl-olivette','2026-11-28T05:43:38Z'::timestamptz,'portal_confirmed','Website form: fire department incident records (Sep–Oct 2026)','gmail:1a220ae38da8ca56',''),
('stl-olivette','2026-11-28T06:38:55Z'::timestamptz,'portal_confirmed','Website form: Olivette Fire Department public records','gmail:1a220e0d7a8cbf0b',''),
('stl-pagedale','2026-11-29T00:49:25Z'::timestamptz,'inquiry_sent','Monthly residential records availability','gmail:1a224c737e1e2aa8',''),
('stl-pagedale','2026-11-29T00:49:25Z'::timestamptz,'request_sent','Missouri Sunshine Law request for October 2026 residential records','gmail:1a224c738981ad55',''),
('stl-pine-lawn','2026-11-29T00:49:26Z'::timestamptz,'inquiry_sent','Monthly residential records availability','gmail:1a224c73b00c864f',''),
('stl-pine-lawn','2026-11-29T00:49:27Z'::timestamptz,'request_sent','Missouri Sunshine Law request for October 2026 residential records','gmail:1a224c7403b4b696',''),
('stl-normandy','2026-11-29T00:49:28Z'::timestamptz,'inquiry_sent','Monthly residential records availability','gmail:1a224c7428b6a706',''),
('stl-normandy','2026-11-29T00:49:28Z'::timestamptz,'request_sent','Missouri Sunshine Law request for October 2026 residential records','gmail:1a224c7449c4400f',''),
('stl-northwoods','2026-11-29T00:49:29Z'::timestamptz,'inquiry_sent','Monthly residential records availability','gmail:1a224c7478bf12e2',''),
('stl-northwoods','2026-11-29T00:49:29Z'::timestamptz,'request_sent','Missouri Sunshine Law request for October 2026 residential records','gmail:1a224c74868acda9','')
) v(muni_id, at, kind, subject, ref, detail)
where not exists (select 1 from muni_events x where x.muni_id = v.muni_id and x.kind = v.kind and x.ref = v.ref and x.at = v.at);

select (select count(*) from muni_events) events, (select count(distinct muni_id) from muni_events) cities_with_history;
