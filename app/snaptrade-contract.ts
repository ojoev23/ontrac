import type { AssetComparison } from "./asset-comparison";
import type { ClassificationView, ExposureView } from "./exposure";
import type { Draft } from "./questionnaire-model";

export type StoredDraft = { id: string; revision: number; draft: Draft; selectedAccountIds: string[] };
export type SessionView =
  | { status: "sample" | "disconnected"; draft: null }
  | { status: "connected" | "reauthorize"; draft: StoredDraft };

export type AccountView = {
  id: string;
  name: string;
  institution: string | null;
  currency: string | null;
  type: string | null;
  connection: "active" | "disabled" | "unknown";
  updatedAt: string | null;
};

export type PositionView = {
  classification?: ClassificationView;
  label: string;
  kind: string;
  usdValue: string | null;
  method: "cash" | "broker_value" | "shares_times_price" | "counted_in_cash" | "unavailable";
  reason: string | null;
};

export type AccountTotals = {
  id: string;
  name: string;
  reportedUsd: string | null;
  holdingsUsd: string;
  cashUsd: string;
  calculatedUsd: string;
  cashComplete: boolean;
  positionsAsOf: string | null;
  balancesAsOf: string | null;
  outOfBalance: boolean;
  positions: PositionView[];
};

export type PortfolioView = {
  exposure: ExposureView | null;
  correctionsAvailable: boolean;
  comparison: AssetComparison;
  accounts: AccountTotals[];
  fetchedAt: string;
  draft: StoredDraft;
};
