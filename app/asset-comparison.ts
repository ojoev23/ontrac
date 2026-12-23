import Decimal from "decimal.js";
import type { SelectedAllocation } from "./allocation";

const Money = Decimal.clone({ precision: 60 });
const assets = ["stocks", "bonds", "cash", "other", "unknown"] as const;

export type Asset = (typeof assets)[number];

export type ValuedHolding = {
  id: string;
  asset: Asset;
  usdValue: string | null;
  cashEquivalentInBalance?: boolean;
  unsupported?: boolean;
};

export type ComparisonRow = {
  asset: Asset;
  usdValue: string;
  currentPercent: string;
  referencePercent: number | null;
  differencePp: string | null;
  directionUncertain: boolean;
};

type Warning = "unsupported" | "unvalued" | "needs_reconciliation" | "empty" | "partial";

export type AssetComparison = {
  status: Warning | "ready";
  warnings: Warning[];
  totalUsd: string;
  reportedTotalUsd: string | null;
  coveragePercent: string | null;
  rows: ComparisonRow[];
};

function parseUsd(value: string | null) {
  return value !== null && /^-?\d{1,16}(\.\d{1,8})?$/.test(value) ? new Money(value) : null;
}

/** Compare already classified USD holdings. A split holding uses one unique row per asset class. */
export function compareAssets(
  holdings: readonly ValuedHolding[],
  weights: SelectedAllocation["weights"] | null,
  reportedTotalUsd: string | null = null,
  perAccountMismatch?: boolean,
): AssetComparison {
  const values = { stocks: new Money(0), bonds: new Money(0), cash: new Money(0), other: new Money(0), unknown: new Money(0) };
  const seen = new Set<string>();
  let unsupported = false;
  let unvalued = false;

  for (const holding of holdings) {
    if (seen.has(holding.id)) continue;
    seen.add(holding.id);
    const value = parseUsd(holding.usdValue);
    if (holding.unsupported || value?.lt(0)) unsupported = true;
    if (holding.cashEquivalentInBalance) continue;
    if (value === null) {
      unvalued = true;
      continue;
    }
    values[holding.asset] = values[holding.asset].plus(value);
  }

  const total = Money.sum(...Object.values(values));
  const reported = parseUsd(reportedTotalUsd);
  const needsReconciliation = perAccountMismatch ?? (reported !== null
    && total.minus(reported).abs().gt(Money.max(1, reported.times("0.001"))));
  const warnings: Warning[] = [];
  if (unsupported) warnings.push("unsupported");
  if (unvalued) warnings.push("unvalued");
  if (needsReconciliation) warnings.push("needs_reconciliation");
  if (!unvalued && total.isZero()) warnings.push("empty");
  if (!values.unknown.isZero()) warnings.push("partial");

  const status = warnings.at(0) ?? "ready";
  const comparable = status === "ready" || status === "partial";
  const result: Omit<AssetComparison, "rows" | "coveragePercent"> = {
    status,
    warnings,
    totalUsd: total.toFixed(),
    reportedTotalUsd: reported?.toFixed() ?? null,
  };
  if (!comparable) return { ...result, coveragePercent: null, rows: [] };

  const ranked = assets.filter((asset) =>
    (asset !== "other" && asset !== "unknown") || !values[asset].isZero()
  ).map((asset) => {
    const value = values[asset];
    const referencePercent = weights === null || asset === "unknown" ? null : asset === "other" ? 0 : weights[asset];
    // Use a common denominator to rank the differences without dividing or rounding.
    const gap = referencePercent === null ? null : value.times(100).minus(total.times(referencePercent));
    const row: ComparisonRow = {
      asset,
      usdValue: value.toFixed(),
      currentPercent: value.times(100).div(total).toFixed(),
      referencePercent,
      differencePp: gap?.div(total).toFixed() ?? null,
      directionUncertain: gap !== null && gap.lte(0) && values.unknown.gt(0)
        && gap.plus(values.unknown.times(100)).gte(0),
    };
    return { row, gap };
  });

  ranked.sort((a, b) => {
    if (a.gap && b.gap) return b.gap.abs().cmp(a.gap.abs());
    if (a.gap) return -1;
    if (b.gap) return 1;
    return 0;
  });

  return {
    ...result,
    rows: ranked.map(({ row }) => row),
    coveragePercent: total.minus(values.unknown).times(100).div(total).toFixed(),
  };
}
