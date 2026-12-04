-- 2026-12-05 · City lists sent to texting (John): downloading a city's file for texting = sending it.
-- Each download freezes a batch: which properties and phones went, when, where. A property goes to texting once.
-- A re-download gives the same file. The Tracker reads the results per city and per pull through the phones.
-- Additive only. Nothing is deleted.
begin;

create table if not exists texting_batches (
  batch_id           text primary key,                 -- e.g. CITY_HAZELWOOD-TX-2026-12-04
  muni_id            text not null references municipalities(muni_id),
  platform           text not null default 'textivo' check (platform in ('textivo', 'ghl')),
  sent_at            timestamptz not null default now(),
  properties         int not null default 0,
  phones             int not null default 0,
  hot                int not null default 0,
  how                text not null default 'download' check (how in ('download', 'marked')),  -- marked = sent before this page existed
  note               text,
  downloads          int not null default 0,
  last_downloaded_at timestamptz,
  created_at         timestamptz not null default now()
);
create index if not exists texting_batches_muni on texting_batches (muni_id, sent_at desc);

create table if not exists texting_batch_rows (
  batch_id     text not null references texting_batches(batch_id),
  muni_id      text not null,
  address_norm text not null,
  pull_id      text,                                   -- the city pull (list ID) the property came from = DS Pull ID
  phones       text[] not null default '{}',
  ai_hot       boolean not null default false,
  contact      jsonb not null,                         -- the exact row of the file, so a re-download is identical
  primary key (batch_id, address_norm)
);
create unique index if not exists texting_batch_rows_once on texting_batch_rows (muni_id, address_norm);  -- a property is sent once
create index if not exists texting_batch_rows_pull on texting_batch_rows (pull_id);
alter table texting_batches enable row level security;
alter table texting_batch_rows enable row level security;

-- each city property -> the first pull (list ID) it appeared in
create or replace view muni_property_pull with (security_invoker = on) as
select distinct on (r.muni_id, r.address_norm) r.muni_id, r.address_norm, f.list_id as pull_id, f.period_month
from muni_records r join muni_files f using (file_id)
where f.list_id is not null
order by r.muni_id, r.address_norm, f.period_month, f.loaded_at;

-- results of city texting, one row per sent property: its phones' messages after the batch went out, and the contacts' outcomes
create or replace view city_texting_results with (security_invoker = on) as
with p as (
  select b.batch_id, b.muni_id, b.sent_at, r.address_norm, r.pull_id, right(regexp_replace(ph, '\D', '', 'g'), 10) as ph
  from texting_batches b join texting_batch_rows r using (batch_id) cross join unnest(r.phones) as ph),
m as (
  select right(regexp_replace(phone, '\D', '', 'g'), 10) as ph, contact_id, direction, status, sent_at
  from message_events where phone is not null),
x as (
  select p.batch_id, p.muni_id, p.pull_id, p.address_norm, min(p.sent_at) as sent_at,
    coalesce(bool_or(m.direction = 'outbound'), false) as texted,
    coalesce(bool_or(m.direction = 'outbound' and m.status = 'delivered'), false) as delivered,
    coalesce(bool_or(m.direction = 'outbound' and m.status in ('failed', 'undelivered')), false) as failed,
    coalesce(bool_or(m.direction = 'inbound'), false) as replied,
    array_remove(array_agg(distinct m.contact_id), null) as contact_ids
  from p left join m on m.ph = p.ph and m.sent_at >= p.sent_at - interval '1 day'
  group by 1, 2, 3, 4)
select x.*,
  coalesce((select array_agg(distinct o.event) from outcomes o
            where o.ghl_contact_id = any (x.contact_ids) and o.occurred_at >= x.sent_at - interval '1 day'), '{}') as events
from x;

commit;
