-- 2026-12-08 · Textivo, two-way (John):
--  1. Push: a city texting batch can be sent straight into a Textivo list (named by the batch ID), no file, no manual import.
--     Only contacts and list membership are written. Nothing is texted and no campaign is launched or changed.
--  2. Live updates: Textivo webhooks (signed) land in textivo_webhook_events and trigger a short read-only sync.
--  3. Campaign KPI view for the Tracker.
-- Additive only. Nothing is deleted.
begin;

-- 1. where each batch went in Textivo
alter table texting_batches add column if not exists textivo_list_id text;
alter table texting_batches add column if not exists pushed_at       timestamptz;
alter table texting_batches add column if not exists push_status     text check (push_status in ('pushing', 'done', 'partial', 'failed'));
alter table texting_batches add column if not exists push_counts     jsonb;
alter table texting_batches add column if not exists push_error      text;

-- 2. every webhook delivery, exactly as received (only signed ones are stored)
create table if not exists textivo_webhook_events (
  event_id     bigint generated always as identity primary key,
  event        text not null,
  delivery_id  text unique,                 -- Textivo's delivery / event id when present (a redelivery is stored once)
  data         jsonb not null,
  received_at  timestamptz not null default now()
);
create index if not exists textivo_webhook_events_at on textivo_webhook_events (received_at desc);
alter table textivo_webhook_events enable row level security;   -- no policies: server only

-- Saves a secret in Vault (the webhook signing secret is stored by the server the moment Textivo returns it,
-- so it never passes through a person or a chat). Only the server (service_role) may call it.
create or replace function set_app_secret(p_name text, p_value text) returns void
language plpgsql security definer set search_path = '' as $$
declare sid uuid;
begin
  select id into sid from vault.secrets where name = p_name limit 1;
  if sid is null then perform vault.create_secret(p_value, p_name);
  else perform vault.update_secret(sid, p_value); end if;
end $$;
revoke all on function set_app_secret(text, text) from public, anon, authenticated;
grant execute on function set_app_secret(text, text) to service_role;

-- 3. one row per Textivo campaign: the campaign page's numbers
create or replace view textivo_campaign_kpi with (security_invoker = on) as
select c.ext_id as campaign_id,
  c.data->>'name' as name, c.data->>'status' as status, c.data->>'listName' as list_name,
  coalesce((c.data->>'startedAt')::timestamptz, (c.data->>'createdAt')::timestamptz) as started_at,
  coalesce((k.data->>'contacts')::int, (c.data->'counts'->>'total')::int) as contacts,
  coalesce((k.data->>'sent')::int, (c.data->'counts'->>'sent')::int) as sent,
  (c.data->'counts'->>'delivered')::int as delivered,
  coalesce((k.data->>'errors')::int, (c.data->'counts'->>'failed')::int) as errors,
  (k.data->>'replies')::int as replies,
  (k.data->>'interested')::int as interested,
  (k.data->>'qualified')::int as qualified,
  (k.data->>'booked')::int as booked,
  (k.data->>'not_interested')::int as not_interested,
  coalesce((k.data->>'dnd')::int, (c.data->'counts'->>'optOuts')::int) as opt_outs,
  greatest(c.fetched_at, k.fetched_at) as fetched_at
from textivo_raw c left join textivo_raw k on k.kind = 'campaign_kpi' and k.ext_id = c.ext_id
where c.kind = 'campaign';

commit;

select count(*) as campaigns from textivo_campaign_kpi;
