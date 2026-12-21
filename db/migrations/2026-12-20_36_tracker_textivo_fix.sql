-- 2026-12-20 · Tracker fixes + a lighter Textivo refresh (John).
-- Additive only. Nothing is deleted. Old outcomes stay as they are.
--
-- Bugs fixed
--  1. Textivo lists showed "Texted" = "Replied" (100% reply rate, doors per lead far too good): a door only counted as
--     contacted once it replied, because 'contacted' came only from replies, opt-outs and the pipeline.
--     Now every DELIVERED Textivo message to an exported number is a 'contacted' event, like GHL's Initial Outreach stage.
--  2. Textivo wrong numbers were never counted: contacts whose lead stage is wrong_number now give a 'wrong_number' event.
--  3. City lists showed 0 texted / 0 results: the live view city_texting_results scanned every message with a regexp and
--     ran a sub-query per row; it timed out and the page swallowed the error. Results are now computed by refresh_city_texting()
--     into a small table (city_texting_cache) and matched by phone, including Textivo replies, stages and opt-outs
--     (Textivo events carry no GHL contact id, so the old match by contact id never found them).
--
-- Lighter
--  4. refresh_textivo(p_since) only processes what the sync fetched since p_since (the run's start) instead of the whole
--     copy every 90 seconds. refresh_textivo() with no argument still does everything (used once below).
--  5. Indexes for the joins the Tracker views do on every page load (phone + direction + time, opt-outs by phone).

begin;

-- 5. indexes ---------------------------------------------------------------------------------------------------------------
alter table message_events add column if not exists phone10 text
  generated always as (right(regexp_replace(coalesce(phone, ''), '\D', '', 'g'), 10)) stored;
create index if not exists message_events_phone_dir_time on message_events (phone, direction, sent_at);
create index if not exists message_events_phone10 on message_events (phone10, direction, sent_at);
create index if not exists message_events_synced on message_events (platform, synced_at);
create index if not exists textivo_raw_optout_phone on textivo_raw ((data->>'phone')) where kind = 'opt_out';
create index if not exists textivo_raw_contact_phone on textivo_raw ((data->>'phone')) where kind = 'contact';
create index if not exists export_rows_phone_new on export_rows (phone) where bucket = 'new';

-- 1, 2, 4. Textivo -> Tracker ----------------------------------------------------------------------------------------------
drop function if exists refresh_textivo();
create or replace function refresh_textivo(p_since timestamptz default null) returns json
language plpgsql set search_path = public set statement_timeout = '240s' as $$
declare n_msg int; n_imp int; n_out int; n_city int;
begin
  insert into message_events (platform, message_id, contact_id, phone, direction, status, error, sent_at, raw, synced_at)
  select 'textivo', ext_id, data->>'contactId',
         case when data->>'direction' = 'outbound' then data->>'to' else data->>'from' end,
         data->>'direction', data->>'status', nullif(data->>'error', ''),
         coalesce(data->>'sentAt', data->>'createdAt')::timestamptz,
         jsonb_build_object('campaignId', data->>'campaignId', 'segments', data->'segments', 'heldReason', data->>'heldReason'), now()
  from textivo_raw where kind = 'message' and (p_since is null or fetched_at >= p_since)
  on conflict (platform, message_id) do update
    set status = excluded.status, error = excluded.error, sent_at = excluded.sent_at, raw = excluded.raw,
        contact_id = coalesce(excluded.contact_id, message_events.contact_id), synced_at = excluded.synced_at
    where message_events.status is distinct from excluded.status or message_events.error is distinct from excluded.error
       or message_events.contact_id is null;
  get diagnostics n_msg = row_count;

  with m as (
    select r.row_id, min((c.data->>'createdAt')::timestamptz) as added
    from export_rows r
    join export_batches b on b.batch_id = r.batch_id and b.approved and b.voided_at is null
    join textivo_raw c on c.kind = 'contact' and c.data->>'phone' = r.phone
    where r.bucket = 'new' and r.imported_at is null and (c.data->>'createdAt')::timestamptz >= b.created_at - interval '1 day'
      and (p_since is null or c.fetched_at >= p_since)
    group by r.row_id)
  update export_rows r set imported_at = m.added from m where r.row_id = m.row_id;
  get diagnostics n_imp = row_count;
  with f as (select batch_id, min(imported_at) as first from export_rows where imported_at is not null group by batch_id)
  update export_batches b set imported_to_ghl_at = f.first from f where b.batch_id = f.batch_id and b.imported_to_ghl_at is null;

  with ev as (
    -- pipeline stages
    select 'txv:' || (o.data->>'id') as oid, o.data->>'contactId' as cid, coalesce(o.data->>'contactPhone', c.data->>'phone') as phone,
           o.data->>'stageName' as stage, coalesce((o.data->>'createdAt')::timestamptz, now()) as at, e
    from textivo_raw o left join textivo_raw c on c.kind = 'contact' and c.ext_id = o.data->>'contactId'
    cross join lateral unnest(case o.data->>'stageName'
      when 'Interested' then array['contacted','replied','interested']
      when 'Qualified' then array['contacted','replied','interested','qualified']
      when 'Appointment Set' then array['contacted','replied','interested','qualified']
      when 'Appointment Completed' then array['contacted','replied','interested','qualified']
      when 'Offer Made' then array['contacted','replied','interested','qualified']
      when 'Under Contract' then array['contacted','replied','interested','qualified','contract']
      when 'Closed' then array['contacted','replied','interested','qualified','contract','closed']
      else array['contacted','replied'] end) as e
    where o.kind = 'opportunity' and (p_since is null or o.fetched_at >= p_since)
    union all
    -- lead stage on the contact (qualified without an opportunity, wrong numbers)
    select 'txv-stage:' || c.ext_id, c.ext_id, c.data->>'phone', 'Lead stage ' || (c.data->>'leadStage'),
           coalesce((c.data->>'updatedAt')::timestamptz, (c.data->>'createdAt')::timestamptz, now()), e
    from textivo_raw c cross join lateral unnest(case c.data->>'leadStage'
      when 'wrong_number' then array['contacted','replied','wrong_number']
      when 'interested' then array['contacted','replied','interested']
      when 'qualified' then array['contacted','replied','interested','qualified']
      when 'meeting_booked' then array['contacted','replied','interested','qualified']
      else array[]::text[] end) as e
    where c.kind = 'contact' and (p_since is null or c.fetched_at >= p_since)
    union all
    -- 1. a delivered message = the door was contacted
    select 'txv-sent:' || phone, min(contact_id), phone, 'Texted', min(sent_at), 'contacted'
    from message_events
    where platform = 'textivo' and direction = 'outbound' and status in ('delivered', 'read')
      and (p_since is null or synced_at >= p_since)
    group by phone
    union all
    select 'txv-reply:' || phone, min(contact_id), phone, 'Replied', min(sent_at), x
    from message_events cross join unnest(array['contacted','replied']) as x
    where platform = 'textivo' and direction = 'inbound' and status = 'received' and (p_since is null or synced_at >= p_since)
    group by phone, x
    union all
    select 'txv-optout:' || (data->>'phone'), null::text, data->>'phone', 'Opt-out (' || (data->>'source') || ')', (data->>'createdAt')::timestamptz, x
    from textivo_raw cross join unnest(array['contacted','replied','opt_out']) as x
    where kind = 'opt_out' and data->>'source' in ('stop', 'legal') and (p_since is null or fetched_at >= p_since)),
  ph as (select distinct phone from ev where phone is not null),
  attr as (
    select distinct on (r.phone) r.phone, r.property_id, b.pull_id, b.created_at
    from ph join export_rows r on r.phone = ph.phone and r.bucket = 'new'
    join export_batches b on b.batch_id = r.batch_id and b.approved and b.voided_at is null
    order by r.phone, b.created_at)
  insert into outcomes (ghl_location_id, ghl_contact_id, ghl_opportunity_id, property_id, pull_id, primary_profile_id, event, pipeline, stage, occurred_at)
  select 'textivo', ev.cid, ev.oid, a.property_id, a.pull_id, p.profile_id, ev.e, 'Textivo', ev.stage, ev.at
  from ev join attr a on a.phone = ev.phone and ev.at >= a.created_at - interval '1 day'
  left join pull_tasks p on p.pull_id = a.pull_id
  on conflict (ghl_opportunity_id, event) do nothing;
  get diagnostics n_out = row_count;

  n_city := refresh_city_texting();
  return json_build_object('messages', n_msg, 'imports_confirmed', n_imp, 'new_outcomes', n_out, 'city_rows', n_city);
end $$;
revoke all on function refresh_textivo(timestamptz) from public, anon, authenticated;
grant execute on function refresh_textivo(timestamptz) to service_role;

-- 3. city texting results, precomputed ----------------------------------------------------------------------------------
create table if not exists city_texting_cache (
  batch_id      text not null,
  muni_id       text not null,
  pull_id       text,
  address_norm  text not null,
  sent_at       timestamptz,
  texted        boolean not null default false,
  delivered     boolean not null default false,
  failed        boolean not null default false,
  replied       boolean not null default false,
  contact_ids   text[] not null default '{}',
  events        text[] not null default '{}',
  refreshed_at  timestamptz not null default now(),
  primary key (batch_id, address_norm)
);
alter table city_texting_cache enable row level security;

create or replace function refresh_city_texting() returns int
language plpgsql set search_path = public as $$
declare n int;
begin
  drop table if exists _p; drop table if exists _ev;
  create temp table _p on commit drop as
    select b.batch_id, b.muni_id, b.sent_at, r.address_norm, r.pull_id, right(regexp_replace(ph, '\D', '', 'g'), 10) as ph
    from texting_batches b join texting_batch_rows r using (batch_id) cross join unnest(r.phones) as ph;
  create index on _p (ph);

  create temp table _ev on commit drop as
    -- Textivo pipeline stage of the contact on that phone
    select right(regexp_replace(coalesce(o.data->>'contactPhone', c.data->>'phone', ''), '\D', '', 'g'), 10) as ph,
           coalesce((o.data->>'createdAt')::timestamptz, now()) as at,
           case o.data->>'stageName'
             when 'Interested' then array['replied','interested']
             when 'Qualified' then array['replied','interested','qualified']
             when 'Appointment Set' then array['replied','interested','qualified']
             when 'Appointment Completed' then array['replied','interested','qualified']
             when 'Offer Made' then array['replied','interested','qualified']
             when 'Under Contract' then array['replied','interested','qualified','contract']
             when 'Closed' then array['replied','interested','qualified','contract','closed']
             else array['replied'] end as evs
    from textivo_raw o left join textivo_raw c on c.kind = 'contact' and c.ext_id = o.data->>'contactId'
    where o.kind = 'opportunity'
    union all
    select right(regexp_replace(coalesce(data->>'phone', ''), '\D', '', 'g'), 10),
           coalesce((data->>'updatedAt')::timestamptz, (data->>'createdAt')::timestamptz, now()),
           case data->>'leadStage' when 'wrong_number' then array['replied','wrong_number']
             when 'interested' then array['replied','interested']
             when 'qualified' then array['replied','interested','qualified']
             when 'meeting_booked' then array['replied','interested','qualified'] else array[]::text[] end
    from textivo_raw where kind = 'contact' and data->>'leadStage' in ('wrong_number', 'interested', 'qualified', 'meeting_booked')
    union all
    select right(regexp_replace(coalesce(data->>'phone', ''), '\D', '', 'g'), 10), (data->>'createdAt')::timestamptz, array['replied','opt_out']
    from textivo_raw where kind = 'opt_out' and data->>'source' in ('stop', 'legal');
  create index on _ev (ph);

  delete from city_texting_cache;
  insert into city_texting_cache (batch_id, muni_id, pull_id, address_norm, sent_at, texted, delivered, failed, replied, contact_ids, events, refreshed_at)
  with x as (
    select p.batch_id, p.muni_id, p.pull_id, p.address_norm, min(p.sent_at) as sent_at,
      coalesce(bool_or(m.direction = 'outbound'), false) as texted,
      coalesce(bool_or(m.direction = 'outbound' and m.status in ('delivered', 'read')), false) as delivered,
      coalesce(bool_or(m.direction = 'outbound' and m.status in ('failed', 'undelivered')), false) as failed,
      coalesce(bool_or(m.direction = 'inbound'), false) as replied,
      array_remove(array_agg(distinct m.contact_id), null) as contact_ids
    from _p p left join message_events m on m.phone10 = p.ph and m.sent_at >= p.sent_at - interval '1 day'
    group by 1, 2, 3, 4),
  e as (
    select p.batch_id, p.address_norm, array_agg(distinct ev) as evs
    from _p p join _ev on _ev.ph = p.ph and _ev.at >= p.sent_at - interval '1 day' cross join unnest(_ev.evs) as ev
    group by 1, 2)
  select x.batch_id, x.muni_id, x.pull_id, x.address_norm, x.sent_at, x.texted, x.delivered, x.failed, x.replied, x.contact_ids,
    array(select distinct v from unnest(coalesce(e.evs, '{}') || coalesce((select array_agg(distinct o.event) from outcomes o
            where o.ghl_location_id <> 'textivo' and o.ghl_contact_id = any (x.contact_ids) and o.occurred_at >= x.sent_at - interval '1 day'), '{}')) as v),
    now()
  from x left join e using (batch_id, address_norm);
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function refresh_city_texting() from public, anon, authenticated;
grant execute on function refresh_city_texting() to service_role;

-- the old view now reads the cache, so anything still using it is fast
create or replace view city_texting_results with (security_invoker = on) as
select batch_id, muni_id, pull_id, address_norm, sent_at, texted, delivered, failed, replied, contact_ids, events from city_texting_cache;

commit;

-- one full run: back-fills 'contacted' for every Textivo door already texted, and the city results
select refresh_textivo();
