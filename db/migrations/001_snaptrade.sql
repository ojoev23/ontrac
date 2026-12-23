begin;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'ontrac_runtime') then
    create role ontrac_runtime login;
  end if;
end $$;

create schema if not exists ontrac;
revoke all on schema ontrac from public;
grant usage on schema ontrac to ontrac_runtime;

create table if not exists ontrac.users (
  id uuid primary key default gen_random_uuid(),
  oidc_issuer text not null,
  oidc_subject text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (oidc_issuer, oidc_subject)
);

create table if not exists ontrac.sessions (
  digest text primary key,
  user_id uuid references ontrac.users(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists sessions_user_idx on ontrac.sessions(user_id);
create index if not exists sessions_expiry_idx on ontrac.sessions(expires_at);

create table if not exists ontrac.oauth_attempts (
  session_digest text primary key references ontrac.sessions(digest) on delete cascade,
  state_digest text not null,
  encrypted_attempt text not null,
  key_version text not null,
  draft jsonb,
  expires_at timestamptz not null,
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists ontrac.oauth_connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references ontrac.users(id) on delete cascade,
  encrypted_tokens text,
  key_version text not null,
  scopes text[] not null,
  expires_at timestamptz not null,
  token_version uuid not null default gen_random_uuid(),
  status text not null check (status in ('active', 'refreshing', 'reauthorize', 'revoked')),
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, id),
  check ((status = 'revoked') = (encrypted_tokens is null))
);

create table if not exists ontrac.goal_drafts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references ontrac.users(id) on delete cascade,
  questionnaire_version text not null,
  revision integer not null default 1,
  goal_type text,
  draft jsonb not null,
  selected_account_ids uuid[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists ontrac.accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references ontrac.users(id) on delete cascade,
  oauth_connection_id uuid not null,
  provider_account_id text not null,
  metadata jsonb not null,
  listed boolean not null default true,
  fetched_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, provider_account_id),
  foreign key (user_id, oauth_connection_id)
    references ontrac.oauth_connections(user_id, id) on delete cascade
);

revoke all on all tables in schema ontrac from public;
grant select, insert, update, delete on all tables in schema ontrac to ontrac_runtime;
commit;
