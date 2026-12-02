-- Cities page starts over, one city at a time (John 2026-12-02). Nothing is deleted: a city's records, lists and messages stay;
-- it is simply not shown on the Cities page until it is onboarded again with its own rules (playbook).
alter table municipalities add column if not exists onboarded boolean not null default false,
  add column if not exists playbook text[] not null default '{}';

update municipalities set onboarded = true, cadence_days = 30, playbook = array[
  'Channel: Sunshine request on the City of Berkeley NextRequest portal (cityofberkeleymo.nextrequest.com), signed in as tj.capital.re@gmail.com. No email channel: they never answered email.',
  'Cadence: monthly. On the 1st, request the previous month, plus any gap the page shows. Ask only for records they already keep.',
  'Cost: free so far (#26-334 June, #26-517 September: no fee, no invoice).',
  'Answer time: the law gives them 3 business days to respond. #26-517 was released the next day.',
  'Alert: NextRequest emails "Document released"; the page shows it with the download link (valid one month, then sign in on the request page).',
  'File: "Case Violation Report" PDF (parcel, address, violation, date, status). Court = citation, Open / Pending = open, Closed = closed. Business addresses are flagged.',
  'Process: download, then Upload here. Each release is its own list (CITY_BERKELEY-YYYY-MM) under the parent list Berkeley code violations; new doors are measured against earlier lists (growth).',
  'Contact: Joanna Campbell, Public Works Secretary (Inspections department).'
] where muni_id = 'stl-berkeley';

-- Growth per city list: doors in this list, doors never seen in an earlier list of the same city (new), and the city's
-- unique doors before it. Growth = new / prior (October 100 doors, November 120 with the same 100 + 20 new = 20%).
create or replace view muni_batch_growth with (security_invoker = on) as
with f as (select muni_id, file_id, list_id, period_month, row_count from muni_files where list_id is not null),
d as (select distinct file_id, address_norm from muni_records)
select f.muni_id, f.list_id, f.file_id, f.period_month, f.row_count,
  (select count(*) from d where d.file_id = f.file_id) doors,
  (select count(*) from d where d.file_id = f.file_id and not exists (
     select 1 from d d2 join f f2 on f2.file_id = d2.file_id where f2.muni_id = f.muni_id and f2.period_month < f.period_month and d2.address_norm = d.address_norm)) new_doors,
  (select count(distinct d2.address_norm) from d d2 join f f2 on f2.file_id = d2.file_id where f2.muni_id = f.muni_id and f2.period_month < f.period_month) prior_doors
from f;
