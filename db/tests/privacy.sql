-- Run with psql on a fresh disposable local DB after migrations 001–003.
\set ON_ERROR_STOP on
do $$
begin
  if current_database() <> 'ontrac_m3_test' or inet_server_addr() is distinct from '127.0.0.1'::inet
     or exists (select 1 from ontrac.users) then
    raise exception 'Expected an empty local test database';
  end if;
end $$;
insert into ontrac.users(oidc_issuer, oidc_subject) values ('fixture','migration') returning id as owner \gset
insert into ontrac.goal_drafts(user_id, questionnaire_version, draft, latest_comparison)
values (:'owner','questionnaire-v1.0','{"answers":{"goal_name":"Keep"}}','{"price":"123.45"}')
returning id as draft_id \gset
insert into ontrac.goal_drafts(user_id, questionnaire_version, draft, latest_comparison, is_active)
values (:'owner','questionnaire-v1.0','{}','{"price":"123.45"}',false);
insert into ontrac.saved_analyses(user_id,request_id,title,schema_version,source_draft_id,source_revision,analysis_date,snapshot)
values (:'owner',gen_random_uuid(),'Remove',1,:'draft_id',1,current_date,'{"holdings":[{"price":"123.45"}]}');
insert into ontrac.classification_overrides(user_id,instrument_key,taxonomy_id,asset_fractions)
values (:'owner','fixture','v1','{}');
\ir ../migrations/004_privacy.sql
insert into ontrac.saved_goals(user_id,request_id,title,questionnaire_version,answers,selected_account_ids)
values (:'owner', gen_random_uuid(),'Keep','questionnaire-v1.0','{"goal_name":"Keep"}',array[gen_random_uuid()]);
\ir ../migrations/004_privacy.sql
do $$
begin
  if to_regclass('ontrac.saved_analyses') is not null
    or exists (select from information_schema.columns where table_schema='ontrac' and table_name='goal_drafts' and column_name='latest_comparison')
    or not exists (select from ontrac.goal_drafts where is_active and not compared and draft#>>'{answers,goal_name}'='Keep')
    or (select count(*) from ontrac.saved_goals) <> 1
    or (select count(*) from ontrac.classification_overrides) <> 1
  then raise exception 'Privacy migration regression'; end if;
end $$;
delete from ontrac.users where id=:'owner';
