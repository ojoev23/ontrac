import { describe, expect, it, vi } from "vitest";
import type { AccountBalancesV2Response, AccountPosition, ConnectionAccount } from "snaptrade-typescript-sdk";
import { compareAssets } from "../asset-comparison";
import { normalizeAccounts, normalizeSnapshot } from "./portfolio";

vi.mock("server-only", () => ({}));

const brokerAccount = {
  kind: "investment", id: "broker-account", connection_id: "connection", display_name: "Brokerage",
  masked_account_number: "****1234", is_paper: true, institution_id: "broker",
  institution_account_id: "stable", sync_status: { positions: "2026-12-22T15:00:00Z" },
} satisfies ConnectionAccount;

const account = {
  id: "internal-account", provider_account_id: brokerAccount.id,
  metadata: { name: "Brokerage", institution: "Broker", currency: "USD", type: "Individual",
    connection: "active" as const, updatedAt: null, holdingsUnavailable: false },
};

function balances(overrides: Partial<AccountBalancesV2Response> = {}): AccountBalancesV2Response {
  return {
    account_id: brokerAccount.id, cash_or_margin: "cash",
    net_value: { currency: "USD", amount: "1020.25" },
    cash: [{ currency: "USD", amount: "20.25" }],
    buying_power: [{ currency: "USD", amount: "50", basis: "cash" }],
    margin: null, data_freshness: { as_of: "2026-12-22T15:00:00Z" },
    ...overrides,
  };
}

function position(kind: string, overrides: Partial<AccountPosition> = {}): AccountPosition {
  return {
    instrument: { kind, symbol: "TEST", currency: "USD", id: "instrument" } as AccountPosition["instrument"],
    units: "10", price: "100", currency: "USD", ...overrides,
  };
}

function snapshot(items: AccountPosition[], money = balances(), selected = account) {
  return normalizeSnapshot(selected, { results: items, data_freshness: { as_of: "2026-12-22T15:00:00Z" } }, money);
}

describe("SnapTrade account and position mapping", () => {
  it("deduplicates stable institution accounts and prefers the active connection", () => {
    const accounts = normalizeAccounts([brokerAccount, {
      ...brokerAccount, id: "active-version", connection_id: "active-connection",
    }], [
      { id: "connection", disabled: true },
      { id: "active-connection", disabled: false, brokerage: { name: "Broker" } },
    ]);
    expect(accounts).toEqual([expect.objectContaining({
      provider_account_id: "active-version",
      metadata: expect.objectContaining({ institution: "Broker", connection: "active" }),
    })]);
  });

  it("uses fractional shares times USD price, preserves cents, and deduplicates cash equivalents", () => {
    const result = snapshot([position("stock", { units: "1.25", price: "800" }), position("mutualfund", { cash_equivalent: true })]);
    expect(result.totals).toMatchObject({
      holdingsUsd: "1000", cashUsd: "20.25", calculatedUsd: "1020.25", reportedUsd: "1020.25", outOfBalance: false,
    });
    expect(result.totals.positions[1]).toMatchObject({ method: "counted_in_cash" });
    expect(compareAssets(result.holdings, null).status).toBe("ready");
  });

  it("reconciles fractional ETF shares and cash without assuming the funds are stocks", () => {
    const result = snapshot([
      position("etf", { units: "1.25", price: "80.04" }),
      position("etf", { units: "0.5", price: "199.90" }),
      position("mutualfund", { cash_equivalent: true, units: "20.25", price: "1" }),
    ], balances({ net_value: { currency: "USD", amount: "220.25" } }));
    expect(result.totals).toMatchObject({
      holdingsUsd: "200", cashUsd: "20.25", calculatedUsd: "220.25", outOfBalance: false,
      positions: [
        { method: "shares_times_price", usdValue: "100.05" },
        { method: "shares_times_price", usdValue: "99.95" },
        { method: "counted_in_cash", usdValue: null },
        { method: "cash", usdValue: "20.25" },
      ],
    });
    const comparison = compareAssets(result.holdings, null, result.totals.reportedUsd);
    expect(comparison.status).toBe("partial");
    expect(comparison.rows).toContainEqual(expect.objectContaining({ asset: "unknown", usdValue: "200" }));
    expect(comparison.rows).toContainEqual(expect.objectContaining({ asset: "stocks", usdValue: "0" }));
  });

  it("pauses when priced ETFs and cash still differ from the reported total", () => {
    const result = snapshot([position("etf", { price: "99" })]);
    expect(result.totals).toMatchObject({ calculatedUsd: "1010.25", outOfBalance: true });
    expect(compareAssets(result.holdings, null, result.totals.reportedUsd))
      .toMatchObject({ status: "needs_reconciliation", rows: [] });
  });

  it("withholds percentages for funds without a verified USD value", () => {
    for (const fund of [
      position("etf", { price: null, cost_basis: "100" }),
      position("etf", { units: null }),
      position("etf", { currency: "CAD" }),
      position("etf", { currency: null }),
      position("mutualfund"),
    ]) {
      const result = snapshot([fund]);
      expect(result.totals.positions[0]).toMatchObject({ usdValue: null, method: "unavailable" });
      expect(compareAssets(result.holdings, null)).toMatchObject({ status: "unvalued", totalUsd: "20.25", rows: [] });
    }
  });

  it("withholds percentages for foreign cash or missing USD stock prices", () => {
    const result = snapshot([position("stock", { price: null })], balances({ cash: [{ currency: "CAD", amount: "25" }] }));
    expect(compareAssets(result.holdings, null)).toMatchObject({ status: "unvalued", totalUsd: "0" });
  });

  it("only treats a confirmed zero as empty", () => {
    const empty = balances({ cash: [], net_value: { currency: "USD", amount: "0" } });
    expect(compareAssets(snapshot([], empty).holdings, null).status).toBe("empty");
    const missing = snapshot([], empty, { ...account, metadata: { ...account.metadata, holdingsUnavailable: true } });
    expect(compareAssets(missing.holdings, null).status).toBe("unvalued");
  });

  it("flags shorts and derivatives even without a usable market value", () => {
    const leveraged = position("etf");
    leveraged.instrument.is_leveraged = true;
    for (const item of [position("stock", { units: "-1" }), position("etf", { units: "-1" }), leveraged, position("option")]) {
      const result = snapshot([item]);
      expect(result.totals.positions[0].usdValue).toBeNull();
      expect(compareAssets(result.holdings, null).status).toBe("unsupported");
    }
  });

  it("reconciles to the greater of $1 or 0.1% of the reported total", () => {
    expect(snapshot([position("stock")], balances({ net_value: { currency: "USD", amount: "1021" } })).totals.outOfBalance).toBe(false);
    expect(snapshot([position("stock")], balances({ net_value: { currency: "USD", amount: "1022" } })).totals.outOfBalance).toBe(true);
  });

  it("rejects holdings paired with a different account's balances", () => {
    expect(() => snapshot([], balances({ account_id: "another-account" }))).toThrow("could not verify");
  });
});
