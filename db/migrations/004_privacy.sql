-- One-time, irreversible reset of M5 results for ALL users. Review counts first.
-- Stop old app instances. Never rerun migration 003 after this migration.
begin;

create table if not exists ontrac.saved_goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references ontrac.users(id) on delete cascade,
  request_id uuid not null,
  title text not null check (char_length(btrim(title)) between 1 and 100),
  questionnaire_version text not null,
  answers jsonb not null check (jsonb_typeof(answers) = 'object' and
    answers - array['goal_type','goal_name','monthly_contribution_usd','target_usd',
      'withdrawal_started','withdrawal_date','separate_expense','target_date','early_use',
      'early_date','willingness','loss_response','risk_confirmed','loss_capacity','reserve','forced_sale_risk'] = '{}'::jsonb),
  selected_account_ids uuid[] not null check (cardinality(selected_account_ids) > 0),
  saved_at timestamptz not null default now(),
  unique (user_id, request_id)
);
create index if not exists saved_goals_by_owner on ontrac.saved_goals(user_id, saved_at desc, id desc);

create table if not exists ontrac.snaptrade_consents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references ontrac.users(id) on delete cascade,
  terms_version text not null,
  terms_url text not null,
  accepted_at timestamptz not null,
  verified_at timestamptz not null default now()
);
create index if not exists consent_by_owner on ontrac.snaptrade_consents(user_id, terms_version);

revoke all on ontrac.saved_goals, ontrac.snaptrade_consents from public, ontrac_runtime;
grant select, insert, delete on ontrac.saved_goals to ontrac_runtime;
grant select, insert on ontrac.snaptrade_consents to ontrac_runtime;
alter table ontrac.saved_goals enable row level security;
alter table ontrac.snaptrade_consents enable row level security;
drop policy if exists goal_owner on ontrac.saved_goals;
create policy goal_owner on ontrac.saved_goals to ontrac_runtime
  using (user_id = nullif(current_setting('ontrac.owner', true), '')::uuid)
  with check (user_id = nullif(current_setting('ontrac.owner', true), '')::uuid);
drop policy if exists consent_owner on ontrac.snaptrade_consents;
create policy consent_owner on ontrac.snaptrade_consents to ontrac_runtime
  using (user_id = nullif(current_setting('ontrac.owner', true), '')::uuid)
  with check (user_id = nullif(current_setting('ontrac.owner', true), '')::uuid);

-- A revision can be saved only after a successful comparison. No values are needed.
alter table ontrac.goal_drafts add column if not exists compared boolean not null default false;
alter table ontrac.goal_drafts drop column if exists latest_comparison;
drop table if exists ontrac.saved_analyses;

commit;
