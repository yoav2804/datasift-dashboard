-- 2026-12-09: St. Louis City properties had been stored as St. Louis County (29189), because PropStream writes
-- plain "St. Louis" in the County column for both. Fixed by ZIP: the 20 City-primary ZIPs -> 29510.
-- Applied by hand on 2026-12-09 (9,569 properties). Old values kept in market_fix_2026_12_09 (RLS on).
-- Undo: update properties p set market_fips = f.old_market from market_fix_2026_12_09 f where f.property_id = p.property_id;
begin;
create table if not exists market_fix_2026_12_09 as
  select property_id, market_fips as old_market, '29510'::text as new_market, zip, now() as fixed_at
  from properties
  where market_fips = '29189' and left(zip,5) in ('63101','63102','63103','63104','63106','63107','63108','63109','63110','63111',
    '63112','63113','63115','63116','63118','63120','63139','63147','63155','63180');
update properties p set market_fips = '29510' from market_fix_2026_12_09 f where f.property_id = p.property_id;
commit;
