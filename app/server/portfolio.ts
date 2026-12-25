import "server-only";
import Decimal from "decimal.js";
import type { ConnectionAccount, AccountBalancesV2Response, AllAccountPositionsResponse, BrokerageAuthorization } from "snaptrade-typescript-sdk";
import { allocationAssumptions, selectAllocation } from "../allocation";
import { compareAssets, type Asset, type ValuedHolding } from "../asset-comparison";
import { isCalendarDate } from "../questionnaire-model";
import { benchmarks, identify, loadSources, type Identity } from "./tickerinside";
import { corrected, sectorComparison, single, splitHolding, taxonomy, type Change, type Correction, type ExposureInput } from "../exposure";
import type { AccountTotals, AccountView, HoldingEvidence, PortfolioResults, PortfolioView, PositionView } from "../snaptrade-contract";
import type { AnalysisSnapshot } from "./analyses";
import { database, Problem, transaction, type Config } from "./config";
import { readClient, upstreamStatus, type ReadClient } from "./snaptrade";
import { getAccess, readDraft, saveSelection, type Owner } from "./snaptrade-store";

const Money = Decimal.clone({ precision: 60 });
type AccountMetadata = Omit<AccountView, "id"> & { holdingsUnavailable: boolean };
type AccountRow = { id: string; provider_account_id: string; metadata: AccountMetadata };
type PositionInput = Pick<HoldingEvidence, "ticker" | "exchange" | "figi" | "brokerInstrumentId" | "currency" | "quantity" | "price" | "amount">;
type NormalizedPosition = ValuedHolding & { details: PositionView; identity?: Identity | null; input?: Partial<PositionInput> };
type AccountSnapshot = { totals: AccountTotals; holdings: NormalizedPosition[] };

function decimal(value: unknown) {
  return typeof value === "string" && /^-?\d{1,24}(\.\d{1,16})?$/.test(value) ? new Money(value) : null;
}

function usd(value: Decimal | null) {
  if (value === null) return null;
  return value.abs().lt("10000000000000000") ? value.toDecimalPlaces(8).toFixed() : null;
}

function timestamp(value: unknown) {
  return typeof value === "string" && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null;
}

export function normalizeAccounts(accounts: ConnectionAccount[], connections: BrokerageAuthorization[]) {
  if (!Array.isArray(accounts) || !Array.isArray(connections)) throw new Problem(502, "SnapTrade returned an unexpected account list.");
  const connectionsById = new Map(connections.map((item) => [item.id, item]));
  const unique = new Map<string, { provider_account_id: string; metadata: AccountMetadata }>();
  for (const account of accounts) {
    if (typeof account.id !== "string" || account.id.length === 0) throw new Problem(502, "SnapTrade returned an account without an identifier.");
    if (account.kind !== "investment" || ["closed", "archived", "unavailable"].includes(account.status ?? "")) continue;
    const connection = connectionsById.get(account.connection_id);
    const state = connection?.disabled;
    const sync = account.sync_status;
    const metadata: AccountMetadata = {
      name: account.display_name || "Brokerage account", institution: connection?.brokerage?.name ?? null,
      type: account.raw_type ?? null, currency: account.net_value?.currency ?? null,
      connection: state === true ? "disabled" : state === false ? "active" : "unknown",
      updatedAt: timestamp(sync?.positions),
      holdingsUnavailable: sync?.positions === null,
    };
    const institution = account.institution_id ?? connection?.brokerage?.id;
    const key = institution && account.institution_account_id
      ? JSON.stringify([institution, account.institution_account_id])
      : account.id;
    const existing = unique.get(key);
    if (!existing || (existing.metadata.connection !== "active" && metadata.connection === "active")) {
      unique.set(key, { provider_account_id: account.id, metadata });
    }
  }
  return [...new Map([...unique.values()].map((item) => [item.provider_account_id, item])).values()];
}

function missingPosition(id: string, label: string, asset: Asset, reason: string): NormalizedPosition {
  return { id, asset, usdValue: null, details: { label, kind: asset, usdValue: null, method: "unavailable", reason } };
}

export function normalizeSnapshot(account: AccountRow, positions: AllAccountPositionsResponse, balances: AccountBalancesV2Response): AccountSnapshot {
  if (!Array.isArray(positions.results) || balances.account_id !== account.provider_account_id
    || (balances.cash != null && !Array.isArray(balances.cash))) {
    throw new Problem(502, "SnapTrade returned holdings or balances we could not verify.");
  }
  const brokerCash = balances.cash ?? [];

  const holdings: NormalizedPosition[] = positions.results.map((position, index) => {
    const instrument = position.instrument;
    const kind = instrument?.kind ?? "unknown";
    const symbol = instrument && "symbol" in instrument && typeof instrument.symbol === "string" ? instrument.symbol : null;
    const id = account.id + ":position:" + index;
    const units = decimal(position.units);
    const price = decimal(position.price);
    const flagged = (instrument as { is_leveraged?: unknown } | undefined)?.is_leveraged === true;
    const unsupported = units?.lt(0) === true || price?.lt(0) === true || flagged
      || ["option", "future", "future_option", "cfd"].includes(kind);
    const asset: Asset = kind === "stock" || kind === "adr" || kind === "preferred_stock" ? "stocks"
      : kind === "bond" ? "bonds" : kind === "crypto" ? "other" : "unknown";
    const label = symbol || kind;
    const confirmedCash = instrument?.kind === "cash" && brokerCash.some((balance) =>
      balance.currency === instrument.code && decimal(balance.amount) !== null);
    const counted = position.cash_equivalent === true || confirmedCash;
    const instrumentId = instrument && "id" in instrument && typeof instrument.id === "string" ? instrument.id : null;
    const identity = identify(instrument);
    const input = {
      ticker: symbol, brokerInstrumentId: instrumentId, exchange: identity?.exchange ?? null, figi: identity?.figi ?? null,
      currency: position.currency ?? null, quantity: units ? position.units ?? null : null,
      price: price ? position.price ?? null : null,
    };
    if (counted) return {
      id, asset: "cash", usdValue: null, unsupported, cashEquivalentInBalance: true,
      input,
      details: { label, kind, usdValue: null, method: "counted_in_cash", reason: null },
    };
    // A per-share price verifies the dollar value, even when the ETF's asset split is unknown.
    const pricedByShare = kind === "stock" || kind === "etf";
    const value = !unsupported && pricedByShare && position.currency === "USD" && units !== null && price !== null
      ? usd(units.times(price))
      : null;
    return {
      id, asset, usdValue: value, unsupported,
      identity: value === null ? null : identity, input,
      details: {
        label, kind, usdValue: value, method: value === null ? "unavailable" : "shares_times_price",
        reason: value !== null ? null : unsupported ? "Unsupported position"
          : position.currency && position.currency !== "USD" ? "USD valuation unavailable"
          : pricedByShare ? "USD price or quantity unavailable" : "SnapTrade did not supply a verified USD market value",
      },
    };
  });

  let cashComplete = balances.cash != null;
  let cash = new Money(0);
  const currencies = new Set<string>();
  if (!cashComplete) {
    holdings.push(missingPosition(account.id + ":missing-cash", "Account cash", "cash", "SnapTrade did not report the cash balance."));
  }
  for (const balance of brokerCash) {
    if (currencies.has(balance.currency)) throw new Problem(502, "SnapTrade reported more than one cash balance for a currency.");
    currencies.add(balance.currency);
    const amount = decimal(balance.amount);
    const value = balance.currency === "USD" ? usd(amount) : null;
    const id = account.id + ":cash:" + balance.currency;
    if (value === null && !amount?.isZero()) {
      cashComplete = false;
      holdings.push({ ...missingPosition(id, balance.currency + " cash", "cash", "USD cash valuation unavailable"),
        unsupported: amount?.lt(0), input: { currency: balance.currency, amount: amount ? balance.amount : null } });
    } else if (value !== null) {
      holdings.push({
        id, asset: "cash", usdValue: value, unsupported: amount?.lt(0),
        input: { currency: balance.currency, amount: balance.amount },
        details: { label: "USD cash", kind: "cash", usdValue: value, method: "cash", reason: null },
      });
      cash = cash.plus(value);
    }
  }

  const reportedUsd = balances.net_value?.currency === "USD" ? usd(decimal(balances.net_value.amount)) : null;
  if (account.metadata.holdingsUnavailable || (positions.results.length === 0 && brokerCash.length === 0 && reportedUsd === null)) {
    holdings.push(missingPosition(account.id + ":availability", "Account holdings", "unknown", "SnapTrade has not supplied enough information to verify these holdings."));
  }
  if (reportedUsd === null && holdings.some((holding) => holding.cashEquivalentInBalance)) {
    holdings.push(missingPosition(account.id + ":cash-verification", "Cash equivalents", "cash", "A reported USD total is needed to verify cash equivalents are counted once."));
  }
  const loans = balances.margin?.loan_balances ?? [];
  if (loans.some((loan) => decimal(loan.amount)?.gt(0))) {
    holdings.push({ ...missingPosition(account.id + ":margin", "Margin debit", "other", "This account is using margin."), unsupported: true });
  }

  const comparison = compareAssets(holdings, null, reportedUsd);
  return {
    holdings,
    totals: {
      id: account.id, name: account.metadata.name, reportedUsd,
      holdingsUsd: new Money(comparison.totalUsd).minus(cash).toFixed(),
      cashUsd: cash.toFixed(), calculatedUsd: comparison.totalUsd, cashComplete,
      balancesAsOf: timestamp(balances.data_freshness?.as_of),
      positionsAsOf: timestamp(positions.data_freshness?.as_of),
      outOfBalance: comparison.warnings.includes("needs_reconciliation"),
      positions: holdings.map((holding) => holding.details),
    },
  };
}

async function withReadAccess<T>(config: Config, owner: Owner, operation: (client: ReadClient) => Promise<T>) {
  let access = await getAccess(config, owner);
  const signal = AbortSignal.timeout(23_000);
  try {
    try {
      return { data: await operation(readClient(access.accessToken, signal)), version: access.version };
    } catch (error) {
      if (upstreamStatus(error) !== 401) throw error;
      access = await getAccess(config, owner, access.version);
      return { data: await operation(readClient(access.accessToken, signal)), version: access.version };
    }
  } catch (error) {
    if (error instanceof Problem) throw error;
    if (upstreamStatus(error) === 401) {
      await database(config).query(
        "update ontrac.oauth_connections set status = 'reauthorize', updated_at = now() where user_id = $1 and token_version = $2 and status = 'active'",
        [owner.userId, access.version]);
      throw new Problem(401, "Reconnect SnapTrade to continue.");
    }
    throw new Problem(502, "SnapTrade could not load the data. Try refreshing in a moment.");
  }
}

export async function refreshAccounts(config: Config, owner: Owner): Promise<AccountView[]> {
  const snapshot = await withReadAccess(config, owner, async (client) => {
    const [accounts, connections] = await Promise.all([
      client.accountInformation.listAllUserAccounts(), client.connections.listBrokerageAuthorizations(),
    ]);
    return normalizeAccounts(accounts.data.results, connections.data);
  });

  return transaction(config, async (db) => {
    const connection = (await db.query<{ id: string }>(
      `select c.id from ontrac.oauth_connections c where c.user_id = $1 and c.token_version = $2 and status = 'active'
       and exists (select 1 from ontrac.sessions s where s.user_id = c.user_id and digest = $3 and expires_at > now())
       for update`, [owner.userId, snapshot.version, owner.digest])).rows[0];
    if (!connection) throw new Problem(409, "The connection changed. Refresh accounts again.");
    await db.query("update ontrac.accounts set listed = false where user_id = $1", [owner.userId]);
    const rows = await db.query<AccountRow>(
      `insert into ontrac.accounts(user_id, oauth_connection_id, provider_account_id, metadata)
       select $1, $2, item.provider_account_id, item.metadata
       from jsonb_to_recordset($3::jsonb) as item(provider_account_id text, metadata jsonb)
       on conflict(user_id, provider_account_id) do update set metadata = excluded.metadata,
       oauth_connection_id = excluded.oauth_connection_id, listed = true, fetched_at = now(), updated_at = now()
       returning id, provider_account_id, metadata`, [owner.userId, connection.id, JSON.stringify(snapshot.data)]);
    return rows.rows.map(({ id, metadata: { holdingsUnavailable: _availability, ...data } }) => ({ id, ...data }));
  });
}

export async function ownedAccounts(config: Config, owner: Owner, ids: string[]) {
  const rows = await database(config).query<AccountRow>(
    `select a.id, a.provider_account_id, a.metadata from ontrac.accounts a
     join ontrac.oauth_connections c on c.user_id = a.user_id and c.id = a.oauth_connection_id
     join ontrac.sessions s on s.user_id = a.user_id and s.digest = $3 and s.expires_at > now()
     where a.user_id = $1 and a.listed and a.id = any($2::uuid[]) and c.status in ('active', 'refreshing')`,
    [owner.userId, ids, owner.digest]);
  if (rows.rows.length !== ids.length) throw new Problem(404, "One or more accounts are unavailable. Refresh accounts and select again.");
  return rows.rows;
}

export async function selectedPortfolio(config: Config, owner: Owner, input: {
  draftId: string; revision: number; accountIds: string[]; analysisDate: string;
  change?: Change;
}): Promise<PortfolioView> {
  if (!isCalendarDate(input.analysisDate)) throw new Problem(400, "Use a valid analysis date.");
  const draft = await readDraft(config, owner, input.draftId, input.revision);
  const accounts = await ownedAccounts(config, owner, input.accountIds);
  const allocation = selectAllocation(draft.draft.answers, input.analysisDate);
  const weights = allocation.status === "selected" ? allocation.weights : null;
  const snapshot = await withReadAccess(config, owner, async (client) => {
    const snapshots: AccountSnapshot[] = [];
    for (let start = 0; start < accounts.length; start += 3) {
      snapshots.push(...await Promise.all(accounts.slice(start, start + 3).map(async (account) => {
        const [positions, balances] = await Promise.all([
          client.accountInformation.getAllAccountPositions({ accountId: account.provider_account_id }),
          client.accountInformation.getAccountBalancesV2({ accountId: account.provider_account_id }),
        ]);
        return normalizeSnapshot(account, positions.data, balances.data);
      })));
    }
    return snapshots;
  });
  const totals = snapshot.data.map((item) => item.totals);
  const reportedUsd = totals.every((account) => account.reportedUsd !== null)
    ? totals.reduce((total, account) => total.plus(account.reportedUsd!), new Money(0)).toFixed()
    : null;
  const holdings = snapshot.data.flatMap(item => item.holdings);
  const identities = holdings.flatMap(item => item.identity ? [item.identity] : []);
  const keys = identities.flatMap(id => id.key ? [id.key] : []);
  if (input.change && !keys.includes(input.change.key)) {
    throw new Problem(409, "This holding changed. Refresh the comparison before editing.");
  }
  const useBenchmark = !!weights?.stocks;
  const { installed, lookup } = await loadSources(config, useBenchmark ? [...benchmarks, ...identities] : identities);
  if (!installed && input.change) throw new Problem(503, "Apply the M4 database migration to save corrections.");
  return transaction(config, async db => {
    const saved = await saveSelection(db, owner, input.draftId, input.revision, input.accountIds, snapshot.version);
    const overrides = installed ? await classifications(db, owner, keys, input.change) : new Map<string, Correction>();
    const equity: ExposureInput[] = [];
    const classificationEvidence = new Map<string, Pick<HoldingEvidence,
      "effectiveClassification" | "importedClassification" | "correction" | "source">>();
    const sources = new Map<string, ReturnType<typeof lookup>["source"]>();
    const parts = holdings.flatMap((holding): ValuedHolding[] => {
      const id = holding.identity;
      if (holding.usdValue === null) return [holding];
      if (!id) {
        if (holding.asset === "stocks") equity.push({
          usdValue: holding.usdValue, classification: { assets: single("stocks"), whole: {} },
        });
        return [holding];
      }
      const imported = lookup(id);
      const correction = id.key ? overrides.get(id.key) ?? null : null;
      const classification = correction ? corrected(correction) : imported.split;
      classificationEvidence.set(holding.id, {
        effectiveClassification: classification, importedClassification: imported.split, correction, source: imported.source,
      });
      if (!correction && imported.reason !== "Instrument match unverified") {
        sources.set(imported.source.url, imported.source);
      }
      holding.details.classification = {
        key: installed ? id.key : null, assets: classification.assets, correction, source: imported.source, reason: imported.reason,
      };
      equity.push({ usdValue: holding.usdValue, classification });
      return splitHolding(holding, classification.assets);
    });
    const comparison = compareAssets(parts, weights, reportedUsd, totals.some(account => account.outOfBalance));
    const [vti, vxus] = useBenchmark ? benchmarks.map(lookup) : [];
    const benchmark = vti && vxus ? { vti: vti.split, vxus: vxus.split } : null;
    const sectors = sectorComparison(comparison.rows.length ? equity : [], benchmark);
    const exposure = comparison.rows.length ? {
      ...sectors,
      portfolio: [...sources.values()].sort((a, b) => a.ticker.localeCompare(b.ticker)),
      benchmark: benchmark ? [vti.source, vxus.source] : [],
    } : null;
    if (exposure && comparison.status === "ready" &&
      ((exposure.coverage !== null && exposure.coverage !== "100") || (useBenchmark && exposure.benchmarkCoverage !== "100"))) {
      comparison.warnings.push("partial");
      comparison.status = "partial";
    }
    const portfolio: PortfolioResults = {
      comparison, exposure, correctionsAvailable: installed, accounts: totals, fetchedAt: new Date().toISOString(),
    };
    const archive: AnalysisSnapshot = {
      schemaVersion: 1, reference: allocation, questionnaireVersion: saved.draft.version, answers: saved.draft.answers,
      calculationVersion: "comparison-v1", assumptions: allocationAssumptions, portfolio,
      selectedAccounts: accounts.map(({ id, metadata }) => ({
        id, name: metadata.name, institution: metadata.institution, type: metadata.type,
        currency: metadata.currency, connection: metadata.connection, updatedAt: metadata.updatedAt,
      })),
      holdings: snapshot.data.map(({ totals, holdings }) => ({
        accountId: totals.id,
        rows: holdings.map(holding => ({
          ticker: null, exchange: null, figi: null, brokerInstrumentId: null,
          currency: null, quantity: null, price: null, amount: null, ...holding.input,
          rowId: holding.id, kind: holding.details.kind, usdValue: holding.usdValue,
          providerMarketValue: null, priceAsOf: null,
          sourceAsOf: holding.details.method === "cash" || holding.input?.amount != null ? totals.balancesAsOf : totals.positionsAsOf,
          method: holding.details.method, missingReason: holding.details.reason,
          cashEquivalentInBalance: holding.cashEquivalentInBalance ?? false, unsupported: holding.unsupported ?? false,
          effectiveClassification: holding.usdValue === null ? null : { assets: single(holding.asset), whole: {} },
          importedClassification: null, correction: null, source: null, ...classificationEvidence.get(holding.id),
        })),
      })),
      benchmark: vti && vxus ? {
        version: "vti-vxus-70-30-v1", taxonomy, license: "CC BY 4.0",
        weights: sectors.benchmarkWeights, coverage: sectors.benchmarkCoverage, unknown: sectors.benchmarkUnknown,
        components: [
          { weight: "0.7", classification: vti.split, source: vti.source },
          { weight: "0.3", classification: vxus.split, source: vxus.source },
        ],
      } : null,
    };
    await db.query("update ontrac.goal_drafts set latest_comparison=$4 where id=$1 and user_id=$2 and revision=$3",
      [saved.id, owner.userId, saved.revision, archive]);
    return { ...portfolio, reference: allocation, draft: saved };
  });
}

async function classifications(db: import("pg").PoolClient, owner: Owner, keys: string[], change?: Change) {
  await db.query("select set_config('ontrac.owner', $1, true)", [owner.userId]);
  if (change?.correction) {
    await db.query(
      `insert into ontrac.classification_overrides
         (user_id,instrument_key,taxonomy_id,asset_fractions,equity_sector_fractions) values ($1,$2,$3,$4,$5)
       on conflict (user_id,instrument_key) do update set asset_fractions=excluded.asset_fractions,
         equity_sector_fractions=excluded.equity_sector_fractions,taxonomy_id=excluded.taxonomy_id,
         revision=ontrac.classification_overrides.revision+1,updated_at=now()`,
      [owner.userId, change.key, taxonomy, change.correction.assets, change.correction.sectors]);
  } else if (change) {
    await db.query("delete from ontrac.classification_overrides where user_id=$1 and instrument_key=$2",
      [owner.userId, change.key]);
  }
  const result = await db.query<Correction & { instrument_key: string }>(
    `select instrument_key,asset_fractions as assets,equity_sector_fractions as sectors
     from ontrac.classification_overrides where user_id=$1 and instrument_key=any($2::text[]) and taxonomy_id=$3`,
    [owner.userId, keys, taxonomy]);
  return new Map(result.rows.map(row => [row.instrument_key, { assets: row.assets, sectors: row.sectors }]));
}
