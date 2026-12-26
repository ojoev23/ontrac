import "server-only";
import { termsUrl, termsVersion } from "../snaptrade-terms";
import type { PoolClient } from "pg";
import { draftSchema, type Draft } from "../questionnaire-model";
import type { SessionView, StoredDraft } from "../snaptrade-contract";
import { database, Problem, transaction, type Config } from "./config";
import { digest, randomSecret, seal, unseal } from "./secret-storage";
import { oauth, readGrant, type Grant, type TokenPair } from "./snaptrade";

export const sessionCookie = "__Host-ontrac_session";
export const guestSeconds = 10 * 60;
export const sessionSeconds = 7 * 24 * 60 * 60;

export type Session = { digest: string; userId: string | null };
export type Owner = { digest: string; userId: string };
type Attempt = { nonce: string; codeVerifier: string; draft: Draft | null };
type AttemptSecrets = Omit<Attempt, "draft"> & { termsVersion: string; acceptedAt: string };
type DraftRow = { id: string; revision: number; draft: unknown; selected_account_ids: string[] };
type Connection = {
  id: string; encrypted_tokens: string | null; key_version: string; token_version: string;
  scopes: string[]; expires_at: Date; updated_at: Date;
  status: "active" | "refreshing" | "reauthorize" | "revoked";
};

export function cookieDigest(cookie: string | undefined) {
  return cookie && /^[A-Za-z0-9_-]{43}$/.test(cookie) ? digest(cookie) : null;
}

export async function findSession(config: Config, sessionDigest: string | null): Promise<Session | null> {
  if (!sessionDigest) return null;
  const result = await database(config).query<{ user_id: string | null }>(
    "select user_id from ontrac.sessions where digest = $1 and expires_at > now()", [sessionDigest]);
  return result.rows[0] ? { digest: sessionDigest, userId: result.rows[0].user_id } : null;
}

const draftFields = "id, revision, draft, selected_account_ids";
function storedDraft(row: DraftRow): StoredDraft {
  return { id: row.id, revision: row.revision, draft: draftSchema.parse(row.draft), selectedAccountIds: row.selected_account_ids };
}

async function hasConsent(db: PoolClient, userId: string) {
  await db.query("select set_config('ontrac.owner', $1, true)", [userId]);
  const result = await db.query(
    "select 1 from ontrac.snaptrade_consents where user_id=$1 and terms_version=$2 limit 1", [userId, termsVersion]);
  return !!result.rowCount;
}

export async function sessionView(config: Config, session: Session | null): Promise<SessionView> {
  if (!session?.userId) return { status: "disconnected", draft: null };
  const result = await database(config).query<DraftRow & { status: Connection["status"] | null }>(
    `select d.id, d.revision, d.draft, d.selected_account_ids, c.status
     from ontrac.sessions s join ontrac.goal_drafts d on d.user_id = s.user_id and d.is_active
     left join ontrac.oauth_connections c on c.user_id = s.user_id
     where s.digest = $1 and s.user_id = $2 and s.expires_at > now()`, [session.digest, session.userId]);
  const row = result.rows[0];
  if (!row) return { status: "disconnected", draft: null };
  const userId = session.userId;
  const connected = (row.status === "active" || row.status === "refreshing")
    && await transaction(config, db => hasConsent(db, userId));
  return { status: connected ? "connected" : "reauthorize", draft: storedDraft(row) };
}

export async function saveAttempt(config: Config, session: Session | null, state: string, attempt: Attempt) {
  const cookie = session ? null : randomSecret();
  const sessionDigest = session?.digest ?? digest(cookie!);
  await transaction(config, async (db) => {
    // Stop before redirecting a user if a pre-privacy database cannot record consent.
    await db.query("select 1 from ontrac.snaptrade_consents limit 0");
    await db.query("delete from ontrac.sessions where expires_at <= now()");
    if (cookie) await db.query(
      "insert into ontrac.sessions(digest, expires_at) values($1, now() + interval '10 minutes')",
      [sessionDigest]);
    await db.query(
      `insert into ontrac.oauth_attempts(session_digest, state_digest, encrypted_attempt, key_version, draft, expires_at)
       values($1, $2, $3, $4, $5, now() + interval '10 minutes')
       on conflict(session_digest) do update set state_digest = excluded.state_digest,
       encrypted_attempt = excluded.encrypted_attempt, key_version = excluded.key_version,
       draft = excluded.draft, expires_at = excluded.expires_at, consumed_at = null, created_at = now()`,
      [sessionDigest, digest(state), seal(config, "attempt:" + sessionDigest, {
        nonce: attempt.nonce, codeVerifier: attempt.codeVerifier, termsVersion, acceptedAt: new Date().toISOString(),
      }), config.keyVersion, attempt.draft]);
  });
  return cookie;
}

export async function consumeAttempt(config: Config, sessionDigest: string, state: string): Promise<(Attempt & AttemptSecrets) | null> {
  const result = await database(config).query<{ encrypted_attempt: string; key_version: string; draft: unknown }>(
    `update ontrac.oauth_attempts a set consumed_at = now()
     from ontrac.sessions s
     where a.session_digest = s.digest and s.digest = $1 and a.state_digest = $2
       and a.consumed_at is null and s.expires_at > now() and a.expires_at > now()
     returning a.encrypted_attempt, a.key_version, a.draft`, [sessionDigest, digest(state)]);
  const row = result.rows[0];
  if (!row) return null;
  const secrets = unseal<AttemptSecrets>(config, "attempt:" + sessionDigest, row.key_version, row.encrypted_attempt);
  if (secrets.termsVersion !== termsVersion || !secrets.acceptedAt) return null;
  return {
    ...secrets,
    draft: row.draft === null ? null : draftSchema.parse(row.draft),
  };
}

async function lockConnection(db: PoolClient, userId: string) {
  const result = await db.query<Connection>(
    `select id, encrypted_tokens, key_version, token_version, scopes, expires_at, updated_at, status
     from ontrac.oauth_connections where user_id = $1 for update`, [userId]);
  return result.rows[0];
}

function tokensFor(config: Config, userId: string, row: Connection): TokenPair {
  return unseal(config, "tokens:" + userId, row.key_version, row.encrypted_tokens!);
}

function encryptedGrant(config: Config, userId: string, grant: Grant) {
  return seal(config, "tokens:" + userId, { accessToken: grant.accessToken, refreshToken: grant.refreshToken });
}

async function writeGrant(db: PoolClient, config: Config, userId: string, grant: Grant) {
  await db.query(
    `insert into ontrac.oauth_connections(user_id, encrypted_tokens, key_version, scopes, expires_at, status)
     values($1, $2, $3, $4, $5, 'active')
     on conflict(user_id) do update set encrypted_tokens = excluded.encrypted_tokens,
       key_version = excluded.key_version, scopes = excluded.scopes, expires_at = excluded.expires_at,
       token_version = gen_random_uuid(), status = 'active', revoked_at = null, updated_at = now()`,
    [userId, encryptedGrant(config, userId, grant), config.keyVersion, grant.scopes, grant.expiresAt]);
}

export async function installAuthorization(
  config: Config, sessionDigest: string, identity: { issuer: string; subject: string }, grant: Grant, draft: Draft | null, acceptedAt: string,
) {
  const cookie = randomSecret();
  await transaction(config, async (db) => {
    const session = (await db.query<{ user_id: string | null }>(
      "select user_id from ontrac.sessions where digest = $1 and expires_at > now() for update",
      [sessionDigest])).rows[0];
    if (!session) throw new Problem(401, "Restart the SnapTrade connection.");
    if (session.user_id) {
      const matching = await db.query(
        "select 1 from ontrac.users where id = $1 and oidc_issuer = $2 and oidc_subject = $3",
        [session.user_id, identity.issuer, identity.subject]);
      if (!matching.rowCount) throw new Problem(403, "Reconnect with the same SnapTrade user.");
    }
    const userId = (await db.query<{ id: string }>(
      `insert into ontrac.users(oidc_issuer, oidc_subject) values($1, $2)
       on conflict(oidc_issuer, oidc_subject) do update set updated_at = now() returning id`,
      [identity.issuer, identity.subject])).rows[0].id;
    const previous = await lockConnection(db, userId);
    if (previous?.status === "refreshing" && Date.now() - previous.updated_at.getTime() < 30_000) {
      throw new Problem(409, "SnapTrade is refreshing. Try connecting again in a moment.");
    }
    if (previous?.encrypted_tokens) {
      const tokens = tokensFor(config, userId, previous);
      await oauth(config).revokeToken({ token: tokens.refreshToken, tokenTypeHint: "refresh_token" });
    }
    await writeGrant(db, config, userId, grant);
    await db.query("select set_config('ontrac.owner', $1, true)", [userId]);
    await db.query(
      "insert into ontrac.snaptrade_consents(user_id, terms_version, terms_url, accepted_at) values($1,$2,$3,$4)",
      [userId, termsVersion, termsUrl, acceptedAt]);
    await db.query("update ontrac.accounts set listed = false, updated_at = now() where user_id = $1", [userId]);

    if (!session.user_id && draft) {
      // The user explicitly chose to connect this tab's questionnaire.
      await db.query(
        `insert into ontrac.goal_drafts(user_id, questionnaire_version, goal_type, draft)
         values($1, $2, $3, $4) on conflict(user_id) where is_active do update set draft = excluded.draft,
         goal_type = excluded.goal_type, questionnaire_version = excluded.questionnaire_version,
         selected_account_ids = '{}', compared = false, revision = ontrac.goal_drafts.revision + 1, updated_at = now()`,
        [userId, draft.version, draft.answers.goal_type, draft]);
    }
    await db.query("delete from ontrac.sessions where digest = $1", [sessionDigest]);
    await db.query(
      "insert into ontrac.sessions(digest, user_id, expires_at) values($1, $2, now() + interval '7 days')",
      [digest(cookie), userId]);
  });
  return cookie;
}

export async function updateDraft(config: Config, owner: Owner, id: string, revision: number, draft: Draft) {
  const result = await database(config).query<DraftRow>(
    `update ontrac.goal_drafts d set draft = $4, questionnaire_version = $5, goal_type = $6,
       revision = revision + 1, compared = false, updated_at = now()
     where d.user_id = $1 and d.id = $2 and d.revision = $3 and d.is_active
       and exists (select 1 from ontrac.sessions s where s.user_id = d.user_id and digest = $7 and expires_at > now())
     returning ${draftFields}`,
    [owner.userId, id, revision, draft, draft.version, draft.answers.goal_type, owner.digest]);
  if (!result.rows[0]) throw new Problem(409, "This draft changed in another tab. Reload to continue.");
  return storedDraft(result.rows[0]);
}

export async function readDraft(config: Config, owner: Owner, id: string, revision: number) {
  const result = await database(config).query<DraftRow>(
    `select ${draftFields} from ontrac.goal_drafts d where user_id = $1 and id = $2 and revision = $3 and d.is_active
     and exists (select 1 from ontrac.sessions s where s.user_id = d.user_id and digest = $4 and expires_at > now())`,
    [owner.userId, id, revision, owner.digest]);
  if (!result.rows[0]) throw new Problem(409, "This draft changed in another tab. Reload to continue.");
  return storedDraft(result.rows[0]);
}

export async function saveSelection(db: PoolClient, owner: Owner, id: string, revision: number, accountIds: string[], tokenVersion: string) {
  const result = await db.query<DraftRow>(
    `update ontrac.goal_drafts d set selected_account_ids = $4, compared = true, revision = revision + 1, updated_at = now()
     where d.user_id = $1 and d.id = $2 and d.revision = $3 and d.is_active
       and exists (select 1 from ontrac.sessions s where s.user_id = d.user_id and digest = $5 and expires_at > now())
       and exists (select 1 from ontrac.oauth_connections c where c.user_id = d.user_id and c.status = 'active' and token_version = $6)
     returning ${draftFields}`, [owner.userId, id, revision, accountIds, owner.digest, tokenVersion]);
  if (!result.rows[0]) throw new Problem(409, "The draft or connection changed. Refresh and try again.");
  return storedDraft(result.rows[0]);
}

export async function getAccess(config: Config, owner: Owner, rejectedVersion?: string) {
  const decision = await transaction(config, async (db) => {
    const row = await lockConnection(db, owner.userId);
    const session = await db.query(
      "select 1 from ontrac.sessions where digest = $1 and user_id = $2 and expires_at > now()", [owner.digest, owner.userId]);
    if (!session.rowCount || !row?.encrypted_tokens || row.status === "reauthorize" || row.status === "revoked"
      || !await hasConsent(db, owner.userId)) {
      return { kind: "reauthorize" } as const;
    }
    if (row.status === "refreshing") {
      if (Date.now() - row.updated_at.getTime() < 30_000) return { kind: "busy" } as const;
      await db.query("update ontrac.oauth_connections set status = 'reauthorize', updated_at = now() where user_id = $1", [owner.userId]);
      return { kind: "reauthorize" } as const;
    }
    const pair = tokensFor(config, owner.userId, row);
    if (row.expires_at.getTime() > Date.now() + 60_000 && rejectedVersion !== row.token_version) {
      return { kind: "valid", accessToken: pair.accessToken, version: row.token_version } as const;
    }
    // Commit the marker before calling SnapTrade so a crash cannot replay
    // the old refresh token after the provider may have rotated it.
    await db.query("update ontrac.oauth_connections set status = 'refreshing', updated_at = now() where user_id = $1", [owner.userId]);
    return { kind: "refresh", pair, row } as const;
  });

  if (decision.kind === "valid") return decision;
  if (decision.kind === "busy") throw new Problem(409, "SnapTrade is refreshing. Try again in a moment.");
  if (decision.kind === "reauthorize") throw new Problem(401, "Reconnect SnapTrade to continue.");

  let grant: Grant;
  try {
    const replacement = await oauth(config).refreshToken({ refreshToken: decision.pair.refreshToken });
    grant = readGrant(replacement, decision.row.scopes);
    if (grant.refreshToken === decision.pair.refreshToken) throw new Error("Missing token rotation.");
  } catch {
    await database(config).query(
      "update ontrac.oauth_connections set status = 'reauthorize', updated_at = now() where user_id = $1 and token_version = $2 and status = 'refreshing'",
      [owner.userId, decision.row.token_version]);
    throw new Problem(401, "Reconnect SnapTrade to continue.");
  }

  const result = await database(config).query<{ token_version: string }>(
    `update ontrac.oauth_connections set encrypted_tokens = $3, key_version = $4, scopes = $5,
       expires_at = $6, token_version = gen_random_uuid(), status = 'active', updated_at = now()
     where user_id = $1 and token_version = $2 and status = 'refreshing' returning token_version`,
    [owner.userId, decision.row.token_version, encryptedGrant(config, owner.userId, grant), config.keyVersion, grant.scopes, grant.expiresAt]);
  if (!result.rows[0]) {
    await oauth(config).revokeToken({ token: grant.refreshToken, tokenTypeHint: "refresh_token" }).catch(() => {});
    throw new Problem(401, "Reconnect SnapTrade to continue.");
  }
  return { accessToken: grant.accessToken, version: result.rows[0].token_version };
}

export async function disconnect(config: Config, owner: Owner, deleteForDraft?: string) {
  await transaction(config, async (db) => {
    const row = await lockConnection(db, owner.userId);
    const session = await db.query(
      "select 1 from ontrac.sessions where digest = $1 and user_id = $2 and expires_at > now()", [owner.digest, owner.userId]);
    if (!session.rowCount) throw new Problem(401, "Your session expired.");
    if (deleteForDraft) {
      // Also bind confirmation to the account shown in this tab, in case the cookie changed.
      const current = await db.query(
        "select 1 from ontrac.goal_drafts where id=$1 and user_id=$2 and is_active for update",
        [deleteForDraft, owner.userId]);
      if (!current.rowCount) throw new Problem(409, "The current account or goal changed. Reload before deleting.");
    }
    if (row?.status === "refreshing" && Date.now() - row.updated_at.getTime() < 30_000) {
      throw new Problem(409, "SnapTrade is refreshing. Try disconnecting in a moment.");
    }
    if (row?.encrypted_tokens) {
      const pair = tokensFor(config, owner.userId, row);
      try {
        await oauth(config).revokeToken({ token: pair.refreshToken, tokenTypeHint: "refresh_token" });
      } catch {
        throw new Problem(503, "SnapTrade access could not be revoked. Your account is unchanged. Please retry.");
      }
      await db.query(
        "update ontrac.oauth_connections set encrypted_tokens = null, status = 'revoked', revoked_at = now(), updated_at = now() where user_id = $1",
        [owner.userId]);
    }
    if (deleteForDraft) {
      // All owned rows, including sessions and their pending OAuth attempts, cascade.
      const deleted = await db.query("delete from ontrac.users where id=$1", [owner.userId]);
      if (!deleted.rowCount) throw new Problem(409, "Account unavailable. Reload and retry.");
      return;
    }
    await db.query("delete from ontrac.accounts where user_id = $1", [owner.userId]);
    await db.query("update ontrac.goal_drafts set selected_account_ids = '{}', compared = false, revision = revision + 1, updated_at = now() where user_id = $1", [owner.userId]);
  });
}

export async function signOut(config: Config, owner: Owner) {
  await database(config).query("delete from ontrac.sessions where digest = $1 and user_id = $2", [owner.digest, owner.userId]);
}
