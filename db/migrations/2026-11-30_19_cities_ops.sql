-- Cities operations: inbox ingest from Gmail (Apps Script in John's account), city profiles, follow-up outbox, approvals.
-- Extends municipalities with profile columns (additive) and adds new tables. Nothing is deleted.

alter table municipalities
  add column if not exists domains        text[] not null default '{}',  -- email domains that identify this office
  add column if not exists phone          text,
  add column if not exists contact_name   text,
  add column if not exists cost_monthly   numeric,      -- quoted cost per monthly pull ($), null = unknown, 0 = free
  add column if not exists cost_note      text,         -- "2 weeks + 4 staff hours, $100/mo" etc.
  add column if not exists turnaround_days int,         -- typical days from request to records
  add column if not exists staff_hours    numeric,
  add column if not exists delivery       text,         -- email | portal | mail | pickup
  add column if not exists decision       text not null default 'open'
    check (decision in ('open','auto','needs_approval','approved','declined','red_line')),
  add column if not exists decision_note  text,
  add column if not exists decided_at     timestamptz,
  add column if not exists next_pull_at   date;

-- every Gmail message about a city request (both directions), deduped by Gmail message id
create table if not exists muni_messages (
  gmail_id     text primary key,
  thread_id    text not null,
  muni_id      text references municipalities(muni_id),
  direction    text not null check (direction in ('out','in')),
  at           timestamptz not null,
  from_addr    text, to_addrs text, cc_addrs text,
  subject      text, body text,
  attachments  jsonb not null default '[]',   -- [{name, size, type}]
  kind         text,                           -- request_sent | inquiry_sent | follow_up_sent | auto_reply | portal_confirmed | reply | fee_quote | records | denial | portal_required | bounce
  extracted    jsonb not null default '{}',    -- {amounts:[..], days:.., hours:.., request_no:..}
  handled      boolean not null default false, -- a person looked at it / profile updated
  ingested_at  timestamptz not null default now()
);
create index if not exists muni_messages_muni on muni_messages (muni_id, at desc);
create index if not exists muni_messages_thread on muni_messages (thread_id);

-- follow-ups and other outgoing mail; Apps Script sends only rows with status 'approved'
create table if not exists muni_outbox (
  id           bigint generated always as identity primary key,
  muni_id      text not null references municipalities(muni_id),
  thread_id    text,                -- reply in this Gmail thread
  to_addrs     text not null,
  subject      text not null,
  body         text not null,
  kind         text not null default 'follow_up',
  status       text not null default 'draft' check (status in ('draft','approved','sent','cancelled','failed')),
  created_at   timestamptz not null default now(),
  approved_at  timestamptz, sent_at timestamptz, gmail_id text, error text,
  unique (muni_id, thread_id, kind, created_at)
);

-- settings: follow-up rules and whether approved templates may be sent without per-mail approval
create table if not exists app_settings (key text primary key, value jsonb not null, updated_at timestamptz not null default now());
insert into app_settings (key, value) values
  ('cities.followup', '{"after_days": 5, "call_after_days": 10, "max_followups": 1, "auto_send": false}')
on conflict (key) do nothing;

-- domains from the contact emails already stored
update municipalities m set domains = sub.d
from (select muni_id, array_agg(distinct lower(split_part(c->>'email','@',2))) d
      from municipalities, jsonb_array_elements(contacts) c where c->>'email' like '%@%' group by muni_id) sub
where sub.muni_id = m.muni_id and m.domains = '{}';

alter table muni_messages enable row level security;
alter table muni_outbox enable row level security;
alter table app_settings enable row level security;
