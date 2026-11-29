-- 2026-11-29 · Municipal records intake (pilot: Hazelwood). New objects only; nothing existing is changed.
-- muni_files    one row per original file received (checksum, period, parser version, audit counts)
-- muni_records  one row per source line (native row/page kept), normalized address and status
-- muni_property_status  one row per municipality + address: history merged across files (first/last seen, latest status, counts)
-- muni_skip_queue       properties that qualify and are NOT already in our property base -> ready for skip trace
-- muni_matched          properties that qualify and ARE already in our property base (no skip trace; flag only)

create or replace function norm_addr(a text) returns text language sql immutable as $$
  select trim(regexp_replace(
    regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(
    regexp_replace(regexp_replace(regexp_replace(
      ' ' || regexp_replace(upper(coalesce(a, '')), '[^A-Z0-9 ]', ' ', 'g') || ' ',
      ' DRIVE ', ' DR ', 'g'), ' DRI ', ' DR ', 'g'), ' AVENUE ', ' AVE ', 'g'), ' STREET ', ' ST ', 'g'), ' LANE ', ' LN ', 'g'),
      ' COURT ', ' CT ', 'g'), ' CIRCLE ', ' CIR ', 'g'), ' PLACE ', ' PL ', 'g'), ' ROAD ', ' RD ', 'g'), ' BOULEVARD ', ' BLVD ', 'g'),
      ' TERRACE ', ' TER ', 'g'), ' PARKWAY ', ' PKWY ', 'g'),
    '\s+', ' ', 'g'))
$$;

create table if not exists muni_files (
  file_id          text primary key,             -- e.g. stl-hazelwood-2026-06
  muni_id          text not null references municipalities(muni_id),
  filename         text not null,
  sha256           text not null unique,         -- the same file is never loaded twice
  gmail_message_id text,
  period_month     date not null,                -- month the report covers
  received_at      timestamptz,
  parser_version   text not null,
  row_count        int not null,
  address_count    int not null,
  status_counts    jsonb not null default '{}',
  loaded_at        timestamptz not null default now()
);

create table if not exists muni_records (
  record_id      bigint generated always as identity primary key,
  file_id        text not null references muni_files(file_id),
  muni_id        text not null references municipalities(muni_id),
  source_row     int not null,                   -- row in the XLSX / line order in the PDF
  address_norm   text not null,
  event_date     date,
  status         text,                           -- fail | pass | citation | condemned | closed | incomplete
  violation_type text,
  ward           text,
  unique (file_id, source_row)
);
create index if not exists muni_records_addr on muni_records (muni_id, address_norm);
alter table muni_files enable row level security;
alter table muni_records enable row level security;

create or replace view muni_property_status with (security_invoker = on) as
with r as (select *, row_number() over (partition by muni_id, address_norm order by event_date desc, source_row desc) rn from muni_records)
select m.muni_id, m.address_norm,
  min(event_date) first_seen, max(event_date) last_seen, count(*) records, count(distinct file_id) files,
  count(*) filter (where status = 'fail') fails, count(*) filter (where status = 'citation') citations,
  count(*) filter (where status = 'condemned') condemned, count(*) filter (where status = 'pass') passes,
  max(status) filter (where rn = 1) latest_status, max(event_date) filter (where rn = 1) latest_date,
  array_agg(distinct violation_type) filter (where violation_type <> '' and violation_type <> 'Code Enforcement Re-Inspection' and violation_type <> 'Code Enforcement Inspection') violation_types
from r m group by 1, 2;

-- qualifies: anything condemned or cited, or the latest result is not a pass (open / failed / incomplete)
create or replace view muni_qualifying with (security_invoker = on) as
select s.*, (s.condemned > 0) as is_condemned, (s.citations > 0) as has_citation
from muni_property_status s
where s.condemned > 0 or s.citations > 0 or coalesce(s.latest_status, '') <> 'pass';

create or replace view muni_matched with (security_invoker = on) as
select q.*, p.property_id, p.address, p.city, p.zip
from muni_qualifying q
join municipalities mu on mu.muni_id = q.muni_id
join properties p on p.market_fips = mu.county_fips and norm_addr(p.address) = q.address_norm
  and (cardinality(mu.zips) = 0 or p.zip = any(mu.zips) or p.zip is null);

create or replace view muni_skip_queue with (security_invoker = on) as
select q.* from muni_qualifying q
where not exists (select 1 from muni_matched m where m.muni_id = q.muni_id and m.address_norm = q.address_norm);
