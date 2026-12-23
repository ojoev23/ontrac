import { describe, expect, it } from "vitest";
import { selectAllocation } from "./allocation";
import { emptyBranch, type Answers } from "./questionnaire-model";

const asOf = "2026-12-19";
const base: Answers = {
  ...emptyBranch,
  goal_type: "house",
  goal_name: null,
  monthly_contribution_usd: null,
  target_date: "2033-12-19",
  early_use: "no",
  willingness: "large",
  loss_response: "yes",
  risk_confirmed: false,
  loss_capacity: "manageable",
  reserve: "enough",
  forced_sale_risk: "no",
};

const retirement: Answers = {
  ...base, ...emptyBranch, goal_type: "retirement",
  withdrawal_started: false, withdrawal_date: "2056-12-19", separate_expense: "no",
};
const savings: Answers = {
  ...base, goal_type: "savings", target_usd: "80000", target_date: "2041-12-19",
};
const houseD: Answers = { ...base, target_usd: "100000", willingness: "moderate" };

describe("allocation-v1.0", () => {
  it.each([
    { name: "A · retirement", answers: { ...retirement, monthly_contribution_usd: "800" },
      model: "S70", weights: [70, 25, 5, 49, 21], limits: [70, 70, 70], binding: ["timeline", "willingness", "capacity"] },
    { name: "B · withdrawals already started", answers: { ...retirement, withdrawal_started: true, withdrawal_date: null, willingness: "small" } satisfies Answers,
      model: "S20", weights: [20, 50, 30, 14, 6], limits: [50, 20, 70], binding: ["willingness"] },
    { name: "C · house in two years", answers: { ...base, target_date: "2028-12-19", target_usd: "60000", monthly_contribution_usd: "1000" },
      model: "S0", weights: [0, 0, 100, 0, 0], limits: [0, 70, 70], binding: ["timeline"] },
    { name: "D · house in seven years", answers: houseD,
      model: "S50", weights: [50, 40, 10, 35, 15], limits: [50, 50, 70], binding: ["timeline", "willingness"] },
    { name: "E · savings with no reserve", answers: { ...savings, reserve: "none" } satisfies Answers,
      model: "S20", weights: [20, 50, 30, 14, 6], limits: [70, 70, 20], binding: ["capacity"] },
  ])("$name follows the approved mix and reports every binding limit", ({ answers, model, weights, limits, binding }) => {
    const result = selectAllocation(answers, asOf);
    expect(result).toMatchObject({
      status: "selected", version: "allocation-v1.0", model_id: model, analysisDate: asOf, binding,
      weights: { stocks: weights[0], bonds: weights[1], cash: weights[2], usStocks: weights[3], nonUsStocks: weights[4] },
      limits: {
        timeline: { stocks: limits[0] }, willingness: { stocks: limits[1] }, capacity: { stocks: limits[2] },
      },
    });
  });

  it("F · asks for the earlier use date", () => {
    expect(selectAllocation({
      ...savings, early_use: "yes", early_date: null, target_usd: "25000", target_date: "2036-12-19",
    }, asOf)).toMatchObject({
      model_id: null, status: "needs_answers", editStep: "timing", reason: "Enter the first day you will need the money.",
    });
  });

  it.each([
    ["2029-12-19", "S0"], ["2029-12-20", "S20"],
    ["2031-12-19", "S20"], ["2031-12-20", "S50"],
    ["2036-12-19", "S50"], ["2036-12-20", "S70"],
  ])("house and savings boundary %s selects %s", (target_date, model_id) => {
    expect(selectAllocation({ ...base, target_date }, asOf)).toMatchObject({ model_id });
    expect(selectAllocation({ ...savings, target_date }, asOf)).toMatchObject({ model_id });
  });

  it.each([["2026-12-19", "S50"], ["2031-12-19", "S50"], ["2031-12-20", "S70"]])
    ("retirement first withdrawal %s selects %s", (withdrawal_date, model_id) => {
      expect(selectAllocation({ ...retirement, withdrawal_date }, asOf)).toMatchObject({ model_id });
    });

  it("clamps a leap-day anniversary to February 28", () => {
    expect(selectAllocation({ ...base, target_date: "2027-02-28" }, "2024-02-29")).toMatchObject({ model_id: "S0" });
    expect(selectAllocation({ ...base, target_date: "2027-03-01" }, "2024-02-29")).toMatchObject({ model_id: "S20" });
  });

  it("uses the earlier spending date for the whole balance", () => {
    expect(selectAllocation({ ...base, early_use: "yes", early_date: "2028-01-19" }, asOf)).toMatchObject({
      model_id: "S0", effectiveTiming: { kind: "early_use", date: "2028-01-19" },
    });
  });

  it("moves the seven-year house mix to cash at two years and ignores contributions", () => {
    const sevenYears = selectAllocation(houseD, asOf);
    const earlierPurchase = { ...houseD, target_date: "2028-12-19" };
    const twoYears = selectAllocation(earlierPurchase, asOf);
    expect(sevenYears).toMatchObject({ weights: { stocks: 50, bonds: 40, cash: 10 } });
    expect(twoYears).toMatchObject({ binding: ["timeline"], weights: { stocks: 0, bonds: 0, cash: 100 } });
    expect(selectAllocation({ ...earlierPurchase, monthly_contribution_usd: "825.50" }, asOf)).toEqual(twoYears);
  });

  it.each([
    ["preserve", 0], ["small", 20], ["moderate", 50], ["large", 70],
  ] as const)("maps %s risk preference to a %s%% stock limit", (willingness, stocks) => {
    expect(selectAllocation({ ...savings, willingness }, asOf)).toMatchObject({ limits: { willingness: { stocks } } });
  });

  it.each([
    { reserve: "partial" }, { forced_sale_risk: "uncertain" }, { loss_capacity: "adjust" },
  ] satisfies Partial<Answers>[])("limits stocks to 50%% for %j", (patch) => {
    expect(selectAllocation({ ...savings, ...patch }, asOf)).toMatchObject({ model_id: "S50", binding: ["capacity"] });
  });

  it("keeps each applicable reason when several capacity answers set the same limit", () => {
    expect(selectAllocation({ ...savings, reserve: "partial", forced_sale_risk: "uncertain", loss_capacity: "adjust" }, asOf))
      .toMatchObject({ limits: { capacity: { reasons: [
        "Your emergency reserve is smaller than you need.",
        "Your income is uncertain, with essentials covered.",
        "A large loss would require you to adjust your goal.",
      ] } } });
  });

  it.each([
    { goal: { ...retirement, withdrawal_date: "2026-02-30" }, status: "needs_clarification" },
    { goal: { ...base, target_date: asOf }, status: "needs_clarification" },
    { goal: { ...base, early_use: "yes", early_date: base.target_date }, status: "needs_clarification" },
    { goal: { ...base, target_date: "2020-01-01", reserve: null, loss_capacity: "essentials" }, status: "needs_answers" },
    { goal: { ...base, loss_response: "no", loss_capacity: "essentials" }, status: "needs_clarification" },
    { goal: { ...base, willingness: "unsure" }, status: "needs_answers" },
    { goal: { ...base, early_use: "unsure" }, status: "needs_answers" },
    { goal: { ...base, loss_response: "unsure" }, status: "needs_clarification" },
    { goal: { ...retirement, separate_expense: "yes", forced_sale_risk: "yes" }, status: "needs_review" },
    { goal: { ...retirement, separate_expense: "yes" }, status: "needs_separate_goal" },
  ] satisfies { goal: Answers; status: string }[])("withholds the reference as $status", ({ goal, status }) => {
    expect(selectAllocation(goal, asOf)).toMatchObject({ model_id: null, status });
  });

  it("allows a holdings preview for uncertainty or essential expenses", () => {
    expect(selectAllocation({ ...savings, reserve: "unsure" }, asOf)).toMatchObject({ allowHoldingsPreview: true });
    expect(selectAllocation({ ...savings, loss_capacity: "essentials" }, asOf)).toMatchObject({ allowHoldingsPreview: true });
    expect(selectAllocation({ ...savings, reserve: "unsure", target_date: null }, asOf)).toMatchObject({ allowHoldingsPreview: false });
  });

  it("accepts explicit confirmation after the large-swings example", () => {
    expect(selectAllocation({ ...savings, loss_response: "no", risk_confirmed: true }, asOf)).toMatchObject({ model_id: "S70" });
    expect(selectAllocation({ ...savings, loss_response: "unsure", risk_confirmed: true }, asOf)).toMatchObject({ model_id: "S70" });
  });
});
