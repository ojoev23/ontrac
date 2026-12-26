import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { GET, POST } from "../api/snaptrade/route";
import { GET as callback } from "../oauth/snaptrade/callback/route";
import { restoreDraft } from "../questionnaire-model";
import { termsVersion, termsUrl } from "../snaptrade-terms";
import { single } from "../exposure";
import { configuration, database, transaction } from "./config";
import { findSession, getAccess, sessionCookie, cookieDigest } from "./snaptrade-store";

vi.mock("server-only", () => ({}));

const provider = vi.hoisted(() => ({
  exchange: vi.fn(),
  refresh: vi.fn(),
  revoke: vi.fn(),
  read: vi.fn(),
}));

vi.mock("./snaptrade", async (importOriginal) => {
  const real = await importOriginal<typeof import("./snaptrade")>();
  return {
    ...real,
    oauth: () => ({ exchangeCode: provider.exchange, refreshToken: provider.refresh, revokeToken: provider.revoke }),
    readClient: provider.read,
    verifiedIdentity: async (raw: { fixtureSubject: string }) => ({
      issuer: real.issuer, subject: raw.fixtureSubject,
    }),
  };
});

const databaseUrl = process.env.ONTRAC_TEST_DATABASE_URL;
const origin = "http://localhost:3000";
const unique = randomUUID();
let fixturePrice = 100;
const draft = structuredClone(restoreDraft());
draft.step = "preview";
Object.assign(draft.answers, {
  goal_type: "house", goal_name: "Preserved goal", target_date: "2033-12-19", early_use: "no",
  willingness: "moderate", reserve: "enough", loss_capacity: "manageable", forced_sale_risk: "no",
});

function request(action?: Record<string, unknown>, cookie?: string, requestOrigin = origin) {
  const headers = new Headers();
  if (cookie) headers.set("cookie", cookie);
  if (action) {
    headers.set("origin", requestOrigin);
    headers.set("content-type", "application/json");
  }
  return new NextRequest(origin + "/api/snaptrade", action
    ? { method: "POST", headers, body: JSON.stringify(action) }
    : { headers });
}

function returnedCookie(response: Response) {
  return response.headers.get("set-cookie")!.split(";")[0];
}

async function start() {
  const response = await POST(request({ action: "connect", draft, accepted: true, termsVersion }));
  expect(response.status).toBe(200);
  const cookie = response.headers.get("set-cookie")!;
  for (const attribute of ["Path=/", "HttpOnly", "Secure", "SameSite=lax"]) {
    expect(cookie.split(";").map((part) => part.trim())).toContain(attribute);
  }
  const { url } = await response.json();
  return { state: new URL(url).searchParams.get("state")!, cookie: returnedCookie(response) };
}

function finish(cookie: string, params: Record<string, string>) {
  return callback(new NextRequest(origin + "/oauth/snaptrade/callback?" + new URLSearchParams(params), {
    headers: { cookie },
  }));
}

async function authorize(label: string) {
  const attempt = await start();
  const response = await finish(attempt.cookie, { state: attempt.state, code: label });
  expect(response.headers.get("location")).toBe("/?snaptrade=connected");
  const cookie = returnedCookie(response);
  expect(cookie).not.toBe(attempt.cookie);
  const stored = await GET(request(undefined, cookie));
  return { cookie, view: await stored.json() };
}

function grant(label: string) {
  return {
    accessToken: "access-" + label, refreshToken: "refresh-" + label, expiresIn: 3600,
    tokenType: "Bearer", scope: "openid read", raw: { fixtureSubject: unique + ":" + label },
  };
}

function expireFixtureCache() {
  return database(configuration()!).query(
    `update ontrac.instrument_classifications set retrieved_at=now()-interval '2 days',
     classification=jsonb_set(classification,'{fetched}',to_jsonb((now()-interval '2 days')::text))
     where instrument_key in ('fund/vti','fund/vxus','sec/test')`);
}

function providerAccount(id: string) {
  return { id, kind: "investment", connection_id: "connection", display_name: id, net_value: { currency: "USD" } };
}

describe.skipIf(!databaseUrl)("SnapTrade handlers with private PostgreSQL and provider fixtures", () => {
  beforeAll(() => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      const ticker = url.split("/").pop()!.split(".")[0].toUpperCase();
      const stock = ticker === "TEST";
      return Response.json({
        ticker, license: "CC BY 4.0", sector: "Information Technology", as_of: "2026-12-15",
        identifiers: { asset_type: stock ? "stock" : "etf", exchange: ticker === "VTI" ? "NYSE Arca" : "Nasdaq" },
        stock_pct: 80, holdings_as_of: "2026-09-30", category: { asset_class: "equity" },
        breakdown: { sectors_pct: { technology: 40 } },
      });
    }));
    const dbUrl = new URL(databaseUrl!);
    // The test only writes to an explicitly named, disposable local database.
    if (dbUrl.hostname !== "127.0.0.1" || dbUrl.pathname !== "/ontrac_m3_test" || dbUrl.username !== "ontrac_runtime") {
      throw new Error("ONTRAC_TEST_DATABASE_URL must name the disposable local database and restricted role.");
    }
    vi.stubEnv("ONTRAC_APP_ORIGIN", origin);
    vi.stubEnv("ONTRAC_DATABASE_URL", databaseUrl);
    vi.stubEnv("SNAPTRADE_OAUTH_CLIENT_ID", "fixture-client");
    vi.stubEnv("SNAPTRADE_OAUTH_CLIENT_SECRET", "fixture-server-secret");
    vi.stubEnv("ONTRAC_TOKEN_KEY", Buffer.alloc(32, 5).toString("base64"));
    provider.exchange.mockImplementation(async ({ code }) => grant(code));
    provider.revoke.mockResolvedValue(undefined);
    provider.read.mockImplementation((token: string) => {
      const own = token.includes("owner-b") ? ["B-one"] : ["A-one", "A-two"];
      return {
        connections: { listBrokerageAuthorizations: async () => ({ data: [{ id: "connection", disabled: false }] }) },
        accountInformation: {
          listAllUserAccounts: async () => ({ data: { results: own.map(providerAccount) } }),
          getAllAccountPositions: async ({ accountId }: { accountId: string }) => {
            if (!own.includes(accountId)) throw new Error("Unexpected account requested.");
            return { data: { results: accountId === "A-two" ? [] : [{
              instrument: { kind: "stock", symbol: "TEST", exchange: "XNAS", id: "test-id" },
              currency: "USD", price: String(fixturePrice), units: "2",
            }], data_freshness: {} } };
          },
          getAccountBalancesV2: async ({ accountId }: { accountId: string }) => {
            if (!own.includes(accountId)) throw new Error("Unexpected account requested.");
            const cash = accountId === "A-two" ? "80" : "20";
            const total = accountId === "A-two" ? "80" : String(fixturePrice * 2 + 20);
            return { data: { account_id: accountId, cash: [{ currency: "USD", amount: cash }],
              net_value: { currency: "USD", amount: total }, data_freshness: {}, margin: null } };
          },
        },
      };
    });
  });

  afterAll(async () => {
    const config = configuration();
    if (config) await database(config).end();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("rejects a foreign origin, validates state before exchange, and consumes a denied attempt once", async () => {
    expect((await POST(request({ action: "connect", draft, accepted: true, termsVersion }, undefined, "https://other.example"))).status).toBe(403);
    const attempt = await start();
    const calls = provider.exchange.mock.calls.length;
    expect((await finish(attempt.cookie, { state: "wrong", code: "ignored" })).headers.get("location")).toBe("/?snaptrade=error");
    expect((await finish(attempt.cookie, { state: attempt.state, error: "access_denied" })).headers.get("location")).toBe("/?snaptrade=denied");
    expect((await finish(attempt.cookie, { state: attempt.state, code: "ignored" })).headers.get("location")).toBe("/?snaptrade=error");
    expect(provider.exchange).toHaveBeenCalledTimes(calls);
  });

  it("requires explicit current consent and records it only on a verified connection", async () => {
    for (const data of [{}, { accepted: false, termsVersion }, { accepted: true, termsVersion: "old" }]) {
      expect((await POST(request({ action: "connect", draft, ...data }))).status).toBe(400);
    }
    const who = await authorize("consent");
    const config = configuration()!;
    const session = await findSession(config, cookieDigest(who.cookie.split("=")[1]));
    await transaction(config, async db => {
      await db.query("select set_config('ontrac.owner', $1, true)", [session!.userId]);
      const result = await db.query("select terms_version, terms_url, accepted_at <= verified_at as timely from ontrac.snaptrade_consents");
      expect(result.rows).toEqual([{ terms_version: termsVersion, terms_url: termsUrl, timely: true }]);
    });
    // A pre-migration user has an active grant but no acceptance record.
    const db = database(config);
    const legacy = (await db.query("insert into ontrac.users(oidc_issuer,oidc_subject) values('fixture',$1) returning id", [randomUUID()])).rows[0].id;
    await db.query("update ontrac.oauth_connections set user_id=$1 where user_id=$2", [legacy, session!.userId]);
    await db.query("update ontrac.goal_drafts set user_id=$1 where user_id=$2", [legacy, session!.userId]);
    await db.query("update ontrac.sessions set user_id=$1 where user_id=$2", [legacy, session!.userId]);
    expect((await (await GET(request(undefined, who.cookie))).json()).status).toBe("reauthorize");
    const reads = provider.read.mock.calls.length;
    expect((await POST(request({ action: "accounts" }, who.cookie))).status).toBe(401);
    expect(provider.read).toHaveBeenCalledTimes(reads);
    await db.query("delete from ontrac.users where id=any($1::uuid[])", [[legacy, session!.userId]]);
  });

  it("preserves the draft, scopes catalog and comparisons to the owner, and updates selected totals", async () => {
    const a = await authorize("owner-a");
    const b = await authorize("owner-b");
    expect(a.view).toMatchObject({ status: "connected", draft: { draft: { answers: { goal_name: "Preserved goal" } } } });
    expect(JSON.stringify(a.view)).not.toMatch(/access-owner|refresh-owner|fixture-server-secret/);
    const aList = await (await POST(request({ action: "accounts" }, a.cookie))).json();
    const bList = await (await POST(request({ action: "accounts" }, b.cookie))).json();
    expect(aList.accounts.map((item: { name: string }) => item.name)).toEqual(["A-one", "A-two"]);
    expect(bList.accounts.map((item: { name: string }) => item.name)).toEqual(["B-one"]);
    const selection = {
      action: "compare", draftId: a.view.draft.id, revision: a.view.draft.revision, analysisDate: "2026-12-19",
    };
    const apiCalls = provider.read.mock.calls.length;
    expect((await POST(request({ ...selection, accountIds: [bList.accounts[0].id] }, a.cookie))).status).toBe(404);
    expect((await POST(request({ ...selection, accountIds: [aList.accounts[0].id] }, b.cookie))).status).toBe(409);
    expect((await POST(request({ ...selection, accountIds: [aList.accounts[0].id] }))).status).toBe(401);
    expect(provider.read).toHaveBeenCalledTimes(apiCalls);
    await expireFixtureCache();
    const full = await (await POST(request({
      ...selection, accountIds: aList.accounts.map((item: { id: string }) => item.id),
    }, a.cookie))).json();
    expect(full.comparison.totalUsd).toBe("300");
    expect(full.exposure).toMatchObject({ equity: "200", coverage: "100", benchmarkCoverage: "50" });
    expect(vi.mocked(fetch).mock.calls.map(([url]) => url).sort()).toEqual([
      "https://tickerinside.com/api/v1/fund/vti.json", "https://tickerinside.com/api/v1/fund/vxus.json",
      "https://tickerinside.com/api/v1/sec/test.json",
    ]);
    expect(full.accounts[0]).toMatchObject({ holdingsUsd: "200", cashUsd: "20", reportedUsd: "220" });
    const reduced = await (await POST(request({
      ...selection, revision: full.draft.revision, accountIds: [aList.accounts[1].id, aList.accounts[1].id],
    }, a.cookie))).json();
    expect(reduced.comparison.totalUsd).toBe("80");
    expect(reduced.accounts).toHaveLength(1);
    expect((await POST(request({
      action: "save", draftId: a.view.draft.id, revision: a.view.draft.revision, draft,
    }, a.cookie))).status).toBe(409);
  });

  it("isolates corrections by user, retains through refresh and resets using the cached import", async () => {
    const first = await authorize("owner-edit");
    const other = await authorize("owner-other");
    async function run(user: typeof first, change?: unknown) {
      const { accounts } = await (await POST(request({ action: "accounts" }, user.cookie))).json();
      const { draft } = await (await GET(request(undefined, user.cookie))).json();
      return POST(request({ action: "compare", draftId: draft.id, revision: draft.revision, analysisDate: "2026-12-19",
        accountIds: [accounts[0].id], change }, user.cookie));
    }
    const initial = await (await run(first)).json();
    const key = initial.accounts[0].positions[0].classification.key;
    const correction = { assets: single("bonds"), sectors: {} };
    expect((await run(first, { key: "f".repeat(64), correction })).status).toBe(409);
    const edited = await (await run(first, { key, correction })).json();
    expect(edited.comparison.totalUsd).toBe(initial.comparison.totalUsd);
    expect(edited.exposure.equity).toBeNull();
    expect((await (await run(other)).json()).exposure.equity).toBe("200");
    const refreshed = await (await run(first)).json();
    expect(refreshed.accounts[0].positions[0].classification).toMatchObject({ correction, source: { cached: true } });
    expect((await (await run(first, { key, correction: null })).json()).exposure.equity).toBe("200");
    await expireFixtureCache();
    await vi.mocked(fetch).withImplementation(async () => { throw new Error("Offline"); }, async () => {
      const offline = await (await run(first)).json();
      expect(offline.accounts[0].positions[0].classification.source).toMatchObject({ cached: true, issue: expect.stringContaining("Refresh failed") });
      expect(offline.exposure.coverage).toBe("100");
    });
  });

  it("stores only goal inputs and fetches new owner-scoped results after edits, refresh and reset", async () => {
    const a = await authorize("owner-history");
    const b = await authorize("owner-other-history");
    const own = (action: Record<string, unknown>) => POST(request(action, a.cookie));
    const draftKey = (draft: { id: string; revision: number }) => ({ draftId: draft.id, revision: draft.revision });
    const save = (draft: { id: string; revision: number }, title: string, requestId = randomUUID()) =>
      own({ action: "save-goal", ...draftKey(draft), title, requestId });
    const { accounts } = await (await own({ action: "accounts" })).json();
    const compare = async (draft: { id: string; revision: number }, change?: unknown, date = "2026-12-19") => {
      const response = await own({ action: "compare", ...draftKey(draft), accountIds: [accounts[0].id], analysisDate: date, change });
      expect(response.status).toBe(200);
      return response.json();
    };
    expect((await save(a.view.draft, "No comparison yet")).status).toBe(409);
    expect((await own({ action: "save-goal", ...draftKey(a.view.draft), title: " ", requestId: randomUUID() })).status).toBe(400);
    const first = await compare(a.view.draft);
    const key = first.accounts[0].positions[0].classification.key;
    const correction = { assets: single("stocks"), sectors: { health_care: "1" } };
    const corrected = await compare(first.draft, { key, correction });
    expect((await save(first.draft, "Stale comparison")).status).toBe(409);
    const requestId = randomUUID();
    const saved = await (await save(corrected.draft, "Original plan", requestId)).json();
    expect((await (await save(corrected.draft, "Original plan", requestId)).json()).id).toBe(saved.id);
    const open = { action: "open-goal", id: saved.id, analysisDate: "2026-12-19" };
    const original = await (await own(open)).json();
    expect(original).toMatchObject({
      reference: { analysisDate: "2026-12-19", model_id: "S50", version: "allocation-v1.0" },
      portfolio: { comparison: { totalUsd: "220" }, accounts: [{ positions: [{ classification: { correction } }, {}] }] },
    });
    expect((await POST(request(open, b.cookie))).status).toBe(404);
    expect((await POST(request(open))).status).toBe(401);
    expect((await POST(request({ action: "delete-goal", id: saved.id }, b.cookie))).status).toBe(404);
    expect((await POST(request({ action: "new-draft", ...draftKey(b.view.draft), from: saved.id }, b.cookie))).status).toBe(404);
    expect((await (await POST(request({ action: "list-goals" }, b.cookie))).json()).items).toEqual([]);
    const db = database(configuration()!);
    expect((await db.query("select count(*)::int as visible, has_table_privilege('ontrac.saved_goals','update') as mutable from ontrac.saved_goals")).rows[0])
      .toEqual({ visible: 0, mutable: false });
    const owner = await findSession(configuration()!, cookieDigest(a.cookie.slice(sessionCookie.length + 1)));
    const stored = await transaction(configuration()!, async client => {
      await client.query("select set_config('ontrac.owner', $1, true)", [owner!.userId]);
      return (await client.query("select * from ontrac.saved_goals where id=$1", [saved.id])).rows[0];
    });
    expect(stored).toEqual({
      id: saved.id, user_id: owner!.userId, request_id: requestId, title: "Original plan",
      questionnaire_version: draft.version, answers: draft.answers, selected_account_ids: [accounts[0].id],
      saved_at: expect.any(Date),
    });
    const active = (await db.query("select * from ontrac.goal_drafts where id=$1", [corrected.draft.id])).rows[0];
    expect(active.revision).toBe(corrected.draft.revision);
    expect(active.draft).toEqual(draft);
    expect(active).not.toHaveProperty("latest_comparison");
    const later = await (await own({ ...open, analysisDate: "2032-12-19" })).json();
    expect(later.reference.model_id).toBe("S0");
    expect((await (await own({ ...open, analysisDate: "2034-12-19" })).json()).portfolio).toBeNull();
    const { draft: copy } = await (await own({ action: "new-draft", ...draftKey(corrected.draft), from: saved.id })).json();
    expect(copy.id).not.toBe(corrected.draft.id);
    expect(copy.draft.answers).toEqual(original.answers);
    expect(copy.selectedAccountIds).toEqual([accounts[0].id]);
    const { draft: edited } = await (await own({ action: "save", ...draftKey(copy), draft: {
      ...copy.draft, answers: { ...copy.draft.answers, target_date: "2028-12-19" },
    } })).json();
    fixturePrice = 170;
    let second;
    try {
      const current = await compare(edited, { key, correction: null }, "2026-12-20");
      expect(current.reference.model_id).toBe("S0");
      expect(current.comparison.totalUsd).toBe("360");
      expect(current.accounts[0].positions[0].classification.correction).toBeNull();
      const reopened = await (await own(open)).json();
      expect(reopened.portfolio.comparison.totalUsd).toBe("360");
      expect(reopened.portfolio.accounts[0].positions[0].classification.correction).toBeNull();
      expect(reopened.answers).toEqual(original.answers);
      second = await (await save(current.draft, "Shorter timeline")).json();
      const fresh = await (await own({ action: "new-draft", ...draftKey(current.draft) })).json();
      expect(fresh.draft).toMatchObject({ draft: { step: "goal", answers: { goal_type: null } }, selectedAccountIds: [] });
      expect(fresh.draft.id).not.toBe(current.draft.id);
    } finally { fixturePrice = 100; }
    const reads = provider.read.mock.calls.length;
    provider.read.mockImplementationOnce(() => { throw new Error("Offline"); });
    expect((await own(open)).status).toBe(502);
    provider.read.mockImplementationOnce(() => ({
      accountInformation: { listAllUserAccounts: async () => ({ data: { results: [] } }) },
      connections: { listBrokerageAuthorizations: async () => ({ data: [] }) },
    }));
    expect((await own(open)).status).toBe(409);
    expect((await (await own(open)).json()).portfolio.comparison.totalUsd).toBe("220");
    expect(provider.read.mock.calls.length).toBeGreaterThan(reads);
    const list = await (await own({ action: "list-goals" })).json();
    expect(list.items.map((item: { id: string }) => item.id)).toEqual([second.id, saved.id]);
    expect((await own({ action: "disconnect" })).status).toBe(200);
    expect((await own(open)).status).toBe(401);
    expect((await own({ action: "delete-goal", id: second.id })).status).toBe(200);
    expect((await own({ ...open, id: second.id })).status).toBe(404);
    expect((await (await own({ action: "list-goals" })).json()).items.map((item: {id: string}) => item.id)).toEqual([saved.id]);
    expect((await own({ action: "delete-account", draftId: (await (await GET(request(undefined, a.cookie))).json()).draft.id, confirm: true })).status).toBe(200);
  });

  it("revokes before deletion, clears every owned row and invalidates all sessions without deleting another user", async () => {
    const first = await authorize("erase");
    const a = await authorize("erase");
    const b = await authorize("keep");
    const config = configuration()!;
    const session = await findSession(config, cookieDigest(a.cookie.split("=")[1]));
    const own = (action: Record<string, unknown>) => POST(request(action, a.cookie));
    const { accounts } = await (await own({ action: "accounts" })).json();
    const draftId = a.view.draft.id;
    const compare = { action: "compare", draftId, accountIds: [accounts[0].id], analysisDate: "2026-12-19" };
    const firstResult = await (await own({ ...compare, revision: a.view.draft.revision })).json();
    const key = firstResult.accounts[0].positions[0].classification.key;
    const updated = await (await own({ ...compare, revision: firstResult.draft.revision,
      change: { key, correction: { assets: single("bonds"), sectors: {} } } })).json();
    expect((await own({ action: "save-goal", draftId, revision: updated.draft.revision, title: "Erase", requestId: randomUUID() })).status).toBe(201);
    const erase = { action: "delete-account", draftId, confirm: true };
    expect((await POST(request(erase))).status).toBe(401);
    expect((await POST(request(erase, b.cookie))).status).toBe(409);
    expect((await own({ ...erase, confirm: false })).status).toBe(400);
    expect((await own({ ...erase, userId: randomUUID() })).status).toBe(400);
    const pending = await own({ action: "connect", draft, accepted: true, termsVersion });
    const state = new URL((await pending.json()).url).searchParams.get("state")!;
    provider.revoke.mockRejectedValueOnce(new Error("Offline"));
    expect((await own(erase)).status).toBe(503);
    expect((await (await own({ action: "list-goals" })).json()).items).toHaveLength(1);
    const response = await own(erase);
    expect(response.status).toBe(200);
    expect(response.headers.get("set-cookie")).toContain("Max-Age=0");
    expect(provider.revoke).toHaveBeenLastCalledWith({ token: "refresh-erase", tokenTypeHint: "refresh_token" });
    expect((await finish(a.cookie, { state, code: "erase" })).headers.get("location")).toBe("/?snaptrade=error");
    expect((await POST(request({ action: "accounts" }, first.cookie))).status).toBe(401);
    expect((await own({ action: "list-goals" })).status).toBe(401);
    expect((await POST(request({ action: "accounts" }, b.cookie))).status).toBe(200);
    await transaction(config, async client => {
      await client.query("select set_config('ontrac.owner', $1, true)", [session!.userId]);
      for (const table of ["users", "sessions", "oauth_connections", "accounts", "goal_drafts",
        "saved_goals", "classification_overrides", "snaptrade_consents"]) {
        const rows = await client.query("select 1 from ontrac." + table + " where " + (table === "users" ? "id" : "user_id") + "=$1", [session!.userId]);
        expect(rows.rowCount, table).toBe(0);
      }
      expect((await client.query("select 1 from ontrac.oauth_attempts where session_digest=$1", [session!.digest])).rowCount).toBe(0);
    });
  });

  it("coordinates refresh, stops on an ambiguous failure, and revokes on disconnect", async () => {
    const authorized = await authorize("owner-refresh");
    const config = configuration()!;
    const session = await findSession(config, cookieDigest(authorized.cookie.slice(sessionCookie.length + 1)));
    const owner = { digest: session!.digest, userId: session!.userId! };
    const expire = () => database(config).query(
      "update ontrac.oauth_connections set expires_at = now() - interval '1 minute' where user_id = $1", [owner.userId]);
    await expire();
    let release: () => void = () => {};
    let started: () => void = () => {};
    const refreshing = new Promise<void>((resolve) => { started = resolve; });
    provider.refresh.mockImplementationOnce(async () => {
      started();
      await new Promise<void>((resolve) => { release = resolve; });
      return grant("rotated");
    });
    const first = getAccess(config, owner);
    await refreshing;
    try {
      await expect(getAccess(config, owner)).rejects.toMatchObject({ status: 409 });
    } finally {
      release();
    }
    const replacement = await first;
    expect(replacement.accessToken).toBe("access-rotated");
    const calls = provider.refresh.mock.calls.length;
    expect((await getAccess(config, owner)).accessToken).toBe("access-rotated");
    expect(provider.refresh).toHaveBeenCalledTimes(calls);

    await expire();
    provider.refresh.mockRejectedValueOnce(new Error("Ambiguous provider timeout"));
    await expect(getAccess(config, owner)).rejects.toMatchObject({ status: 401 });
    await expect(getAccess(config, owner)).rejects.toMatchObject({ status: 401 });
    expect(provider.refresh).toHaveBeenCalledTimes(calls + 1);

    provider.revoke.mockRejectedValueOnce(new Error("Network failure"));
    expect((await POST(request({ action: "disconnect" }, authorized.cookie))).status).toBe(503);
    const result = await POST(request({ action: "disconnect" }, authorized.cookie));
    expect(await result.json()).toMatchObject({ status: "reauthorize", draft: { draft: { answers: { goal_name: "Preserved goal" } } } });
    expect(provider.revoke).toHaveBeenLastCalledWith({ token: "refresh-rotated", tokenTypeHint: "refresh_token" });
    const row = await database(config).query("select encrypted_tokens from ontrac.oauth_connections where user_id = $1", [owner.userId]);
    expect(row.rows[0].encrypted_tokens).toBeNull();
  });
});
