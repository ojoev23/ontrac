import { describe, expect, it } from "vitest";
import { compareAssets, type ValuedHolding } from "./asset-comparison";
import { testHoldings } from "./test-holdings";

const s50 = { stocks: 50, bonds: 40, cash: 10, usStocks: 35, nonUsStocks: 15 } as const;
const s0 = { stocks: 0, bonds: 0, cash: 100, usStocks: 0, nonUsStocks: 0 } as const;

describe("asset comparison", () => {
  it("reproduces the hand check and breaks equal absolute gaps by asset order", () => {
    const result = compareAssets([...testHoldings].reverse(), s50);
    expect(result).toMatchObject({ status: "ready", totalUsd: "10000", coveragePercent: "100" });
    expect(result.rows.map(({ asset, currentPercent, referencePercent, differencePp }) =>
      [asset, currentPercent, referencePercent, differencePp])).toEqual([
      ["stocks", "60", 50, "10"], ["bonds", "30", 40, "-10"], ["cash", "10", 10, "0"],
    ]);
  });

  it("reranks the same portfolio against the two-year house reference", () => {
    expect(compareAssets(testHoldings, s0).rows.map(({ asset, differencePp }) => [asset, differencePp]))
      .toEqual([["cash", "-90"], ["stocks", "60"], ["bonds", "30"]]);
  });

  it("sorts exact differences even when their display values would tie", () => {
    const fractional: ValuedHolding[] = [
      { id: "a", asset: "stocks", usdValue: "6000.10" },
      { id: "b", asset: "bonds", usdValue: "2999.60" },
      { id: "c", asset: "cash", usdValue: "1000.30" },
    ];
    expect(compareAssets(fractional, s50).rows.map(({ asset, differencePp }) => [asset, differencePp]))
      .toEqual([["bonds", "-10.004"], ["stocks", "10.001"], ["cash", "0.003"]]);
  });

  it("keeps current weights with no targets or gaps for a paused reference", () => {
    const result = compareAssets(testHoldings, null);
    expect(result.rows.map(({ currentPercent }) => currentPercent)).toEqual(["60", "30", "10"]);
    expect(result.rows.every(({ referencePercent, differencePp }) => referencePercent === null && differencePp === null)).toBe(true);
  });

  it.each([
    { name: "empty portfolio", holdings: [] },
    { name: "zero-value portfolio", holdings: [{ id: "zero", asset: "cash", usdValue: "0.00000000" }] },
  ] satisfies { name: string; holdings: ValuedHolding[] }[])(
    "withholds percentages for a $name",
    ({ holdings }) => {
      expect(compareAssets(holdings, s50)).toMatchObject({ status: "empty", totalUsd: "0", rows: [], coveragePercent: null });
    },
  );

  it("keeps unknown holdings in the denominator and reports uncertainty", () => {
    const result = compareAssets([
      { id: "a", asset: "stocks", usdValue: "40" },
      { id: "b", asset: "bonds", usdValue: "30" },
      { id: "c", asset: "other", usdValue: "10" },
      { id: "d", asset: "unknown", usdValue: "20" },
    ], s50);
    expect(result).toMatchObject({ status: "partial", totalUsd: "100", coveragePercent: "80" });
    expect(result.rows[0]).toMatchObject({ asset: "stocks", currentPercent: "40", differencePp: "-10", directionUncertain: true });
    expect(result.rows.at(-1)).toMatchObject({ asset: "unknown", currentPercent: "20", referencePercent: null, differencePp: null });
  });

  it("reports known USD without percentages when any value is missing", () => {
    expect(compareAssets([...testHoldings, { id: "missing", asset: "stocks", usdValue: null }], s50))
      .toMatchObject({ status: "unvalued", totalUsd: "10000", rows: [], coveragePercent: null });
  });

  it("keeps overlapping warnings and gives unsupported holdings priority", () => {
    expect(compareAssets([
      ...testHoldings,
      { id: "negative", asset: "cash", usdValue: "-25" },
      { id: "missing", asset: "stocks", usdValue: null },
      { id: "unknown", asset: "unknown", usdValue: "5" },
    ], s50, "9000")).toMatchObject({
      status: "unsupported", warnings: ["unsupported", "unvalued", "needs_reconciliation", "partial"], rows: [],
    });
  });

  it("only pauses reconciliation above the exact tolerance", () => {
    expect(compareAssets(testHoldings, s50, "9990")).toMatchObject({ status: "needs_reconciliation", rows: [] });
    expect(compareAssets(testHoldings, s50, "10010")).toMatchObject({ status: "ready" });
    expect(compareAssets([{ id: "a", asset: "cash", usdValue: "101" }], s50, "100"))
      .toMatchObject({ status: "ready" });
  });

  it("skips duplicate IDs and holdings already included in cash", () => {
    expect(compareAssets([
      ...testHoldings, ...testHoldings,
      { id: "already-in-cash", asset: "cash", usdValue: "300", cashEquivalentInBalance: true },
    ], s50).totalUsd).toBe("10000");
  });
});
