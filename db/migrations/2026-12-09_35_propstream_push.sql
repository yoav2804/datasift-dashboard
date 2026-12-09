-- 2026-12-09 · A confirmed PropStream pull can be sent straight into a Textivo list (named by the pull ID), like a city batch.
-- Only contacts and list membership are written. Nothing is texted and no campaign is launched or changed.
-- Additive only. Nothing is deleted.
begin;
alter table export_batches add column if not exists textivo_list_id text;
alter table export_batches add column if not exists pushed_at       timestamptz;
alter table export_batches add column if not exists push_status     text check (push_status in ('pushing', 'done', 'partial', 'failed'));
alter table export_batches add column if not exists push_counts     jsonb;
alter table export_batches add column if not exists push_error      text;
commit;
