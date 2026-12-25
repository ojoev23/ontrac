import "server-only";
import type { PoolClient } from "pg";
import { draftSchema, newGoalDraft } from "../questionnaire-model";
import type { StoredDraft, SavedSummary, SavedView, HoldingEvidence, AccountView, PortfolioResults } from "../snaptrade-contract";
import type { AllocationResult } from "../allocation";
import type { Classification, Source } from "../exposure";
import { Problem, transaction, type Config } from "./config";
import type { Owner } from "./snaptrade-store";

export type AnalysisSnapshot = {
  schemaVersion: 1;
  answers: SavedView["answers"];
  questionnaireVersion: StoredDraft["draft"]["version"];
  reference: AllocationResult;
  calculationVersion: "comparison-v1";
  assumptions: readonly string[];
  portfolio: PortfolioResults;
  selectedAccounts: AccountView[];
  holdings: { accountId: string; rows: HoldingEvidence[] }[];
  benchmark: {
    version: "vti-vxus-70-30-v1";
    taxonomy: string;
    license: "CC BY 4.0";
    components: { weight: string; classification: Classification; source: Source }[];
    weights: NonNullable<PortfolioResults["exposure"]>["benchmarkWeights"];
    unknown: string | null;
    coverage: string | null;
  } | null;
};

type DraftKey = { draftId: string; revision: number };
type DraftRow = { id: string; revision: number; latest_comparison: AnalysisSnapshot | null };
type SnapshotRow = SavedSummary & { snapshot: AnalysisSnapshot };
const summary = 'id, title, analysis_date::text as "analysisDate", saved_at as "savedAt"';

async function asOwner<T>(config: Config, owner: Owner, operation: (db: PoolClient) => Promise<T>) {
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
    "select id, revision, latest_comparison from ontrac.goal_drafts where user_id=$1 and id=$2 and revision=$3 and is_active for update",
    [user, draftId, revision])).rows[0];
  if (!draft) throw new Problem(409, "The draft changed. Reload or compare again.");
  return draft;
}

async function ownedSnapshot(db: PoolClient, user: string, id: string) {
  const row = (await db.query<SnapshotRow>(
    `select ${summary}, snapshot from ontrac.saved_analyses where user_id=$1 and id=$2`, [user, id])).rows[0];
  if (!row) throw new Problem(404, "Saved analysis unavailable.");
  if (row.snapshot.schemaVersion !== 1) throw new Problem(409, "This saved analysis needs a compatible version of Ontrac.");
  return row;
}

export function saveAnalysis(config: Config, owner: Owner, input: DraftKey & { title: string; requestId: string }) {
  return asOwner(config, owner, async db => {
    const user = owner.userId;
    const find = async () => (await db.query<SavedSummary>(
      `select ${summary} from ontrac.saved_analyses where user_id=$1 and request_id=$2`, [user, input.requestId])).rows[0];
    const existing = await find();
    if (existing) return existing;
    const draft = await lockedDraft(db, user, input);
    const data = draft.latest_comparison;
    if (!data) throw new Problem(409, "Compare your selected accounts before saving.");
    const saved = await db.query<SavedSummary>(
      `insert into ontrac.saved_analyses (user_id, request_id, title, schema_version, source_draft_id, source_revision, analysis_date, snapshot)
       values($1,$2,$3,$4,$5,$6,$7,$8) on conflict(user_id, request_id) do nothing returning ${summary}`,
      [user, input.requestId, input.title, data.schemaVersion, draft.id, draft.revision, data.reference.analysisDate, data]);
    return saved.rows[0] ?? (await find())!;
  });
}

export function listAnalyses(config: Config, owner: Owner, after?: string) {
  return asOwner(config, owner, async db => {
    const result = await db.query<SavedSummary>(
      `select ${summary} from ontrac.saved_analyses a where user_id=$1 and ($2::uuid is null or
        (a.saved_at,a.id) < (select b.saved_at,b.id from ontrac.saved_analyses b where b.id=$2 and b.user_id=$1))
       order by saved_at desc, id desc limit 26`, [owner.userId, after ?? null]);
    return { items: result.rows.slice(0, 25), next: result.rows.length > 25 ? result.rows[24].id : null };
  });
}

export function openAnalysis(config: Config, owner: Owner, id: string): Promise<SavedView> {
  return asOwner(config, owner, async db => {
    const { snapshot, ...row } = await ownedSnapshot(db, owner.userId, id);
    return { ...row, reference: snapshot.reference, answers: snapshot.answers,
      portfolio: snapshot.portfolio, assumptions: snapshot.assumptions };
  });
}

export function deleteAnalysis(config: Config, owner: Owner, id: string) {
  return asOwner(config, owner, async db => {
    const result = await db.query("delete from ontrac.saved_analyses where user_id=$1 and id=$2", [owner.userId, id]);
    if (!result.rowCount) throw new Problem(404, "Saved analysis unavailable.");
    return { deleted: true };
  });
}

export function beginDraft(config: Config, owner: Owner, current: DraftKey, from?: string): Promise<StoredDraft> {
  return asOwner(config, owner, async db => {
    const user = owner.userId;
    await lockedDraft(db, user, current);
    const saved = from ? (await ownedSnapshot(db, user, from)).snapshot : null;
    const draft = saved ? draftSchema.parse({ version: saved.questionnaireVersion, answers: saved.answers, step: "review", editing: false })
      : newGoalDraft();
    const accounts = saved?.selectedAccounts.map(account => account.id) ?? [];
    await db.query("update ontrac.goal_drafts set is_active=false, latest_comparison=null, updated_at=now() where id=$1 and user_id=$2",
      [current.draftId, user]);
    const fresh = (await db.query<{ id: string; revision: number; selected_account_ids: string[] }>(
      `insert into ontrac.goal_drafts(user_id,questionnaire_version,goal_type,draft,selected_account_ids)
       values($1,$2,$3,$4,$5) returning id, revision, selected_account_ids`,
      [user, draft.version, draft.answers.goal_type, draft, accounts])).rows[0];
    return { id: fresh.id, revision: fresh.revision, draft, selectedAccountIds: fresh.selected_account_ids };
  });
}
