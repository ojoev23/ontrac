import { z } from "zod";

export const goals = {
  retirement: {
    label: "Retirement",
    description: "Plan for regular withdrawals from your investments.",
  },
  house: {
    label: "House down payment",
    description: "Set money aside for a home purchase.",
  },
  savings: {
    label: "Custom savings amount",
    description: "Work toward a specific dollar amount by a date.",
  },
} as const;

export const yesNo = [
  { value: "yes", label: "Yes" },
  { value: "no", label: "No" },
  { value: "unsure", label: "Unsure" },
] as const;

export const willingness = [
  { value: "preserve", label: "Preserve the balance" },
  { value: "small", label: "Accept small swings" },
  { value: "moderate", label: "Accept moderate swings" },
  { value: "large", label: "Accept large swings for more growth potential" },
  { value: "unsure", label: "Unsure" },
] as const;

export const lossCapacity = [
  { value: "essentials", label: "I could struggle to pay essentials" },
  { value: "adjust", label: "I would need to adjust my goal" },
  { value: "manageable", label: "I could keep my plans" },
  { value: "unsure", label: "Unsure" },
] as const;

export const reserve = [
  { value: "none", label: "None" },
  { value: "partial", label: "Some, but less than I need" },
  { value: "enough", label: "Enough for my circumstances" },
  { value: "unsure", label: "Unsure" },
] as const;

export const forcedSale = [
  { value: "yes", label: "Yes" },
  { value: "uncertain", label: "Income is uncertain but essentials are covered" },
  { value: "no", label: "No, I have dependable support" },
  { value: "unsure", label: "Unsure" },
] as const;

export const withdrawalChoices = [
  { value: "started", label: "Already started" },
  { value: "date", label: "Choose a date" },
] as const;

const blankable = z.string().nullable();
const yesNoSchema = z.enum(yesNo.map(({ value }) => value)).nullable();

const answerSchema = z.object({
  goal_type: z.enum(["retirement", "house", "savings"]).nullable(),
  goal_name: blankable,
  monthly_contribution_usd: blankable,
  target_usd: blankable,
  withdrawal_started: z.boolean().nullable(),
  withdrawal_date: blankable,
  separate_expense: yesNoSchema,
  target_date: blankable,
  early_use: yesNoSchema,
  early_date: blankable,
  willingness: z.enum(willingness.map(({ value }) => value)).nullable(),
  loss_response: yesNoSchema,
  risk_confirmed: z.boolean(),
  loss_capacity: z.enum(lossCapacity.map(({ value }) => value)).nullable(),
  reserve: z.enum(reserve.map(({ value }) => value)).nullable(),
  forced_sale_risk: z.enum(forcedSale.map(({ value }) => value)).nullable(),
});

export const draftSchema = z.object({
  version: z.literal("questionnaire-v1.0"),
  answers: answerSchema,
  step: z.enum(["goal", "timing", "risk", "review", "preview"]),
  editing: z.boolean(),
});

export type Answers = z.infer<typeof answerSchema>;
export type Goal = NonNullable<Answers["goal_type"]>;
export type Draft = z.infer<typeof draftSchema>;
export type Step = Draft["step"];
export type QuestionStep = Exclude<Step, "review" | "preview">;
export type Field = keyof Answers;
export type Errors = Partial<Record<Field, string>>;

export const emptyBranch = {
  target_usd: null,
  withdrawal_started: null,
  withdrawal_date: null,
  separate_expense: null,
  target_date: null,
  early_use: null,
  early_date: null,
} satisfies Partial<Answers>;

const storageKey = "ontrac:questionnaire-v1.0";

const blankDraft: Draft = {
  version: "questionnaire-v1.0",
  step: "goal",
  editing: false,
  answers: {
    goal_type: null,
    goal_name: null,
    monthly_contribution_usd: null,
    ...emptyBranch,
    willingness: null,
    loss_response: null,
    risk_confirmed: false,
    loss_capacity: null,
    reserve: null,
    forced_sale_risk: null,
  },
};

export function newGoalDraft(): Draft {
  return { ...blankDraft, answers: { ...blankDraft.answers } };
}

export function restoreDraft(): Draft {
  try {
    const raw = sessionStorage.getItem(storageKey);
    if (raw) {
      const result = draftSchema.safeParse(JSON.parse(raw));
      if (result.success) return result.data;
    }
  } catch {
    // Storage can be disabled or contain an older draft.
  }
  return newGoalDraft();
}

export function saveDraft(draft: Draft) {
  try {
    sessionStorage.setItem(storageKey, JSON.stringify(draft));
    return true;
  } catch {
    return false;
  }
}

export function clearLocalDraft() {
  try { sessionStorage.removeItem(storageKey); } catch { /* Storage may be unavailable. */ }
}

export function localDate(date = new Date()) {
  const year = String(date.getFullYear()).padStart(4, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return [year, month, day].join("-");
}

export function isCalendarDate(value: string): boolean {
  const date = new Date(value + "T00:00:00Z");
  return /^\d{4}-\d{2}-\d{2}$/.test(value)
    && !Number.isNaN(date.getTime())
    && date.toISOString().slice(0, 10) === value;
}

function amountError(value: string | null, required: boolean, positive: boolean) {
  if (value === null) return required ? "Enter a savings amount." : undefined;
  if (!/^\d+(\.\d{1,2})?$/.test(value)) return "Enter a USD amount with up to two decimal places.";
  if (positive && !/[1-9]/.test(value)) return "Enter an amount greater than $0.";
}

export const questionSteps = ["goal", "timing", "risk"] as const;

export type QuestionIssue = {
  field: Field;
  step: QuestionStep;
  status: "needs_answers" | "needs_clarification";
  message: string;
  allowHoldingsPreview: boolean;
};

export function getStepIssues(step: QuestionStep, answers: Answers, today: string): QuestionIssue[] {
  const issues: QuestionIssue[] = [];
  const missing = (field: Field, message: string, allowHoldingsPreview = false) => {
    issues.push({ field, step, status: "needs_answers", message, allowHoldingsPreview });
  };
  const clarify = (field: Field, message: string, allowHoldingsPreview = false) => {
    issues.push({ field, step, status: "needs_clarification", message, allowHoldingsPreview });
  };
  const checkChoice = (field: Field, message: string) => {
    if (answers[field] === null) missing(field, message);
    if (answers[field] === "unsure") missing(field, message, true);
  };

  if (step === "goal") {
    if (!answers.goal_type) missing("goal_type", "Choose a goal.");
    if ((answers.goal_name?.length ?? 0) > 80) clarify("goal_name", "Use 80 characters or fewer.");
    const contribution = amountError(answers.monthly_contribution_usd, false, false);
    if (contribution) clarify("monthly_contribution_usd", contribution);
    if (answers.goal_type === "house" || answers.goal_type === "savings") {
      const amount = amountError(answers.target_usd, answers.goal_type === "savings", true);
      if (amount && answers.target_usd === null) missing("target_usd", amount);
      else if (amount) clarify("target_usd", amount);
    }
  }

  if (step === "timing" && answers.goal_type === "retirement") {
    if (answers.withdrawal_started === null) missing("withdrawal_started", "Choose when withdrawals start.");
    if (answers.withdrawal_started === false) {
      const date = answers.withdrawal_date;
      if (!date) missing("withdrawal_date", "Enter a withdrawal date.");
      else if (!isCalendarDate(date) || date < today) clarify("withdrawal_date", "Choose today or a future date.");
    }
    checkChoice("separate_expense", "Choose whether you have a separate expense.");
  }

  if (step === "timing" && (answers.goal_type === "house" || answers.goal_type === "savings")) {
    const target = answers.target_date;
    const validTarget = target && isCalendarDate(target) && target > today;
    if (!target) missing("target_date", "Enter a date for your goal.");
    else if (!validTarget) clarify("target_date", "Choose a date after today.");
    checkChoice("early_use", "Choose whether you need the money sooner.");
    if (answers.early_use === "yes") {
      const date = answers.early_date;
      if (!date) missing("early_date", "Enter the first day you will need the money.");
      else if (!isCalendarDate(date) || date < today) clarify("early_date", "Choose today or a future date.");
      else if (validTarget && date >= target) clarify("early_date", "Choose a date before your goal date.");
    }
  }

  if (step === "risk") {
    checkChoice("willingness", "Choose a risk preference.");
    if (answers.willingness === "large") {
      if (!answers.loss_response) missing("loss_response", "Answer the example about a drop in value.");
      else if (answers.loss_response !== "yes" && !answers.risk_confirmed) {
        clarify("risk_confirmed", "Confirm large swings or choose a different risk preference.", answers.loss_response === "unsure");
      }
    }
    checkChoice("loss_capacity", "Choose how a large loss would affect your plans.");
    checkChoice("reserve", "Choose how much emergency money you have.");
    checkChoice("forced_sale_risk", "Choose how a change in income or payments could affect you.");
  }
  return issues;
}

export function validateStep(step: QuestionStep, answers: Answers, today: string): Errors {
  return Object.fromEntries(getStepIssues(step, answers, today)
    .filter((issue) => !issue.allowHoldingsPreview)
    .map(({ field, message }) => [field, message]));
}

export function effectiveTiming(answers: Answers) {
  if (answers.goal_type === "retirement") {
    return answers.withdrawal_started ? "Already started" : answers.withdrawal_date;
  }
  if (answers.early_use === "yes") return answers.early_date;
  return answers.early_use === "no" ? answers.target_date : null;
}


export function dateLabel(value: string | null) {
  if (!value) return "Not answered";
  if (!isCalendarDate(value)) return value;
  return new Intl.DateTimeFormat("en-US", {
    month: "short", day: "numeric", year: "numeric", timeZone: "UTC",
  }).format(new Date(value + "T00:00:00Z"));
}

export function amountLabel(value: string | null) {
  if (value === null) return "Not provided";
  if (!/^\d+(\.\d{1,2})?$/.test(value)) return value;
  const [whole, cents] = value.split(".");
  return "$" + BigInt(whole).toLocaleString("en-US") + (cents ? "." + cents.padEnd(2, "0") : "");
}
