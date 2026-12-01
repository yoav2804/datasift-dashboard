-- 2026-12-01 · Johnny's texting rule: the owner's mobile is kept even when it is on DNC / TCPA lists.
-- Only two things are filtered out: litigators, and landlines. Phone 1 is always the best rank (the primary phone first).
create or replace view skip_textable with (security_invoker = on) as
select p.*, q.latest_status, q.last_seen, q.is_condemned, q.has_citation, q.violation_types
from skip_phones p
left join muni_qualifying q on q.muni_id = p.muni_id and q.address_norm = p.address_norm
where coalesce(p.phone_type, '') !~* '(landline|land line|fixed|voip)'
  and p.litigator is not true;
