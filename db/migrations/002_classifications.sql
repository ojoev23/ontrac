begin;

-- Only normalized, public instrument data goes in this shared cache.
create table if not exists ontrac.instrument_classifications (
  instrument_key text primary key,
  taxonomy_id text not null,
  source_url text not null,
  source_as_of date,
  retrieved_at timestamptz not null,
  classification jsonb not null
);

create table if not exists ontrac.classification_overrides (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references ontrac.users(id) on delete cascade,
  instrument_key text not null,
  taxonomy_id text not null,
  asset_fractions jsonb not null,
  equity_sector_fractions jsonb,
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, instrument_key)
);

revoke all on ontrac.instrument_classifications, ontrac.classification_overrides from public;
alter table ontrac.instrument_classifications enable row level security;
alter table ontrac.classification_overrides enable row level security;
drop policy if exists app_cache on ontrac.instrument_classifications;
create policy app_cache on ontrac.instrument_classifications to ontrac_runtime using (true) with check (true);
drop policy if exists app_corrections on ontrac.classification_overrides;
create policy app_corrections on ontrac.classification_overrides to ontrac_runtime
  using (user_id = nullif(current_setting('ontrac.owner', true), '')::uuid)
  with check (user_id = nullif(current_setting('ontrac.owner', true), '')::uuid);
grant select, insert, update on ontrac.instrument_classifications to ontrac_runtime;
grant select, insert, update, delete on ontrac.classification_overrides to ontrac_runtime;
commit;
