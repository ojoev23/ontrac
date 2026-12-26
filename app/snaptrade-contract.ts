import type { AssetComparison } from "./asset-comparison";
import type { ClassificationView, ExposureView } from "./exposure";
import type { Draft } from "./questionnaire-model";
import type { AllocationResult } from "./allocation";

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

export type PortfolioResults = {
  exposure: ExposureView | null;
  correctionsAvailable: boolean;
  comparison: AssetComparison;
  accounts: AccountTotals[];
  fetchedAt: string;
};

export type PortfolioView = PortfolioResults & { draft: StoredDraft; reference?: AllocationResult };

export type SavedSummary = { id: string; title: string; savedAt: string };
export type SavedView = {
  answers: Draft["answers"];
  reference: AllocationResult;
  portfolio: PortfolioResults | null;
};
