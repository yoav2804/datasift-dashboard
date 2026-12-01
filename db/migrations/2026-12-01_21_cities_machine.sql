-- 2026-12-01 · Cities machine: every city has a channel (email address or portal link), a pull cycle,
-- a log of every pull (requested -> received) and a stable list ID that follows its properties into texting and the Tracker.
-- Additive only. Nothing is deleted.
begin;

alter table municipalities
  add column if not exists source_id         text,         -- e.g. CITY_BLACK_JACK: the original-source ID every list from this city carries
  add column if not exists email_to          text,         -- where requests go when the channel is email
  add column if not exists portal_checked_at timestamptz,  -- last time someone logged in to the portal and checked
  add column if not exists last_requested_at timestamptz,
  add column if not exists last_received_at  timestamptz;

-- one row per request cycle: what period we asked for, how, when, and what came back
create table if not exists muni_pulls (
  list_id       text primary key,                 -- e.g. CITY_BLACK_JACK-2026-10 (source + first month covered)
  muni_id       text not null references municipalities(muni_id),
  period_from   date,
  period_to     date,
  channel       text,                              -- email | portal | website | web_form
  requested_at  timestamptz,
  received_at   timestamptz,
  status        text not null default 'requested' check (status in ('planned','requested','received','nothing','cancelled')),
  records       int,                               -- rows received (0 = answered, nothing in that period)
  file_id       text references muni_files(file_id),
  note          text,
  created_at    timestamptz not null default now()
);
create index if not exists muni_pulls_muni on muni_pulls (muni_id, requested_at desc);
alter table muni_pulls enable row level security;
alter table muni_files add column if not exists list_id text;

-- source IDs: one per city we work with
update municipalities set source_id = 'CITY_' || upper(regexp_replace(regexp_replace(muni_id, '^(stl|stc)-', ''), '[^a-z0-9]+', '_', 'g'))
where source_id is null and (profile_tier is not null or exists (select 1 from muni_files f where f.muni_id = municipalities.muni_id));

-- the same IDs as Tracker sources (kind municipality), so lists uploaded from a city are counted per city
insert into sources (source_id, name, kind, market_fips, procedure, update_frequency, url, notes)
select m.source_id, m.name || ' · city records (code violations etc.)', 'municipality', m.county_fips,
       coalesce(m.delivery, m.channel), case when m.cadence_days is not null then 'every ' || m.cadence_days || ' days' end, m.portal_url, 'Created by the Cities page'
from municipalities m where m.source_id is not null
on conflict (source_id) do nothing;

-- channels and portal links (from the cities' own replies)
update municipalities set channel='portal', portal_url='https://public.mygov.us/ballwin_mo' where name='Ballwin';
update municipalities set channel='portal', portal_url='https://cityofjenningsmo.nextrequest.com/' where name='Jennings';
update municipalities set channel='portal', portal_url='https://cityofberkeleymo.nextrequest.com/' where name='Berkeley';
update municipalities set channel='portal', portal_url='https://stcharlescitymo.justfoia.com/publicportal/home/newrequest' where name='St. Charles';
update municipalities set channel='web_form', portal_url='https://www.olivettemo.com/FormCenter/City-Clerk-10/Request-for-Public-Records-101' where name='Olivette';
update municipalities set channel='web_form', portal_url='https://www.stpetersmo.net/191/RecordsFingerprinting' where name='St. Peters';
update municipalities set portal_url='https://crevecoeur.onlama.com/' where name='Creve Coeur';
update municipalities set portal_url='https://seeclickfix.com/web_portal/RmDsk2Pm8fu8CmeqL4nSAeb4/issues/map' where name='Chesterfield';
update municipalities set portal_url='https://aca-prod.accela.com/slc' where muni_id='stl-county-collector';
update municipalities set channel='website' where muni_id in ('stl-hazelwood','stl-overland');
update municipalities set channel='email' where channel is null and profile_tier is not null;

-- where email requests go: the To of the last request we sent (Town and Country: the person who answered)
update municipalities m set email_to = x.to_addrs
from (select distinct on (muni_id) muni_id, to_addrs from muni_messages where direction='out' order by muni_id, at desc) x
where x.muni_id = m.muni_id and m.email_to is null;
update municipalities set email_to = 'MarkingCamutoR@town-and-country.org' where name='Town and Country';

-- pull history: every formal request we sent (email), plus what came back
insert into muni_pulls (list_id, muni_id, period_from, period_to, channel, requested_at, status, note)
select distinct on (m.muni_id) m.source_id || '-2026-10', m.muni_id, '2026-10-01', '2026-10-31', 'email', x.at, 'requested', x.subject
from muni_messages x join municipalities m using (muni_id)
where x.direction='out' and x.kind='request_sent' and m.source_id is not null
order by m.muni_id, x.at
on conflict (list_id) do nothing;

-- Black Jack and Edmundson answered with October data
update muni_pulls p set status='received', received_at=f.received_at, records=f.row_count, file_id=f.file_id
from muni_files f where f.muni_id=p.muni_id and f.period_month='2026-10-01' and p.list_id like '%-2026-10';
-- Hazelwood: the four monthly reports already loaded
insert into muni_pulls (list_id, muni_id, period_from, period_to, channel, requested_at, received_at, status, records, file_id)
select m.source_id || '-' || to_char(f.period_month,'YYYY-MM'), f.muni_id, f.period_month, (f.period_month + interval '1 month - 1 day')::date, 'website',
       f.received_at, f.received_at, 'received', f.row_count, f.file_id
from muni_files f join municipalities m using (muni_id) where f.muni_id='stl-hazelwood'
on conflict (list_id) do nothing;
update muni_files f set list_id = p.list_id from muni_pulls p where p.file_id = f.file_id and f.list_id is null;

update municipalities m set last_requested_at = x.r, last_received_at = x.g
from (select muni_id, max(requested_at) r, max(received_at) g from muni_pulls group by 1) x where x.muni_id = m.muni_id;

-- next pull date: free cities on their cycle; a city that has never sent data is due now
update municipalities set next_pull_at = case
    when last_received_at is not null then (last_received_at + make_interval(days => cadence_days))::date
    else current_date end
where profile_tier in ('top','free_slow');

commit;

-- applied right after: the two county offices get county source IDs (both collapsed to CITY_COUNTY_COLLECTOR above)
begin;
update sources set source_id='COUNTY_STL_COLLECTOR', name='St. Louis County Collector / Public Works · county records', kind='county', market_fips='29189' where source_id='CITY_COUNTY_COLLECTOR' and notes='Created by the Cities page';
insert into sources (source_id, name, kind, market_fips, notes) values ('COUNTY_STC_COLLECTOR','St. Charles County Collector · county records','county','29183','Created by the Cities page') on conflict (source_id) do nothing;
update muni_pulls set list_id = replace(list_id,'CITY_COUNTY_COLLECTOR','COUNTY_STL_COLLECTOR') where muni_id='stl-county-collector' and list_id like 'CITY_COUNTY_COLLECTOR%';
update municipalities set source_id = case muni_id when 'stl-county-collector' then 'COUNTY_STL_COLLECTOR' else 'COUNTY_STC_COLLECTOR' end where muni_id in ('stl-county-collector','stc-county-collector');
commit;

-- applied after review: Overland backfills from June; Berkeley's open portal request; the County's June request needs their signed form
update municipalities set backfill_from='2026-06-01' where muni_id='stl-overland';
insert into muni_pulls (list_id, muni_id, period_from, period_to, channel, requested_at, status, note)
values ('CITY_BERKELEY-2026-10','stl-berkeley','2026-10-01','2026-10-31','portal','2026-11-26T19:44:00Z','requested','NextRequest #26-734') on conflict (list_id) do nothing;
update muni_pulls set status='cancelled', note='County replied: sign and return their request form (Code Enforcement Public Information Request 26-0819). Not done yet.' where muni_id='stl-county-collector' and status='requested';
