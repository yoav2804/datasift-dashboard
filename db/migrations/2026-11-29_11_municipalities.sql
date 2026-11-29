-- 2026-11-29 · Municipality registry for First-to-Market records (code violations, vacant, condemned, tax).
-- New tables only. Nothing existing is changed. Seeded with every municipality in St. Louis County and St. Charles County,
-- the two county offices, unincorporated areas, the City of St. Louis, and the request history found in Gmail up to Nov 28.
-- ZIPs per municipality are approximate (primary postal ZIPs) and can be edited.
create table if not exists municipalities (
  muni_id      text primary key,
  name         text not null,
  county_fips  text not null,
  kind         text not null default 'city',          -- city | unincorporated | county_office
  zips         text[] not null default '{}',
  tier         text not null default 'unknown' check (tier in ('A','B','C','D','unknown')),
  -- A self-serve (portal / open data / export), B standing arrangement (they send it regularly), C request each time, D no data / not worth it
  channel      text,                                   -- email | portal | web_form | open_data | phone
  portal_url   text,
  contacts     jsonb not null default '[]',            -- [{email, status: ok | bounced... }]
  data_types   text[] not null default '{}',         -- code_violations, vacant, condemned, rental, occupancy, liens, tax_delinquent ...
  formats      text,
  fees         text,
  cadence_days int not null default 30,
  notes        text,
  updated_at   timestamptz not null default now()
);
create table if not exists muni_events (
  event_id   bigint generated always as identity primary key,
  muni_id    text not null references municipalities(muni_id),
  at         timestamptz not null,
  kind       text not null,     -- inquiry_sent | request_sent | auto_reply | portal_confirmed | reply | bounce | fee_requested | records_received | follow_up_sent | closed
  subject    text,
  ref        text,              -- request number, address or email id
  detail     text,
  created_at timestamptz not null default now()
);
create index if not exists muni_events_muni_at on muni_events (muni_id, at desc);
alter table municipalities enable row level security;
alter table muni_events enable row level security;

insert into municipalities (muni_id, name, county_fips, kind, zips) values
('stl-ballwin','Ballwin','29189','city',array['63011','63021']::text[]),
('stl-bella-villa','Bella Villa','29189','city',array['63125']::text[]),
('stl-bellefontaine-neighbors','Bellefontaine Neighbors','29189','city',array['63137','63138']::text[]),
('stl-bellerive-acres','Bellerive Acres','29189','city',array['63121']::text[]),
('stl-bel-nor','Bel-Nor','29189','city',array['63121']::text[]),
('stl-bel-ridge','Bel-Ridge','29189','city',array['63121']::text[]),
('stl-berkeley','Berkeley','29189','city',array['63134','63140']::text[]),
('stl-beverly-hills','Beverly Hills','29189','city',array['63121']::text[]),
('stl-black-jack','Black Jack','29189','city',array['63033']::text[]),
('stl-breckenridge-hills','Breckenridge Hills','29189','city',array['63114']::text[]),
('stl-brentwood','Brentwood','29189','city',array['63144']::text[]),
('stl-bridgeton','Bridgeton','29189','city',array['63044']::text[]),
('stl-calverton-park','Calverton Park','29189','city',array['63135']::text[]),
('stl-champ','Champ','29189','city',array['63045']::text[]),
('stl-charlack','Charlack','29189','city',array['63114']::text[]),
('stl-chesterfield','Chesterfield','29189','city',array['63005','63017']::text[]),
('stl-clarkson-valley','Clarkson Valley','29189','city',array['63005']::text[]),
('stl-clayton','Clayton','29189','city',array['63105']::text[]),
('stl-cool-valley','Cool Valley','29189','city',array['63121']::text[]),
('stl-country-club-hills','Country Club Hills','29189','city',array['63121']::text[]),
('stl-country-life-acres','Country Life Acres','29189','city',array['63131']::text[]),
('stl-crestwood','Crestwood','29189','city',array['63126']::text[]),
('stl-creve-coeur','Creve Coeur','29189','city',array['63141']::text[]),
('stl-crystal-lake-park','Crystal Lake Park','29189','city',array['63131']::text[]),
('stl-dellwood','Dellwood','29189','city',array['63136']::text[]),
('stl-des-peres','Des Peres','29189','city',array['63131']::text[]),
('stl-edmundson','Edmundson','29189','city',array['63134']::text[]),
('stl-ellisville','Ellisville','29189','city',array['63011','63021']::text[]),
('stl-eureka','Eureka','29189','city',array['63025']::text[]),
('stl-fenton','Fenton','29189','city',array['63026']::text[]),
('stl-ferguson','Ferguson','29189','city',array['63135','63136']::text[]),
('stl-flordell-hills','Flordell Hills','29189','city',array['63136']::text[]),
('stl-florissant','Florissant','29189','city',array['63031','63033','63034']::text[]),
('stl-frontenac','Frontenac','29189','city',array['63131']::text[]),
('stl-glen-echo-park','Glen Echo Park','29189','city',array['63121']::text[]),
('stl-glendale','Glendale','29189','city',array['63122']::text[]),
('stl-grantwood-village','Grantwood Village','29189','city',array['63123']::text[]),
('stl-green-park','Green Park','29189','city',array['63123']::text[]),
('stl-greendale','Greendale','29189','city',array['63121']::text[]),
('stl-hanley-hills','Hanley Hills','29189','city',array['63133']::text[]),
('stl-hazelwood','Hazelwood','29189','city',array['63042']::text[]),
('stl-hillsdale','Hillsdale','29189','city',array['63121']::text[]),
('stl-huntleigh','Huntleigh','29189','city',array['63131']::text[]),
('stl-jennings','Jennings','29189','city',array['63136']::text[]),
('stl-kinloch','Kinloch','29189','city',array['63140']::text[]),
('stl-kirkwood','Kirkwood','29189','city',array['63122']::text[]),
('stl-ladue','Ladue','29189','city',array['63124']::text[]),
('stl-lakeshire','Lakeshire','29189','city',array['63123']::text[]),
('stl-mackenzie','Mackenzie','29189','city',array['63123']::text[]),
('stl-manchester','Manchester','29189','city',array['63011','63021']::text[]),
('stl-maplewood','Maplewood','29189','city',array['63143']::text[]),
('stl-marlborough','Marlborough','29189','city',array['63119']::text[]),
('stl-maryland-heights','Maryland Heights','29189','city',array['63043']::text[]),
('stl-moline-acres','Moline Acres','29189','city',array['63136']::text[]),
('stl-normandy','Normandy','29189','city',array['63121']::text[]),
('stl-northwoods','Northwoods','29189','city',array['63121']::text[]),
('stl-norwood-court','Norwood Court','29189','city',array['63121']::text[]),
('stl-oakland','Oakland','29189','city',array['63122']::text[]),
('stl-olivette','Olivette','29189','city',array['63132']::text[]),
('stl-overland','Overland','29189','city',array['63114']::text[]),
('stl-pacific','Pacific','29189','city',array['63069']::text[]),
('stl-pagedale','Pagedale','29189','city',array['63133']::text[]),
('stl-pasadena-hills','Pasadena Hills','29189','city',array['63121']::text[]),
('stl-pasadena-park','Pasadena Park','29189','city',array['63121']::text[]),
('stl-pine-lawn','Pine Lawn','29189','city',array['63120']::text[]),
('stl-richmond-heights','Richmond Heights','29189','city',array['63117']::text[]),
('stl-riverview','Riverview','29189','city',array['63137']::text[]),
('stl-rock-hill','Rock Hill','29189','city',array['63119']::text[]),
('stl-st-ann','St. Ann','29189','city',array['63074']::text[]),
('stl-st-john','St. John','29189','city',array['63114']::text[]),
('stl-shrewsbury','Shrewsbury','29189','city',array['63119']::text[]),
('stl-sunset-hills','Sunset Hills','29189','city',array['63127']::text[]),
('stl-sycamore-hills','Sycamore Hills','29189','city',array['63114']::text[]),
('stl-town-and-country','Town and Country','29189','city',array['63017','63131']::text[]),
('stl-twin-oaks','Twin Oaks','29189','city',array['63021']::text[]),
('stl-university-city','University City','29189','city',array['63130']::text[]),
('stl-uplands-park','Uplands Park','29189','city',array['63121']::text[]),
('stl-valley-park','Valley Park','29189','city',array['63088']::text[]),
('stl-velda-city','Velda City','29189','city',array['63120']::text[]),
('stl-velda-village-hills','Velda Village Hills','29189','city',array['63121']::text[]),
('stl-vinita-park','Vinita Park','29189','city',array['63114']::text[]),
('stl-warson-woods','Warson Woods','29189','city',array['63122']::text[]),
('stl-webster-groves','Webster Groves','29189','city',array['63119']::text[]),
('stl-wellston','Wellston','29189','city',array['63133']::text[]),
('stl-westwood','Westwood','29189','city',array['63131']::text[]),
('stl-wilbur-park','Wilbur Park','29189','city',array['63123']::text[]),
('stl-wildwood','Wildwood','29189','city',array['63011','63038','63040']::text[]),
('stl-winchester','Winchester','29189','city',array['63021']::text[]),
('stl-woodson-terrace','Woodson Terrace','29189','city',array['63134']::text[]),
('stc-st-charles','St. Charles','29183','city',array['63301','63303','63304']::text[]),
('stc-o-fallon','O''Fallon','29183','city',array['63366','63368']::text[]),
('stc-st-peters','St. Peters','29183','city',array['63376']::text[]),
('stc-wentzville','Wentzville','29183','city',array['63385']::text[]),
('stc-lake-saint-louis','Lake Saint Louis','29183','city',array['63367']::text[]),
('stc-cottleville','Cottleville','29183','city',array['63304']::text[]),
('stc-dardenne-prairie','Dardenne Prairie','29183','city',array['63368']::text[]),
('stc-weldon-spring','Weldon Spring','29183','city',array['63304']::text[]),
('stc-weldon-spring-heights','Weldon Spring Heights','29183','city',array['63304']::text[]),
('stc-foristell','Foristell','29183','city',array['63348']::text[]),
('stc-st-paul','St. Paul','29183','city',array['63366']::text[]),
('stc-augusta','Augusta','29183','city',array['63332']::text[]),
('stc-new-melle','New Melle','29183','city',array['63365']::text[]),
('stc-flint-hill','Flint Hill','29183','city',array['63346']::text[]),
('stc-josephville','Josephville','29183','city',array['63385']::text[]),
('stc-west-alton','West Alton','29183','city',array['63386']::text[]),
('stc-portage-des-sioux','Portage Des Sioux','29183','city',array['63373']::text[]),
('stl-unincorporated','Unincorporated St. Louis County (Public Works / NextRequest)','29189','unincorporated',array['63123','63125','63128','63129','63136','63138','63033','63034']::text[]),
('stl-county-collector','St. Louis County Collector of Revenue (delinquent taxes)','29189','county_office',array[]::text[]),
('stc-unincorporated','Unincorporated St. Charles County (Community Development)','29183','unincorporated',array['63341','63348','63332','63386']::text[]),
('stc-county-collector','St. Charles County Collector of Revenue (delinquent taxes)','29183','county_office',array[]::text[]),
('stl-city','City of St. Louis (Building Division open data + GovQA)','29510','city',array['63101','63102','63103','63104','63106','63107','63108','63109','63110','63111','63112','63113','63115','63116','63118','63120','63139','63147']::text[])
on conflict (muni_id) do nothing;
update municipalities set contacts = '[{"email": "cityclerk@florissantmo.com", "status": "ok"}, {"email": "publicworks@florissantmo.com", "status": "ok"}]'::jsonb where muni_id = 'stl-florissant';
update municipalities set contacts = '[{"email": "sbrown@cityofjennings.org", "status": "ok"}, {"email": "drobinson@cityofjennings.org", "status": "ok"}]'::jsonb where muni_id = 'stl-jennings';
update municipalities set contacts = '[{"email": "lroberson@cityofdellwoodmo.com", "status": "ok"}, {"email": "twilson@cityofdellwoodmo.com", "status": "ok"}]'::jsonb where muni_id = 'stl-dellwood';
update municipalities set contacts = '[{"email": "lreese@ucitymo.org", "status": "ok"}, {"email": "cchandler@ucitymo.org", "status": "ok"}, {"email": "inspections@ucitymo.org", "status": "ok"}]'::jsonb where muni_id = 'stl-university-city';
update municipalities set contacts = '[{"email": "jheitman@cityofbn.com", "status": "ok"}, {"email": "bfnbuildingdept@cityofbn.com", "status": "ok"}, {"email": "blancaster@cityofbn.com", "status": "ok"}]'::jsonb where muni_id = 'stl-bellefontaine-neighbors';
update municipalities set contacts = '[{"email": "cityclerk@cityofblackjack.com", "status": "ok"}, {"email": "codeenforcement@cityofblackjack.com", "status": "ok"}, {"email": "deputycourtclerk@cityofblackjack.com", "status": "ok"}]'::jsonb where muni_id = 'stl-black-jack';
update municipalities set contacts = '[{"email": "publicworks@molineacres.org", "status": "ok"}, {"email": "rroddy@molineacres.org", "status": "ok"}, {"email": "mdeshay@molineacres.org", "status": "ok"}]'::jsonb where muni_id = 'stl-moline-acres';
update municipalities set contacts = '[{"email": "cityhall@riverviewmo.org", "status": "ok"}]'::jsonb where muni_id = 'stl-riverview';
update municipalities set contacts = '[{"email": "mconley@stannmo.org", "status": "ok"}, {"email": "bvogel@stannmo.org", "status": "ok"}, {"email": "jfossell@stannmo.org", "status": "ok"}]'::jsonb where muni_id = 'stl-st-ann';
update municipalities set contacts = '[{"email": "wbales@cityofstjohn.org", "status": "ok"}, {"email": "cwellington@cityofstjohn.org", "status": "ok"}, {"email": "vmanuele@cityofstjohn.org", "status": "ok"}]'::jsonb where muni_id = 'stl-st-john';
update municipalities set contacts = '[{"email": "swarren@breckenridge-hills.mo.us", "status": "ok"}, {"email": "jnavratil@breckenridge-hills.mo.us", "status": "ok"}]'::jsonb where muni_id = 'stl-breckenridge-hills';
update municipalities set contacts = '[{"email": "spiel@woodsonterrace.net", "status": "ok"}, {"email": "dhill@woodsonterrace.net", "status": "ok"}, {"email": "mpelsor@woodsonterrace.net", "status": "ok"}]'::jsonb where muni_id = 'stl-woodson-terrace';
update municipalities set contacts = '[{"email": "rphelps@cityofedmundson.com", "status": "ok"}, {"email": "cnunn@cityofedmundson.com", "status": "ok"}]'::jsonb where muni_id = 'stl-edmundson';
update municipalities set contacts = '[{"email": "toneil@fergusoncity.com", "status": "ok"}, {"email": "information@fergusoncity.com", "status": "ok"}]'::jsonb where muni_id = 'stl-ferguson';
update municipalities set contacts = '[{"email": "permits@stlouiscountymo.gov", "status": "ok"}, {"email": "propertycomplaints@stlouiscountymo.gov", "status": "bounced: address does not exist"}]'::jsonb where muni_id = 'stl-unincorporated';
update municipalities set contacts = '[{"email": "collector@stlouiscountymo.gov", "status": "ok"}, {"email": "revenue.admin@stlouiscountymo.gov", "status": "ok"}]'::jsonb where muni_id = 'stl-county-collector';
update municipalities set contacts = '[{"email": "kimberly.hudson@stcharlescitymo.gov", "status": "ok"}, {"email": "john.boyer@stcharlescitymo.gov", "status": "ok"}, {"email": "gisdivision@stcharlescitymo.gov", "status": "ok"}, {"email": "anne.murphy@stcharlescitymo.gov", "status": "bounced: address does not exist"}]'::jsonb where muni_id = 'stc-st-charles';
update municipalities set contacts = '[{"email": "bbacher@ofallonmo.gov", "status": "ok"}, {"email": "kcrabtree@ofallonmo.gov", "status": "ok"}, {"email": "cgaw@ofallonmo.gov", "status": "ok"}]'::jsonb where muni_id = 'stc-o-fallon';
update municipalities set contacts = '[{"email": "llschroeder@stpetersmo.net", "status": "ok"}, {"email": "permits@stpetersmo.net", "status": "ok"}]'::jsonb where muni_id = 'stc-st-peters';
update municipalities set contacts = '[{"email": "kathryn.bowman@wentzvillemo.gov", "status": "ok"}, {"email": "carol.horn@wentzvillemo.gov", "status": "ok"}, {"email": "dale.nicolas@wentzvillemo.gov", "status": "bounced: address does not exist"}]'::jsonb where muni_id = 'stc-wentzville';
update municipalities set contacts = '[{"email": "ddaniel@lakesaintlouis.com", "status": "ok"}, {"email": "janine.orf@lakesaintlouismo.gov", "status": "ok"}, {"email": "andrew.stanislav@lakesaintlouismo.gov", "status": "ok"}, {"email": "rwinchester@lakesaintlouis.com", "status": "blocked by the server (access denied)"}]'::jsonb where muni_id = 'stc-lake-saint-louis';
update municipalities set contacts = '[{"email": "mmcbride@sccmo.org", "status": "ok"}]'::jsonb where muni_id = 'stc-county-collector';
update municipalities set tier = 'A', channel = 'open_data', portal_url = 'https://www.stlouis-mo.gov/data/', data_types = array['code_violations','vacant','condemned','inspections','311'] where muni_id = 'stl-city' and tier = 'unknown';
update municipalities set tier = 'D', channel = 'email', notes = 'Collector: no monthly delinquent report and no custom reports; data is online at StCharlesMoCollector.com (check what can be downloaded).' where muni_id = 'stc-county-collector' and tier = 'unknown';
update municipalities set channel = 'portal', portal_url = 'https://stlouiscountymo.nextrequest.com' where muni_id in ('stl-unincorporated') and channel is null;
update municipalities set channel = 'portal' where muni_id in ('stl-berkeley','stl-ferguson','stc-st-charles') and channel is null;
update municipalities set channel = 'web_form' where muni_id = 'stc-st-peters' and channel is null;
update municipalities set channel = 'email' where channel is null and contacts <> '[]'::jsonb;

insert into muni_events (muni_id, at, kind, subject, ref, detail)
select * from (values
('stl-florissant','2026-11-26T20:00:00Z'::timestamptz,'inquiry_sent','Monthly Public Records – Available Data and Collection Process','','time approximate (Nov 26 batch)'),
('stl-jennings','2026-11-26T20:00:00Z'::timestamptz,'inquiry_sent','Monthly Public Records – Available Data and Collection Process','','time approximate (Nov 26 batch)'),
('stl-dellwood','2026-11-26T20:00:00Z'::timestamptz,'inquiry_sent','Monthly Public Records – Available Data and Collection Process','','time approximate (Nov 26 batch)'),
('stl-dellwood','2026-11-26T20:00:00Z'::timestamptz,'request_sent','Missouri Sunshine Law Request – October 2026 Property Records','','time approximate (Nov 26 batch)'),
('stl-university-city','2026-11-26T20:00:00Z'::timestamptz,'inquiry_sent','Monthly Public Records – Available Data and Collection Process','','time approximate (Nov 26 batch)'),
('stl-bellefontaine-neighbors','2026-11-26T20:00:00Z'::timestamptz,'inquiry_sent','Monthly Public Records – Available Data and Collection Process','','time approximate (Nov 26 batch)'),
('stl-bellefontaine-neighbors','2026-11-26T20:00:00Z'::timestamptz,'request_sent','Missouri Sunshine Law Request – October 2026 Property Records','','time approximate (Nov 26 batch)'),
('stl-black-jack','2026-11-26T20:00:00Z'::timestamptz,'inquiry_sent','Monthly Public Records – Available Data and Collection Process','','time approximate (Nov 26 batch)'),
('stl-black-jack','2026-11-26T20:00:00Z'::timestamptz,'request_sent','Missouri Sunshine Law Request – October 2026 Property Records','','time approximate (Nov 26 batch)'),
('stl-moline-acres','2026-11-26T20:00:00Z'::timestamptz,'inquiry_sent','Monthly Public Records – Available Data and Collection Process','','time approximate (Nov 26 batch)'),
('stl-moline-acres','2026-11-26T20:00:00Z'::timestamptz,'request_sent','Missouri Sunshine Law Request – October 2026 Property Records','','time approximate (Nov 26 batch)'),
('stl-riverview','2026-11-26T20:00:00Z'::timestamptz,'inquiry_sent','Monthly Public Records – Available Data and Collection Process','','time approximate (Nov 26 batch)'),
('stl-riverview','2026-11-26T20:00:00Z'::timestamptz,'request_sent','Missouri Sunshine Law Request – October 2026 Property Records','','time approximate (Nov 26 batch)'),
('stl-st-ann','2026-11-26T20:00:00Z'::timestamptz,'inquiry_sent','Monthly Public Records – Available Data and Collection Process','','time approximate (Nov 26 batch)'),
('stl-st-ann','2026-11-26T20:00:00Z'::timestamptz,'request_sent','Missouri Sunshine Law Request – October 2026 Property Records','','time approximate (Nov 26 batch)'),
('stl-st-john','2026-11-26T20:00:00Z'::timestamptz,'inquiry_sent','Monthly Public Records – Available Data and Collection Process','','time approximate (Nov 26 batch)'),
('stl-st-john','2026-11-26T20:00:00Z'::timestamptz,'request_sent','Missouri Sunshine Law Request – October 2026 Property Records','','time approximate (Nov 26 batch)'),
('stl-breckenridge-hills','2026-11-26T20:00:00Z'::timestamptz,'inquiry_sent','Monthly Public Records – Available Data and Collection Process','','time approximate (Nov 26 batch)'),
('stl-breckenridge-hills','2026-11-26T20:00:00Z'::timestamptz,'request_sent','Missouri Sunshine Law Request – October 2026 Property Records','','time approximate (Nov 26 batch)'),
('stl-woodson-terrace','2026-11-26T20:00:00Z'::timestamptz,'inquiry_sent','Monthly Public Records – Available Data and Collection Process','','time approximate (Nov 26 batch)'),
('stl-woodson-terrace','2026-11-26T20:00:00Z'::timestamptz,'request_sent','Missouri Sunshine Law Request – October 2026 Property Records','','time approximate (Nov 26 batch)'),
('stl-edmundson','2026-11-26T20:00:00Z'::timestamptz,'request_sent','Missouri Sunshine Law Request – October 2026 Property Records','','time approximate; request letter attached'),
('stl-jennings','2026-11-26T20:00:00Z'::timestamptz,'auto_reply','Automatic reply','drobinson@',''),
('stl-dellwood','2026-11-26T20:00:00Z'::timestamptz,'auto_reply','Automatic reply','twilson@',''),
('stl-black-jack','2026-11-26T20:00:00Z'::timestamptz,'auto_reply','Automatic reply','deputycourtclerk@',''),
('stl-ferguson','2026-10-29T16:05:13Z'::timestamptz,'closed','Ferguson NextRequest #26-326 closed','#26-326','closed by the city: no response from us in 90 days'),
('stl-ferguson','2026-11-26T20:00:00Z'::timestamptz,'inquiry_sent','Code Enforcement Records – Cost-Effective Monthly Access','','time approximate'),
('stl-berkeley','2026-11-26T19:44:16Z'::timestamptz,'portal_confirmed','City of Berkeley NextRequest #26-734 submitted','#26-734',''),
('stl-unincorporated','2026-11-26T21:13:00Z'::timestamptz,'inquiry_sent','Monthly Countywide Public Records – Data Availability and Municipal Coverage','',''),
('stl-unincorporated','2026-11-26T21:13:18Z'::timestamptz,'bounce','propertycomplaints@ does not exist','propertycomplaints@stlouiscountymo.gov',''),
('stl-unincorporated','2026-11-26T21:14:00Z'::timestamptz,'auto_reply','Thank you for your submission to permits@stlouiscountymo.gov','permits@',''),
('stl-unincorporated','2026-11-27T00:32:29Z'::timestamptz,'portal_confirmed','St. Louis County NextRequest #26-21648 submitted','#26-21648',''),
('stl-county-collector','2026-11-27T00:26:54Z'::timestamptz,'request_sent','Re: Missouri Sunshine Law Request (follow-up to June 22 email)','collector@','no reply to the June 22 email either'),
('stl-county-collector','2026-11-27T00:29:32Z'::timestamptz,'inquiry_sent','Monthly delinquent real estate tax records for St. Louis County','revenue.admin@',''),
('stc-st-charles','2026-11-27T07:11:08Z'::timestamptz,'portal_confirmed','City of Saint Charles JustFOIA PRR2026-580 confirmed','PRR2026-580',''),
('stc-st-charles','2026-11-27T20:07:00Z'::timestamptz,'inquiry_sent','Monthly Public Records – Data Availability and Collection Process (sent twice)','',''),
('stc-st-charles','2026-11-27T20:07:58Z'::timestamptz,'bounce','anne.murphy@ does not exist','anne.murphy@stcharlescitymo.gov',''),
('stc-st-charles','2026-11-27T20:08:30Z'::timestamptz,'auto_reply','Automatic reply','kimberly.hudson@',''),
('stc-o-fallon','2026-11-27T20:00:00Z'::timestamptz,'request_sent','Missouri Sunshine Law Request – October 2026 Property Records','','time approximate'),
('stc-o-fallon','2026-11-27T20:00:00Z'::timestamptz,'inquiry_sent','Monthly Public Records – CitizenServe and Code Enforcement Data','','time approximate'),
('stc-st-peters','2026-11-27T20:00:00Z'::timestamptz,'inquiry_sent','Monthly Public Records – Property Maintenance and Code Enforcement Data','','time approximate'),
('stc-st-peters','2026-11-27T20:00:00Z'::timestamptz,'auto_reply','Automatic reply','llschroeder@',''),
('stc-st-peters','2026-11-27T20:31:20Z'::timestamptz,'portal_confirmed','St. Peters website form: Request a Public Record (October 2026)','web form',''),
('stc-wentzville','2026-11-27T20:32:00Z'::timestamptz,'inquiry_sent','Monthly Public Records – Property Maintenance and Code Enforcement Data','',''),
('stc-wentzville','2026-11-27T20:32:51Z'::timestamptz,'bounce','dale.nicolas@ does not exist','dale.nicolas@wentzvillemo.gov',''),
('stc-wentzville','2026-11-27T20:39:00Z'::timestamptz,'request_sent','Missouri Sunshine Law Request – October 2026 Property Records','',''),
('stc-lake-saint-louis','2026-11-27T20:42:00Z'::timestamptz,'request_sent','Missouri Sunshine Law Request – Property Records and Recurring Data Access','',''),
('stc-lake-saint-louis','2026-11-27T20:42:11Z'::timestamptz,'bounce','rwinchester@ blocked','rwinchester@lakesaintlouis.com',''),
('stc-county-collector','2026-11-27T00:24:28Z'::timestamptz,'inquiry_sent','Monthly delinquent real estate tax records for St. Charles County','mmcbride@',''),
('stc-county-collector','2026-11-27T09:18:00Z'::timestamptz,'reply','Collector replied','mmcbride@','Taxes become delinquent Jan 1 of the following year. Data online at StCharlesMoCollector.com. No monthly delinquent report; no custom reports.')
) v(muni_id, at, kind, subject, ref, detail)
where not exists (select 1 from muni_events);

select (select count(*) from municipalities) municipalities, (select count(*) from municipalities where contacts <> '[]'::jsonb) contacted, (select count(*) from muni_events) events;
