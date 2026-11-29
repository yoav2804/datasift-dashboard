-- Advanced trace (owner from property records, pierces LLCs). Runs as an async Tracerfy queue.
alter table skip_runs add column if not exists trace_type text not null default 'instant';
alter table skip_runs add column if not exists queue_id text;
alter table skip_runs add column if not exists addresses text[];
-- Textable only when DNC was actually checked and came back clean (unknown is not clean).
create or replace view skip_textable with (security_invoker = on) as
select p.*, q.latest_status, q.last_seen, q.is_condemned, q.has_citation, q.violation_types
from skip_phones p
left join muni_qualifying q on q.muni_id = p.muni_id and q.address_norm = p.address_norm
where coalesce(p.phone_type, '') ~* '(mobile|wireless|cell)'
  and p.dnc is false and p.tcpa is not true
  and p.litigator is not true and p.deceased is not true;
