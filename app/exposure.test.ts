import { describe, expect, it, vi } from "vitest";
import { changeSchema, corrected, sectorComparison, single, splitHolding, type Classification } from "./exposure";
import { identify, match, parsePublicRecord, type Identity } from "./server/tickerinside";

vi.mock("server-only", () => ({}));
const id: Identity = { ticker: "VOO", exchange: "ARCX", kind: "etf", figi: "EXAMPLE", key: null };
const fund = {
  ticker: "VOO", license: "CC BY 4.0", identifiers: { exchange: "NYSE Arca", asset_type: "etf", share_class_figi: "EXAMPLE" },
  category: { asset_class: "equity" }, stock_pct: 99.9, holdings_as_of: "2026-09-30",
  breakdown: { sectors_pct: { technology: 39.6984 } },
};
function lookup(raw: unknown, identity = id) {
  const record = parsePublicRecord(raw, identity, "2026-12-24T00:00:00Z");
  return match(identity, { record, cached: false, issue: null });
}
const stock = (tech: string): Classification => ({ assets: single("stocks"), whole: { technology: tech } });
const item = (classification: Classification) => ({ usdValue: "1000", classification });

describe("equity and sector math", () => {
  it("adds a technology stock and a diversified fund", () => {
    const result = sectorComparison([item(stock("1")), item(stock("0.2"))], null);
    expect(result.rows.find(row => row.key === "technology")).toMatchObject({ usd: "1200", current: "60", target: null, gap: null });
    expect(result.equity).toBe("2000");
  });
  it("applies the whole-fund share only once", () => {
    const result = sectorComparison([item(lookup(fund).split)], null);
    expect(result.equity).toBe("999");
    expect(result.rows.find(row => row.key === "technology")?.usd).toBe("396.984");
  });
  it("conserves a mixed holding and applies its equity split once", () => {
    const mix = corrected({ assets: { ...single("stocks"), stocks: "0.6", bonds: "0.4" }, sectors: { technology: "0.2" } });
    const result = sectorComparison([item(mix)], null);
    expect(result.equity).toBe("600");
    expect(result.rows.find(row => row.key === "technology")?.usd).toBe("120");
    expect(splitHolding({ id: "a", usdValue: "1000", asset: "unknown" }, mix.assets).map(r => r.usdValue)).toEqual(["600", "400"]);
  });
  it("keeps unmapped equity in the denominator and flags overlaps on either side", () => {
    const result = sectorComparison([item(stock("1")), item(stock("0"))], { vti: stock("0.75"), vxus: stock("0.75") });
    expect(result).toMatchObject({ equity: "2000", unknown: "50", coverage: "50", targetUnknown: "25" });
    expect(result.rows[0]).toMatchObject({ key: "technology", gap: "-25", uncertain: true });
    const higher = sectorComparison([item(stock("1"))], { vti: stock("0.9"), vxus: stock("0.9") });
    expect(higher.rows[0].uncertain).toBe(true);
  });
  it("normalizes each benchmark independently, with no gap for unavailable denominators", () => {
    const vxus = lookup({ ...fund, stock_pct: 98.94, breakdown: { sectors_pct: { technology: 73.8741 } } }).split;
    const result = sectorComparison([item(stock("1"))], { vti: stock("1"), vxus });
    expect(Number(result.targetUnknown)).toBeCloseTo(7.6, 1);
    const unknown = { assets: single("unknown"), whole: {} };
    expect(sectorComparison([item(unknown)], null)).toMatchObject({ equity: null, coverage: null, rows: [] });
    expect(sectorComparison([item(stock("1"))], { vti: stock("1"), vxus: unknown }).rows[0].target).toBeNull();
  });
  it("rejects invalid edits and fields outside classification", () => {
    const key = "a".repeat(64);
    const assets = single("stocks");
    for (const correction of [
      { assets: { ...assets, bonds: "0.1" }, sectors: {} }, { assets, sectors: { technology: "-1" } },
      { assets, sectors: { utilities: "1", energy: "0.1" } }, { assets, sectors: {}, usdValue: "1" },
      { assets, sectors: { bogus: "0.2" } }, { assets, sectors: { technology: "invalid" } },
    ]) expect(changeSchema.safeParse({ key, correction }).success).toBe(false);
  });
});

describe("TickerInside verification", () => {
  it("matches a share class or exchange, rejects conflicts and keeps unknown residuals", () => {
    expect(lookup(fund, { ...id, exchange: null }).split.assets.unknown).toBe("0.001");
    for (const other of [{ exchange: null, figi: null }, { exchange: "XNAS" }, { figi: "DIFFERENT" }, { ticker: "VTI" }]) {
      expect(lookup(fund, { ...id, ...other }).split.assets.unknown).toBe("1");
    }
    expect(identify({ kind: "etf", id: "1", raw_symbol: "BAD", symbol: "../BAD" })).toBeNull();
  });
  it("maps stock synonyms, generic sectors and stale or missing dates", () => {
    const stockId: Identity = { ...id, kind: "stock", ticker: "AAPL", exchange: "XNAS" };
    const apple = { ticker: "AAPL", identifiers: { asset_type: "stock", exchange: "Nasdaq" }, license: "CC BY 4.0" };
    expect(lookup({ ...apple, sector: "Information Technology" }, stockId).split.whole).toEqual({ technology: "1" });
    expect(lookup({ ...apple, sector: "Other" }, stockId).split.whole).toEqual({});
    expect(lookup(apple, stockId).source.stale).toBe(true);
    expect(lookup({ ...apple, as_of: "2020-01-01" }, stockId).source.stale).toBe(true);
  });
  it("does not guess mixed fund or nested fund splits, and keeps bond funds in bonds", () => {
    expect(lookup({ ...fund, category: { asset_class: "multi_asset" } }).split.assets.unknown).toBe("1");
    expect(lookup({ ...fund, breakdown: { other_funds_pct: 5 } }).split.assets.unknown).toBe("1");
    expect(lookup({ ...fund, category: { asset_class: "bond" }, holdings_kind: "bond", stock_pct: 0 }).split.assets.bonds).toBe("1");
    expect(lookup({ ...fund, stock_pct: -1 }).split.assets.unknown).toBe("1");
    expect(lookup({ ...fund, stock_pct: 30 }).split.whole).toEqual({});
  });
});
