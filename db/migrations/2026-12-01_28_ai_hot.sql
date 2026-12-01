-- Johnny: a tag only on doors where the city is really pressing the owner, not on every door.
-- AI-HOT = the city escalated: condemned, OR citation / summons / court / findings & orders / nuisance hearing,
--          OR a stubborn case still open: 4+ failed inspections across 3+ monthly reports (owner ignoring the city for months) and the latest is not a pass.
-- Everyone else carries no tag. The score stays only as an internal number.
create or replace view muni_ai_priority with (security_invoker = on) as
with q as (
  select q.*, max(q.last_seen) over (partition by q.muni_id) muni_latest,
         upper(coalesce(array_to_string(q.violation_types, ' '), '')) vt
  from muni_qualifying q),
s as (
  select muni_id, address_norm, condemned, citations, fails, files, latest_status,
    (case when condemned > 0 then 40 else 0 end)
    + (case when citations > 0 then 30 else 0 end)
    + (case when coalesce(latest_status, '') <> 'pass' then 15 else 0 end)
    + least(fails, 4) * 5
    + (case when files >= 2 then 10 else 0 end)
    + (case when vt ~ '(MAINTENANCE|OCCUPANCY|DANGEROUS|STRUCTUR|VACANT|ROOF|EXTERIOR|BOARD|UNSAFE|SANITA|FIRE|INTERIOR|CONDEMN)' then 10 else 0 end)
    + (case when last_seen >= muni_latest - 60 then 5 else 0 end) as raw
  from q)
select muni_id, address_norm, least(raw, 100) ai_score,
  case when raw >= 60 then 'A' when raw >= 30 then 'B' else 'C' end ai_tier,
  concat_ws(', ',
    case when condemned > 0 then 'condemned' end,
    case when citations > 0 then 'citation / court' end,
    case when fails >= 4 and files >= 3 and coalesce(latest_status, '') <> 'pass' then fails || ' failed inspections, still open' end) ai_reasons,
  (condemned > 0 or citations > 0 or (fails >= 4 and files >= 3 and coalesce(latest_status, '') <> 'pass')) ai_hot
from s;
