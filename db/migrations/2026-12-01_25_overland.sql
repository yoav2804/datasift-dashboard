-- Overland: monthly Code Compliance Report PDFs in the Document Center (with the County parcel locator per case). Pulled from June 2026.
alter table muni_records add column if not exists parcel_id text;
update municipalities set channel='website', portal_url='https://www.overlandmo.org/Search?searchPhrase=%22Code%20Compliance%22&perPage=50', backfill_from='2026-06-01'
where muni_id='stl-overland';
