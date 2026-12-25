import Decimal from "decimal.js";
import { z } from "zod";
import type { Asset, ValuedHolding } from "./asset-comparison";

const D = Decimal.clone({ precision: 60 });
export const taxonomy = "ontrac-11-v1";
export const sectorNames = {
  communication_services: "Communication services", consumer_discretionary: "Consumer discretionary",
  consumer_staples: "Consumer staples", energy: "Energy", financials: "Financials",
  health_care: "Health care", industrials: "Industrials", materials: "Materials",
  real_estate: "Real estate", technology: "Technology", utilities: "Utilities",
};
export type Sector = keyof typeof sectorNames;
export const sectors = Object.keys(sectorNames) as Sector[];
export const assetNames = {
  stocks: "Stocks", bonds: "Bonds", cash: "Cash / short-term", other: "Other", unknown: "Unknown",
};
export const assets = Object.keys(assetNames) as Asset[];
export type Split = Record<Asset, string>;
export type Fractions = Partial<Record<Sector, string>>;
export type Classification = {
  assets: Split;
  // Sector fractions of the entire position, including for mixed funds.
  whole: Fractions;
};
export function single(asset: Asset): Split {
  return { stocks: "0", bonds: "0", cash: "0", other: "0", unknown: "0", [asset]: "1" };
}
const fractionPattern = /^(?:0(?:\.\d{1,10})?|1(?:\.0{1,10})?)$/;
const fraction = z.string().regex(fractionPattern);
export const changeSchema = z.strictObject({
  key: z.string().regex(/^[a-f0-9]{64}$/),
  correction: z.strictObject({
    assets: z.record(z.enum(assets), fraction),
    sectors: z.partialRecord(z.enum(sectors), fraction),
  }).refine(({ assets, sectors }) => {
    if (![...Object.values(assets), ...Object.values(sectors)].every(value => fractionPattern.test(value))) return false;
    const total = (values: string[]) => values.reduce((n, v) => n.plus(v), new D(0));
    return total(Object.values(assets)).eq(1) && total(Object.values(sectors)).lte(1)
      && (new D(assets.stocks).gt(0) || Object.keys(sectors).length === 0);
  }).nullable(),
});
export type Change = z.infer<typeof changeSchema>;
export type Correction = NonNullable<Change["correction"]>;
export function corrected({ assets, sectors }: Correction): Classification {
  const whole: Fractions = {};
  for (const [key, share] of Object.entries(sectors)) {
    whole[key as Sector] = new D(share).times(assets.stocks).toFixed();
  }
  return { assets, whole };
}

export type Source = {
  ticker: string; url: string; asOf: string | null; fetched: string | null;
  cached: boolean; stale: boolean; issue: string | null;
};
export type ClassificationView = {
  key: string | null; assets: Split; correction: Correction | null;
  source: Source; reason: string | null;
};
export type ExposureInput = { usdValue: string; classification: Classification };

// Assign sub-cent rounding residue to the largest component to conserve each position's value.
export function splitHolding(holding: ValuedHolding, split: Split): ValuedHolding[] {
  if (holding.usdValue === null || holding.unsupported || holding.cashEquivalentInBalance) return [holding];
  const value = new D(holding.usdValue);
  const parts = assets.filter(asset => new D(split[asset]).gt(0))
    .sort((a, b) => new D(split[b]).cmp(split[a]));
  let remainder = value;
  const rows = parts.map(asset => {
    const amount = value.times(split[asset]).toDecimalPlaces(8, D.ROUND_DOWN);
    remainder = remainder.minus(amount);
    return { id: holding.id + ":" + asset, asset, usdValue: amount.toFixed() };
  });
  rows[0].usdValue = remainder.plus(rows[0].usdValue).toFixed();
  return rows;
}

function equityTotals(items: ExposureInput[]) {
  let equity = new D(0);
  const amounts = new Map(sectors.map(key => [key, new D(0)]));
  for (const { usdValue, classification } of items) {
    const value = new D(usdValue);
    equity = equity.plus(value.times(classification.assets.stocks));
    for (const sector of sectors) {
      amounts.set(sector, amounts.get(sector)!.plus(value.times(classification.whole[sector] ?? 0)));
    }
  }
  if (equity.lte(0)) return null;
  const classified = D.sum(...amounts.values());
  return { equity, amounts, coverage: classified.div(equity).times(100) };
}

export function sectorComparison(items: ExposureInput[], benchmark: { vti: Classification; vxus: Classification } | null) {
  const current = equityTotals(items);
  const us = benchmark && new D(benchmark.vti.assets.stocks);
  const intl = benchmark && new D(benchmark.vxus.assets.stocks);
  const valid = !!(us?.gt(0) && intl?.gt(0));
  const target = (key: Sector) => valid && benchmark
    ? new D(benchmark.vti.whole[key] ?? 0).div(us!).times(70)
      .plus(new D(benchmark.vxus.whole[key] ?? 0).div(intl!).times(30)) : null;
  const targets = sectors.map(target);
  const benchmarkCoverage = valid ? D.min(100, D.sum(...targets.map(v => v!))) : null;
  const unknown = current && D.max(0, new D(100).minus(current.coverage));
  const targetUnknown = benchmarkCoverage && new D(100).minus(benchmarkCoverage);
  const rows = sectors.map((key, index) => {
    const amount = current?.amounts.get(key);
    const share = current && amount!.div(current.equity).times(100);
    const reference = current && targets[index];
    const gap = share && reference && share.minus(reference);
    const uncertain = !!(gap && unknown && targetUnknown && (unknown.gt(0) || targetUnknown.gt(0))
      && gap.plus(unknown).gte(0) && gap.lte(targetUnknown));
    return {
      key, usd: amount?.toFixed() ?? null, current: share?.toFixed() ?? null,
      target: reference?.toFixed() ?? null, gap: gap?.toFixed() ?? null, uncertain,
    };
  });
  rows.sort((a, b) => (a.gap && b.gap ? new D(b.gap).abs().cmp(new D(a.gap).abs()) : 0)
    || sectorNames[a.key].localeCompare(sectorNames[b.key]));
  return {
    equity: current?.equity.toFixed() ?? null, coverage: current?.coverage.toFixed() ?? null,
    benchmarkCoverage: benchmarkCoverage?.toFixed() ?? null, unknown: unknown?.toFixed() ?? null,
    targetUnknown: current ? targetUnknown?.toFixed() ?? null : null, rows: current ? rows : [],
    benchmarkWeights: valid ? Object.fromEntries(sectors.map((key, index) => [key, targets[index]!.toFixed()])) : null,
    benchmarkUnknown: targetUnknown?.toFixed() ?? null,
  };
}
export type ExposureView = ReturnType<typeof sectorComparison> & { portfolio: Source[]; benchmark: Source[] };
