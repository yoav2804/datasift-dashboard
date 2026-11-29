-- Foreclosure intake (trustee-sale notices -> case -> parcel -> owner -> trace -> GHL). New tables only.
-- Identity is enforced here (unique keys), not only in app code.

create table if not exists fc_runs (
  run_id bigint generated always as identity primary key,
  trigger text not null,                 -- schedule | manual | replay
  dry_run boolean not null default true,
  started_at timestamptz not null default now(), finished_at timestamptz,
  window_from date, window_to date,
  status text not null default 'running', -- running | ok | partial | failed
  counts jsonb not null default '{}', error text
);

-- one discovery checkpoint per source + jurisdiction
create table if not exists fc_checkpoints (
  source text not null, jurisdiction text not null,
  complete_through date,                 -- last posted date fully discovered
  last_run_id bigint references fc_runs(run_id), last_ok_at timestamptz, last_error text,
  primary key (source, jurisdiction)
);

-- every listing row seen (discovery is durable before the cursor moves)
create table if not exists fc_listing (
  source text not null default 'molw', ad_id text not null,
  county_listed text, section text, category text, summary text, posted_date date,
  first_seen timestamptz not null default now(), last_seen timestamptz not null default now(),
  relevant boolean not null default false,   -- Real Estate / Trustee Sales in St. Louis City, County or St. Charles (listing hint only)
  detail_state text not null default 'pending', -- pending | fetched | failed | skipped
  detail_error text, detail_attempts int not null default 0,
  primary key (source, ad_id)
);

-- every notice version as published (publisher + ad id = identity; a changed text under the same ad = new version)
create table if not exists fc_notices (
  notice_id bigint generated always as identity primary key,
  source text not null default 'molw', ad_id text not null,
  insertion_order text, county_listed text, section text, category text,
  posted_date date, first_observed timestamptz not null default now(), last_seen timestamptz not null default now(),
  url text, ad_text text, content_hash text not null, extraction_version text,
  jurisdiction text,                     -- 29189 | 29183 | 29510 | other | unknown (from the land / recorder, not the publisher)
  parsed jsonb, parse_issues text[],
  case_id bigint,
  status text not null default 'staged', -- staged | parsed | out_of_area | review | linked
  unique (source, ad_id, content_hash)
);
create index if not exists fc_notices_ad on fc_notices (source, ad_id);

create table if not exists fc_cases (
  case_id bigint generated always as identity primary key,
  jurisdiction text not null,
  trustee text, file_number text,
  deed_book text, deed_page text, deed_instrument text, deed_date date,
  borrowers text[],
  legal_key text,                        -- normalized collateral key
  stated_address text,
  sale_date date, sale_time text, sale_place text,
  sale_status text not null default 'advertised', -- advertised | postponed | cancelled | sold | unknown
  property_status text not null default 'pending', -- pending | resolved | review
  ownership_status text not null default 'pending', -- pending | match | review
  phone_status text not null default 'pending',
  review_question text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (jurisdiction, trustee, file_number)
);

create table if not exists fc_case_events (
  event_id bigint generated always as identity primary key,
  case_id bigint not null references fc_cases(case_id),
  notice_id bigint references fc_notices(notice_id),
  kind text not null,                    -- first_notice | republication | date_change | postponed | cancelled | sold | status_check
  detail jsonb, at timestamptz not null default now()
);

create table if not exists fc_parcels (
  case_id bigint not null references fc_cases(case_id),
  jurisdiction text not null, parcel_ns text not null, parcel_id text not null,
  alt_ids jsonb, situs text, situs_zip text, owner_names text[], owner_mailing text,
  legal text, subdivision text, prop_type text, market_value numeric, assessed_value numeric, value_year text,
  source_url text, source_vintage text, retrieved_at timestamptz not null default now(),
  decision text not null,                -- accepted | candidate | rejected
  evidence jsonb,
  primary key (case_id, parcel_ns, parcel_id)
);

create table if not exists fc_effects (     -- every paid or external write, keyed so it can only happen once
  effect_key text primary key,           -- e.g. trace:<case>:<owner>, ghl_contact:<case>:<owner>, ghl_opp:<case>
  case_id bigint references fc_cases(case_id),
  kind text not null, state text not null default 'intent', -- intent | done | failed | held | unknown
  external_id text, request jsonb, response jsonb, error text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);

alter table fc_runs enable row level security;
alter table fc_listing enable row level security;
alter table fc_checkpoints enable row level security;
alter table fc_notices enable row level security;
alter table fc_cases enable row level security;
alter table fc_case_events enable row level security;
alter table fc_parcels enable row level security;
alter table fc_effects enable row level security;
