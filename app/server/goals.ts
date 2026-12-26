import "server-only";
import type { PoolClient } from "pg";
import { draftSchema, newGoalDraft, type Draft } from "../questionnaire-model";
import type { StoredDraft, SavedSummary } from "../snaptrade-contract";
import { Problem, transaction, type Config } from "./config";
import type { Owner } from "./snaptrade-store";

type DraftKey = { draftId: string; revision: number };
type DraftRow = { draft: Draft; compared: boolean; selected_account_ids: string[] };
type GoalRow = SavedSummary & {
  answers: Draft["answers"]; questionnaire_version: string; selected_account_ids: string[];
};
const summary = 'id, title, saved_at as "savedAt"';

function asOwner<T>(config: Config, owner: Owner, operation: (db: PoolClient) => Promise<T>) {
  return transaction(config, async db => {
    const session = await db.query(
      "select 1 from ontrac.sessions where digest=$1 and user_id=$2 and expires_at>now() for share",
      [owner.digest, owner.userId]);
    if (!session.rowCount) throw new Problem(401, "Your session expired. Sign in again.");
    await db.query("select set_config('ontrac.owner', $1, true)", [owner.userId]);
    return operation(db);
  });
}

async function lockedDraft(db: PoolClient, user: string, { draftId, revision }: DraftKey) {
  const draft = (await db.query<DraftRow>(
    "select draft, compared, selected_account_ids from ontrac.goal_drafts where user_id=$1 and id=$2 and revision=$3 and is_active for update",
    [user, draftId, revision])).rows[0];
  if (!draft) throw new Problem(409, "The draft changed. Reload or compare again.");
  return draft;
}

async function ownedGoal(db: PoolClient, user: string, id: string) {
  const row = (await db.query<GoalRow>(
    `select ${summary}, questionnaire_version, answers, selected_account_ids from ontrac.saved_goals where user_id=$1 and id=$2`,
    [user, id])).rows[0];
  if (!row) throw new Problem(404, "Saved goal unavailable.");
  const parsed = draftSchema.safeParse({ version: row.questionnaire_version, answers: row.answers, step: "review", editing: false });
  if (!parsed.success) throw new Problem(409, "This goal needs a compatible version of Ontrac.");
  return { draft: parsed.data, accountIds: row.selected_account_ids };
}

export function readGoal(config: Config, owner: Owner, id: string) {
  return asOwner(config, owner, db => ownedGoal(db, owner.userId, id));
}

export function saveGoal(config: Config, owner: Owner, input: DraftKey & { title: string; requestId: string }) {
  return asOwner(config, owner, async db => {
    const user = owner.userId;
    const find = async () => (await db.query<SavedSummary>(
      `select ${summary} from ontrac.saved_goals where user_id=$1 and request_id=$2`, [user, input.requestId])).rows[0];
    const existing = await find();
    if (existing) return existing;
    const row = await lockedDraft(db, user, input);
    if (!row.compared || !row.selected_account_ids.length) throw new Problem(409, "Compare your selected accounts before saving.");
    const { version, answers } = draftSchema.parse(row.draft);
    const saved = await db.query<SavedSummary>(
      `insert into ontrac.saved_goals (user_id, request_id, title, questionnaire_version, answers, selected_account_ids)
       values($1,$2,$3,$4,$5,$6) on conflict(user_id, request_id) do nothing returning ${summary}`,
      [user, input.requestId, input.title, version, answers, row.selected_account_ids]);
    return saved.rows[0] ?? (await find())!;
  });
}

export function listGoals(config: Config, owner: Owner, after?: string) {
  return asOwner(config, owner, async db => {
    const result = await db.query<SavedSummary>(
      `select ${summary} from ontrac.saved_goals a where user_id=$1 and ($2::uuid is null or
        (a.saved_at,a.id) < (select b.saved_at,b.id from ontrac.saved_goals b where b.id=$2 and b.user_id=$1))
       order by saved_at desc, id desc limit 26`, [owner.userId, after ?? null]);
    return { items: result.rows.slice(0, 25), next: result.rows.length > 25 ? result.rows[24].id : null };
  });
}

export function deleteGoal(config: Config, owner: Owner, id: string) {
  return asOwner(config, owner, async db => {
    const result = await db.query("delete from ontrac.saved_goals where user_id=$1 and id=$2", [owner.userId, id]);
    if (!result.rowCount) throw new Problem(404, "Saved goal unavailable.");
    return { deleted: true };
  });
}

export function beginDraft(config: Config, owner: Owner, current: DraftKey, from?: string): Promise<StoredDraft> {
  return asOwner(config, owner, async db => {
    const user = owner.userId;
    await lockedDraft(db, user, current);
    const saved = from ? await ownedGoal(db, user, from) : null;
    const draft = saved?.draft ?? newGoalDraft();
    await db.query("update ontrac.goal_drafts set is_active=false, compared=false, updated_at=now() where id=$1 and user_id=$2",
      [current.draftId, user]);
    const fresh = (await db.query<{ id: string; revision: number; selected_account_ids: string[] }>(
      `insert into ontrac.goal_drafts(user_id,questionnaire_version,goal_type,draft,selected_account_ids)
       values($1,$2,$3,$4,$5) returning id, revision, selected_account_ids`,
      [user, draft.version, draft.answers.goal_type, draft, saved?.accountIds ?? []])).rows[0];
    return { id: fresh.id, revision: fresh.revision, draft, selectedAccountIds: fresh.selected_account_ids };
  });
}
