begin;

alter table ontrac.goal_drafts add column if not exists is_active boolean not null default true;
alter table ontrac.goal_drafts add column if not exists latest_comparison jsonb;
alter table ontrac.goal_drafts drop constraint if exists goal_drafts_user_id_key;
create unique index if not exists one_active_goal_per_user on ontrac.goal_drafts(user_id) where is_active;

create table if not exists ontrac.saved_analyses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references ontrac.users(id) on delete cascade,
  request_id uuid not null,
  title text not null check (char_length(btrim(title)) between 1 and 100),
  schema_version integer not null check (schema_version = 1),
  source_draft_id uuid not null,
  source_revision integer not null check (source_revision > 0),
  analysis_date date not null,
  saved_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  snapshot jsonb not null,
  unique (user_id, request_id)
);

create index if not exists saved_analyses_by_owner on ontrac.saved_analyses(user_id, saved_at desc, id desc);
revoke all on ontrac.saved_analyses from public, ontrac_runtime;
grant select, insert, delete on ontrac.saved_analyses to ontrac_runtime;
alter table ontrac.saved_analyses enable row level security;
drop policy if exists saved_analysis_owner on ontrac.saved_analyses;
create policy saved_analysis_owner on ontrac.saved_analyses to ontrac_runtime
  using (user_id = nullif(current_setting('ontrac.owner', true), '')::uuid)
  with check (user_id = nullif(current_setting('ontrac.owner', true), '')::uuid);

commit;
