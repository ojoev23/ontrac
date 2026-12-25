import {
  dateLabel, getStepIssues, isCalendarDate, questionSteps, willingness,
  type Answers, type QuestionStep,
} from "./questionnaire-model";

export const allocationVersion = "allocation-v1.0";
export const allocationAssumptions = [
  "The lowest stock limit sets the reference.",
  "Monthly contributions and target amounts are goal details.",
  "Even low-stock and short-term holdings can lose value.",
] as const;

const references = {
  0: { model_id: "S0", stocks: 0, bonds: 0, cash: 100, usStocks: 0, nonUsStocks: 0 },
  20: { model_id: "S20", stocks: 20, bonds: 50, cash: 30, usStocks: 14, nonUsStocks: 6 },
  50: { model_id: "S50", stocks: 50, bonds: 40, cash: 10, usStocks: 35, nonUsStocks: 15 },
  70: { model_id: "S70", stocks: 70, bonds: 25, cash: 5, usStocks: 49, nonUsStocks: 21 },
} as const;

type StockLimit = keyof typeof references;
type Reference = (typeof references)[StockLimit];
type Limit = { stocks: StockLimit; reasons: string[] };
type Factor = "timeline" | "willingness" | "capacity";
type Timing = { kind: "withdrawals_started" } | { kind: "withdrawal_date" | "early_use" | "goal_date"; date: string };
type PausedStatus = "needs_answers" | "needs_clarification" | "needs_review" | "needs_separate_goal";

type CalculationContext = {
  version: typeof allocationVersion;
  analysisDate: string;
};

export type SelectedAllocation = CalculationContext & {
  status: "selected";
  model_id: Reference["model_id"];
  effectiveTiming: Timing;
  limits: Record<Factor, Limit>;
  binding: Factor[];
  weights: Omit<Reference, "model_id">;
};

export type PausedAllocation = CalculationContext & {
  status: PausedStatus;
  model_id: null;
  reason: string;
  editStep: QuestionStep;
  allowHoldingsPreview: boolean;
};

export type AllocationResult = SelectedAllocation | PausedAllocation;

const spendingBands = [
  { months: 36, stocks: 0, text: "within 3 years" },
  { months: 60, stocks: 20, text: "more than 3 and up to 5 years away" },
  { months: 120, stocks: 50, text: "more than 5 and up to 10 years away" },
] as const;

const willingnessLimits = { preserve: 0, small: 20, moderate: 50, large: 70 } as const;

function isWithinMonths(date: string, analysisDate: string, months: number) {
  const limit = new Date(analysisDate + "T00:00:00Z");
  const day = limit.getUTCDate();
  limit.setUTCMonth(limit.getUTCMonth() + months + 1, 0);
  limit.setUTCDate(Math.min(day, limit.getUTCDate()));
  return new Date(date + "T00:00:00Z").getTime() <= limit.getTime();
}

function timingLimit(timing: Timing, analysisDate: string): Limit {
  if (timing.kind === "withdrawals_started") {
    return { stocks: 50, reasons: ["Regular retirement withdrawals have already started."] };
  }
  const date = dateLabel(timing.date);
  if (timing.kind === "withdrawal_date") {
    const near = isWithinMonths(timing.date, analysisDate, 60);
    return {
      stocks: near ? 50 : 70,
      reasons: [`Regular withdrawals start on ${date}, ${near ? "within 5 years" : "more than 5 years away"}.`],
    };
  }
  const band = spendingBands.find(({ months }) => isWithinMonths(timing.date, analysisDate, months));
  const event = timing.kind === "early_use" ? "Your earlier spending date" : "Your goal date";
  return {
    stocks: band?.stocks ?? 70,
    reasons: [`${event} is ${date}, ${band?.text ?? "more than 10 years away"}.`],
  };
}

function capacityLimit(answers: Answers): Limit {
  if (answers.reserve === "none") {
    return { stocks: 20, reasons: ["You have no emergency reserve outside this goal."] };
  }

  const reasons = [];
  if (answers.reserve === "partial") reasons.push("Your emergency reserve is smaller than you need.");
  if (answers.forced_sale_risk === "uncertain") reasons.push("Your income is uncertain, with essentials covered.");
  if (answers.loss_capacity === "adjust") reasons.push("A large loss would require you to adjust your goal.");
  if (reasons.length) return { stocks: 50, reasons };

  return { stocks: 70, reasons: ["You reported enough emergency savings, dependable support, and room to absorb a loss."] };
}

export function selectAllocation(answers: Answers, analysisDate: string): AllocationResult {
  if (!isCalendarDate(analysisDate)) throw new RangeError("Use a valid local analysis date (YYYY-MM-DD).");

  const context: CalculationContext = { version: allocationVersion, analysisDate };
  const issues = questionSteps.flatMap((step) => getStepIssues(step, answers, analysisDate));
  const issue = issues.find(({ status }) => status === "needs_answers") ?? issues[0];
  if (issue) {
    const allowHoldingsPreview = issues.every((item) => item.allowHoldingsPreview);
    return {
      ...context,
      status: issue.status,
      model_id: null,
      reason: allowHoldingsPreview
        ? "You marked some answers as Unsure. Update those answers to see a reference comparison."
        : issue.message,
      editStep: issue.step,
      allowHoldingsPreview,
    };
  }

  if (answers.loss_capacity === "essentials" || answers.forced_sale_risk === "yes") {
    return {
      ...context,
      status: "needs_review",
      model_id: null,
      reason: "Your answers suggest you may need these investments to pay essentials.",
      editStep: "risk",
      allowHoldingsPreview: true,
    };
  }
  if (answers.goal_type === "retirement" && answers.separate_expense === "yes") {
    return {
      ...context,
      status: "needs_separate_goal",
      model_id: null,
      reason: "The same retirement money also covers a one-time expense. Use dedicated accounts or plan that expense as a separate goal.",
      editStep: "timing",
      allowHoldingsPreview: false,
    };
  }

  const { goal_type: goal, withdrawal_started, withdrawal_date, early_use, early_date, target_date, willingness: preference } = answers;
  let effectiveTiming: Timing | undefined;
  if (goal === "retirement" && withdrawal_started) effectiveTiming = { kind: "withdrawals_started" };
  else if (goal === "retirement" && withdrawal_date) effectiveTiming = { kind: "withdrawal_date", date: withdrawal_date };
  else if (early_use === "yes" && early_date) effectiveTiming = { kind: "early_use", date: early_date };
  else if (target_date) effectiveTiming = { kind: "goal_date", date: target_date };

  // These conditions are covered by questionnaire validation. Keep this guard
  // at the boundary so an incomplete input can never fall back to a stock limit.
  if (!effectiveTiming || !preference || preference === "unsure") {
    return {
      ...context,
      status: "needs_answers",
      model_id: null,
      reason: "Complete the timing and risk answers before comparing a reference.",
      editStep: effectiveTiming ? "risk" : "timing",
      allowHoldingsPreview: false,
    };
  }

  const preferenceLabel = willingness.find(({ value }) => value === preference)?.label;
  const limits: Record<Factor, Limit> = {
    timeline: timingLimit(effectiveTiming, analysisDate),
    willingness: { stocks: willingnessLimits[preference], reasons: [`You chose “${preferenceLabel}”.`] },
    capacity: capacityLimit(answers),
  };
  const factors: Factor[] = ["timeline", "willingness", "capacity"];
  const lowest = factors.map((factor) => limits[factor].stocks).reduce((a, b) => a < b ? a : b);
  const { model_id, ...weights } = references[lowest];

  return {
    ...context,
    status: "selected",
    model_id,
    effectiveTiming,
    limits,
    binding: factors.filter((factor) => limits[factor].stocks === lowest),
    weights,
  };
}
