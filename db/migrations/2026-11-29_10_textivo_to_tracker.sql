-- 2026-11-29 · Textivo results into the same Tracker pipeline as GHL.
-- Nothing is deleted. Existing GHL data is untouched. Only empty import dates are filled, as the GHL import check already does.
--  1. Textivo messages  -> message_events (platform = 'textivo'): delivery, failures and replies per number.
--  2. Confirmed import  -> an exported number that is a Textivo contact created after the export counts as imported.
--  3. Results           -> outcomes: pipeline stages, replies and opt-outs (STOP / legal), only for numbers we exported.
--  4. Opt-outs          -> outreach_counts_by_batch counts Textivo opt-outs as well as GHL DND.
create or replace function refresh_textivo() returns json language plpgsql set search_path = public as $$
declare n_msg int; n_imp int; n_out int;
begin
  insert into message_events (platform, message_id, contact_id, phone, direction, status, error, sent_at, raw, synced_at)
  select 'textivo', ext_id, null,
         case when data->>'direction' = 'outbound' then data->>'to' else data->>'from' end,
         data->>'direction', data->>'status', nullif(data->>'error', ''),
         coalesce(data->>'sentAt', data->>'createdAt')::timestamptz,
         jsonb_build_object('campaignId', data->>'campaignId', 'segments', data->'segments', 'heldReason', data->>'heldReason'), now()
  from textivo_raw where kind = 'message'
  on conflict (platform, message_id) do update
    set status = excluded.status, error = excluded.error, sent_at = excluded.sent_at, raw = excluded.raw, synced_at = excluded.synced_at;
  get diagnostics n_msg = row_count;

  with m as (
    select r.row_id, min((c.data->>'createdAt')::timestamptz) as added
    from export_rows r
    join export_batches b on b.batch_id = r.batch_id and b.approved and b.voided_at is null
    join textivo_raw c on c.kind = 'contact' and c.data->>'phone' = r.phone
    where r.bucket = 'new' and r.imported_at is null and (c.data->>'createdAt')::timestamptz >= b.created_at - interval '1 day'
    group by r.row_id)
  update export_rows r set imported_at = m.added from m where r.row_id = m.row_id;
  get diagnostics n_imp = row_count;
  with f as (select batch_id, min(imported_at) as first from export_rows where imported_at is not null group by batch_id)
  update export_batches b set imported_to_ghl_at = f.first from f where b.batch_id = f.batch_id and b.imported_to_ghl_at is null;

  with attr as (
    select distinct on (r.phone) r.phone, r.property_id, b.pull_id, b.created_at
    from export_rows r join export_batches b on b.batch_id = r.batch_id and b.approved and b.voided_at is null
    where r.bucket = 'new' order by r.phone, b.created_at),
  ev as (
    select 'txv:' || (o.data->>'id') as oid, o.data->>'contactId' as cid, coalesce(o.data->>'contactPhone', c.data->>'phone') as phone,
           o.data->>'stageName' as stage, coalesce((o.data->>'createdAt')::timestamptz, now()) as at, e
    from textivo_raw o left join textivo_raw c on c.kind = 'contact' and c.ext_id = o.data->>'contactId'
    cross join lateral unnest(case o.data->>'stageName'
      when 'Interested' then array['contacted','replied','interested']
      when 'Qualified' then array['contacted','replied','interested','qualified']
      when 'Appointment Set' then array['contacted','replied','interested','qualified']
      when 'Appointment Completed' then array['contacted','replied','interested','qualified']
      when 'Offer Made' then array['contacted','replied','interested','qualified']
      when 'Under Contract' then array['contacted','replied','interested','qualified']
      else array['contacted','replied'] end) as e
    where o.kind = 'opportunity'
    union all
    select 'txv-reply:' || phone, null::text, phone, 'Replied', min(sent_at), x
    from message_events cross join unnest(array['contacted','replied']) as x
    where platform = 'textivo' and direction = 'inbound' and status = 'received' group by phone, x
    union all
    select 'txv-optout:' || (data->>'phone'), null::text, data->>'phone', 'Opt-out (' || (data->>'source') || ')', (data->>'createdAt')::timestamptz, x
    from textivo_raw cross join unnest(array['contacted','replied','opt_out']) as x
    where kind = 'opt_out' and data->>'source' in ('stop', 'legal'))
  insert into outcomes (ghl_location_id, ghl_contact_id, ghl_opportunity_id, property_id, pull_id, primary_profile_id, event, pipeline, stage, occurred_at)
  select 'textivo', ev.cid, ev.oid, a.property_id, a.pull_id, p.profile_id, ev.e, 'Textivo', ev.stage, ev.at
  from ev join attr a on a.phone = ev.phone and ev.at >= a.created_at - interval '1 day'
  left join pull_tasks p on p.pull_id = a.pull_id
  on conflict (ghl_opportunity_id, event) do nothing;
  get diagnostics n_out = row_count;

  return json_build_object('messages', n_msg, 'imports_confirmed', n_imp, 'new_outcomes', n_out);
end $$;
revoke all on function refresh_textivo() from public, anon, authenticated;
grant execute on function refresh_textivo() to service_role;

create or replace view outreach_counts_by_batch with (security_invoker = on) as
select o.batch_id,
  count(*) as doors_messaged, sum(o.messages) as messages_sent,
  count(*) filter (where result = 'delivered') as doors_delivered,
  count(*) filter (where result = 'pending') as doors_pending,
  count(*) filter (where result = 'bad_number') as doors_bad_number,
  count(*) filter (where result = 'carrier_block') as doors_carrier_block,
  count(*) filter (where result = 'platform_limit') as doors_platform_limit,
  count(*) filter (where result = 'other_error') as doors_other_error,
  count(*) filter (where g.dnd or exists (select 1 from export_rows r join textivo_raw t on t.kind = 'opt_out' and t.data->>'source' in ('stop', 'legal') and t.data->>'phone' = r.phone
                                          where r.batch_id = o.batch_id and r.property_id = o.property_id and r.bucket = 'new')) as doors_opted_out
from outreach_by_property o left join ghl_contacts g on g.contact_id = o.ghl_contact_id
group by 1;

select refresh_textivo();
