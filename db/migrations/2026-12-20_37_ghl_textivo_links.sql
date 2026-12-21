-- 2026-12-20 · Textivo leads <-> GHL TJ Capital (lib/ghl-textivo.ts). New table only. Nothing is changed or deleted.
-- One row per Textivo contact that reached Qualified or later. Written before any GHL call, so a lead is never created twice.
-- state: new (waiting to be sent) | intent (GHL contact being created) | done | failed (retried next run)
--        | backfill_pending (was already qualified when the sync started: created only when John approves)
create table if not exists ghl_textivo_links (
  textivo_contact_id text primary key,
  phone              text,
  name               text,
  textivo_stage      text,
  state              text not null default 'new' check (state in ('new', 'intent', 'done', 'failed', 'backfill_pending')),
  how                text,                -- contact created / contact existed, opportunity created / existed
  ghl_contact_id     text,
  ghl_opportunity_id text,
  ghl_stage          text,                -- read back from GHL
  ghl_status         text,
  ghl_checked_at     timestamptz,
  error              text,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index if not exists ghl_textivo_links_state on ghl_textivo_links (state);
alter table ghl_textivo_links enable row level security;
