-- Skip trace (Tracerfy, instant lookup API). New tables only; nothing existing is changed.
-- Key lives in Supabase Vault as 'tracerfy_api_key' (read by the server through app_secret()).
create table if not exists skip_runs (
  run_id bigint generated always as identity primary key,
  provider text not null default 'tracerfy',
  muni_id text references municipalities(muni_id),
  sandbox boolean not null default false,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  items int, hits int, phones int, credits int,
  ok boolean, error text,
  sample jsonb                       -- sandbox runs only: the fake answer, for checking the parsing
);
create table if not exists skip_results (
  result_id bigint generated always as identity primary key,
  run_id bigint references skip_runs(run_id),
  provider text not null default 'tracerfy',
  muni_id text not null,
  address_norm text not null,
  request jsonb, response jsonb,
  hit boolean, persons int, credits int,
  traced_at timestamptz not null default now(),
  unique (provider, muni_id, address_norm)
);
create table if not exists skip_phones (
  provider text not null default 'tracerfy',
  muni_id text not null,
  address_norm text not null,
  phone text not null,               -- +1XXXXXXXXXX, same format as export_rows.phone
  person_name text, owner boolean, deceased boolean, litigator boolean,
  phone_type text, carrier text, dnc boolean, tcpa boolean, rank int,
  mailing_address text,
  primary key (provider, muni_id, address_norm, phone)
);
alter table skip_runs enable row level security;
alter table skip_results enable row level security;
alter table skip_phones enable row level security;

-- A phone we are allowed to text: mobile, not on DNC, not a known litigator / TCPA flag, person not deceased.
create or replace view skip_textable with (security_invoker = on) as
select p.*, q.latest_status, q.last_seen, q.is_condemned, q.has_citation, q.violation_types
from skip_phones p
left join muni_qualifying q on q.muni_id = p.muni_id and q.address_norm = p.address_norm
where coalesce(p.phone_type, '') ~* '(mobile|wireless|cell)'
  and not coalesce(p.dnc, false) and not coalesce(p.tcpa, false)
  and not coalesce(p.litigator, false) and not coalesce(p.deceased, false);
