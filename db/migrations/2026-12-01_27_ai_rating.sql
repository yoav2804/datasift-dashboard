-- AI rating for city-list properties (Johnny: everyone is traced and texted; the rating is a tag, and the tracker
-- shows whether higher-rated doors really turn into more leads). Score 0–100 from the city record only:
--   condemned +40 · citation / findings & orders / hearing +30 · still open now +15 · each failed inspection +5 (max 20)
--   in two or more monthly reports (keeps coming back) +10 · structural / occupancy / maintenance type +10 · seen in the last 60 days +5
-- Tier: A ≥ 60, B 30–59, C < 30. Rules live here so they can be tuned after the tracker shows results.
create or replace view muni_ai_priority with (security_invoker = on) as
with q as (
  select q.*, max(q.last_seen) over (partition by q.muni_id) muni_latest,
         upper(coalesce(array_to_string(q.violation_types, ' '), '')) vt
  from muni_qualifying q),
s as (
  select muni_id, address_norm,
    (case when condemned > 0 then 40 else 0 end)
    + (case when citations > 0 then 30 else 0 end)
    + (case when coalesce(latest_status, '') <> 'pass' then 15 else 0 end)
    + least(fails, 4) * 5
    + (case when files >= 2 then 10 else 0 end)
    + (case when vt ~ '(MAINTENANCE|OCCUPANCY|DANGEROUS|STRUCTUR|VACANT|ROOF|EXTERIOR|BOARD|UNSAFE|SANITA|FIRE|INTERIOR|CONDEMN)' then 10 else 0 end)
    + (case when last_seen >= muni_latest - 60 then 5 else 0 end) as raw,
    concat_ws(', ',
      case when condemned > 0 then 'condemned' end,
      case when citations > 0 then 'citation / court' end,
      case when coalesce(latest_status, '') <> 'pass' then 'still open' end,
      case when fails > 1 then fails || ' failed inspections' end,
      case when files >= 2 then 'in ' || files || ' monthly reports' end,
      case when vt ~ '(MAINTENANCE|OCCUPANCY|DANGEROUS|STRUCTUR|VACANT|ROOF|EXTERIOR|BOARD|UNSAFE|SANITA|FIRE|INTERIOR|CONDEMN)' then 'structural / occupancy' end) as reasons
  from q)
select muni_id, address_norm, least(raw, 100) ai_score,
  case when raw >= 60 then 'A' when raw >= 30 then 'B' else 'C' end ai_tier, reasons ai_reasons
from s;
