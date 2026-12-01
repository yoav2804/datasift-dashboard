-- 2026-12-01 · Request engine: a monthly Sunshine request is an outbox item with the period it asks for.
alter table muni_outbox add column if not exists period_from date, add column if not exists period_to date;
