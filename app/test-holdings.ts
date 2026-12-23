import type { ValuedHolding } from "./asset-comparison";

export const testHoldings: readonly ValuedHolding[] = [
  { id: "sample-stocks", asset: "stocks", usdValue: "6000" },
  { id: "sample-bonds", asset: "bonds", usdValue: "3000" },
  { id: "sample-cash", asset: "cash", usdValue: "1000" },
];
