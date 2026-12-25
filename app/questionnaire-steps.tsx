import type { AllocationResult } from "./allocation";
import { useId } from "react";
import { ChoiceField, TextField } from "./question-fields";
import {
  amountLabel, dateLabel, effectiveTiming, forcedSale, goals, lossCapacity, reserve,
  willingness, withdrawalChoices, yesNo,
  type Answers, type Errors, type Goal, type QuestionStep,
} from "./questionnaire-model";

type AnswerProps = {
  answers: Answers;
  errors: Errors;
  update: (patch: Partial<Answers>) => void;
};

const goalChoices = (Object.keys(goals) as Goal[]).map((value) => ({ value, ...goals[value] }));

export function GoalQuestions({ answers, errors, update, chooseGoal }: AnswerProps & {
  chooseGoal: (goal: Goal) => void;
}) {
  const goal = answers.goal_type;
  return (
    <>
      <ChoiceField name="goal_type" legend="What are you investing for?" variant="goals"
        options={goalChoices} selected={goal} error={errors.goal_type} onChange={chooseGoal} />
      <div className="answer-section">
        <TextField name="goal_name" label="Name this goal" optional
          placeholder={goal ? goals[goal].label : "e.g. My first home"} maxLength={80}
          value={answers.goal_name ?? ""} error={errors.goal_name}
          onChange={(event) => update({ goal_name: event.target.value || null })} />
        {goal && goal !== "retirement" && (
          <TextField name="target_usd" label={goal === "house" ? "How much do you want for the down payment?" : "How much do you want to save?"}
            optional={goal === "house"} prefix="$" placeholder="0.00" inputMode="decimal"
            value={answers.target_usd ?? ""} error={errors.target_usd}
            onChange={(event) => update({ target_usd: event.target.value || null })} />
        )}
        <TextField name="monthly_contribution_usd" label="How much do you expect to add each month?"
          optional prefix="$" placeholder="0.00" inputMode="decimal"
          value={answers.monthly_contribution_usd ?? ""} error={errors.monthly_contribution_usd}
          onChange={(event) => update({ monthly_contribution_usd: event.target.value || null })} />
        <p className="field-hint">Amounts describe your goal and do not affect the reference mix.</p>
      </div>
    </>
  );
}

export function TimingQuestions({ answers, errors, update }: AnswerProps) {
  if (answers.goal_type === "retirement") {
    return (
      <>
        <ChoiceField name="withdrawal_started" legend="When will you start taking regular income from these investments?"
          variant="inline" options={withdrawalChoices}
          selected={answers.withdrawal_started === null ? null : answers.withdrawal_started ? "started" : "date"}
          error={errors.withdrawal_started}
          onChange={(value) => update({ withdrawal_started: value === "started", withdrawal_date: null })} />
        {answers.withdrawal_started === false && (
          <TextField name="withdrawal_date" label="First regular withdrawal date" type="date"
            value={answers.withdrawal_date ?? ""} error={errors.withdrawal_date}
            onChange={(event) => update({ withdrawal_date: event.target.value || null })} />
        )}
        <ChoiceField name="separate_expense" legend="Will you also use this same money for a separate one-time expense?"
          variant="inline" options={yesNo} selected={answers.separate_expense}
          error={errors.separate_expense} onChange={(value) => update({ separate_expense: value })} />
      </>
    );
  }

  return (
    <>
      <TextField name="target_date" label={answers.goal_type === "house" ? "When do you plan to buy?" : "When do you want the money available?"}
        type="date" value={answers.target_date ?? ""} error={errors.target_date}
        onChange={(event) => update({ target_date: event.target.value || null })} />
      <ChoiceField name="early_use" legend="Will you need any of this money sooner?"
        variant="inline" options={yesNo} selected={answers.early_use} error={errors.early_use}
        onChange={(value) => update({ early_use: value, early_date: value === "yes" ? answers.early_date : null })} />
      {answers.early_use === "yes" && (
        <TextField name="early_date" label="When will you first need it?" type="date"
          hint="This earlier date will apply to the whole selected balance."
          value={answers.early_date ?? ""} error={errors.early_date}
          onChange={(event) => update({ early_date: event.target.value || null })} />
      )}
    </>
  );
}

export function RiskQuestions({ answers, errors, update }: AnswerProps) {
  return (
    <>
      <ChoiceField name="willingness" legend="How much risk are you comfortable taking for this goal?"
        options={willingness} selected={answers.willingness} error={errors.willingness}
        onChange={(value) => update({ willingness: value, loss_response: null, risk_confirmed: false })} />
      {answers.willingness === "large" && (
        <div className="conditional">
          <ChoiceField name="loss_response" legend="If $10,000 fell to $8,000, would you still be comfortable with that choice?"
            hint="This is one example of a decline. Actual losses can be larger."
            variant="inline" options={yesNo} selected={answers.loss_response}
            error={errors.loss_response}
            onChange={(value) => update({ loss_response: value, risk_confirmed: false })} />
          {(answers.loss_response === "no" || answers.loss_response === "unsure") && (
            <div>
              <label className="checkbox-label">
                <input type="checkbox" id="risk_confirmed" checked={answers.risk_confirmed}
                  aria-invalid={errors.risk_confirmed ? true : undefined}
                  aria-describedby={errors.risk_confirmed ? "risk_confirmed-error" : undefined}
                  onChange={(event) => update({ risk_confirmed: event.target.checked })} />
                I understand the example and still accept large swings.
              </label>
              {errors.risk_confirmed && <p className="field-error" id="risk_confirmed-error">{errors.risk_confirmed}</p>}
            </div>
          )}
        </div>
      )}
      <ChoiceField name="loss_capacity" legend="If your investments fell substantially, what would change?"
        options={lossCapacity} selected={answers.loss_capacity} error={errors.loss_capacity}
        onChange={(value) => update({ loss_capacity: value })} />
      <ChoiceField name="reserve" legend="How much emergency money do you have outside this goal?"
        options={reserve} selected={answers.reserve} error={errors.reserve}
        onChange={(value) => update({ reserve: value })} />
      <ChoiceField name="forced_sale_risk" legend="Could a drop in income or a required debt payment force you to sell unexpectedly to cover essentials?"
        hint="Include pensions and any other support you can count on."
        options={forcedSale} selected={answers.forced_sale_risk} error={errors.forced_sale_risk}
        onChange={(value) => update({ forced_sale_risk: value })} />
    </>
  );
}

const questionTitles = { goal: "Goal", timing: "Timing", risk: "Risk" };

function choiceLabel(options: readonly { value: string; label: string }[], value: string | null) {
  return options.find((option) => option.value === value)?.label ?? "Not answered";
}

export function ReviewAnswers({ answers, errors, allocation, edit }: {
  answers: Answers;
  errors?: Record<QuestionStep, Errors>;
  allocation: AllocationResult;
  edit?: (step: QuestionStep) => void;
}) {
  const reviewId = useId();
  const goal = answers.goal_type ? goals[answers.goal_type].label : "Not answered";
  const timing = effectiveTiming(answers);
  const valid = errors && Object.values(errors).every((group) => Object.keys(group).length === 0);
  const rows: Record<QuestionStep, [string, string][]> = {
    goal: [
      ["Goal type", goal],
      ["Goal name", answers.goal_name?.trim() || goal],
      ["Monthly contribution", amountLabel(answers.monthly_contribution_usd)],
    ],
    timing: [[answers.goal_type === "retirement" ? "First regular withdrawal" : "Earliest planned use",
      answers.goal_type !== "retirement" && answers.early_use === "unsure" ? "Unsure" : dateLabel(timing)]],
    risk: [
      ["Risk preference", choiceLabel(willingness, answers.willingness)],
      ["Effect of a large loss", choiceLabel(lossCapacity, answers.loss_capacity)],
      ["Emergency money", choiceLabel(reserve, answers.reserve)],
      ["Risk of an unplanned sale", choiceLabel(forcedSale, answers.forced_sale_risk)],
    ],
  };

  if (answers.goal_type === "retirement") {
    rows.timing.push(["Separate expense", choiceLabel(yesNo, answers.separate_expense)]);
  } else if (answers.goal_type) {
    rows.goal.push([answers.goal_type === "house" ? "Down payment" : "Savings target", amountLabel(answers.target_usd)]);
    rows.timing.push(["Goal date", dateLabel(answers.target_date)], ["Need money sooner", choiceLabel(yesNo, answers.early_use)]);
  }

  if (answers.willingness === "large") {
    rows.risk.splice(1, 0, ["Response to the $8,000 example", choiceLabel(yesNo, answers.loss_response)]);
    if (answers.risk_confirmed) rows.risk.splice(2, 0, ["Large swings", "Confirmed after the example"]);
  }

  return (
    <>
      {valid && (allocation.status === "needs_answers" || allocation.status === "needs_clarification")
        && allocation.allowHoldingsPreview && (
        <aside className="review-note" aria-labelledby={reviewId + "-pause"}>
          <h2 id={reviewId + "-pause"}>You can keep going</h2>
          <p>{allocation.reason} You can still preview holdings.</p>
        </aside>
      )}
      {(Object.keys(rows) as QuestionStep[]).map((group) => (
        <section key={group} className="review-group" aria-labelledby={reviewId + "-" + group}>
          <div className="review-title">
            <h2 id={reviewId + "-" + group}>{questionTitles[group]}</h2>
            {edit && <button type="button" className="text-button" onClick={() => edit(group)}
              aria-label={"Edit " + questionTitles[group].toLowerCase()}>Edit <span aria-hidden="true">↗</span></button>}
          </div>
          {Object.values(errors?.[group] ?? {}).map((error) => <p className="field-error" key={error}>{error}</p>)}
          <dl>
            {rows[group].map(([label, value]) => (
              <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
            ))}
          </dl>
        </section>
      ))}
      {valid && allocation.status === "needs_review" && (
        <aside className="review-note" aria-labelledby={reviewId + "-pause"}>
          <h2 id={reviewId + "-pause"}>Essential expenses come first</h2>
          <p>{allocation.reason} You can edit your answers or open the holdings-only preview.</p>
        </aside>
      )}
      {valid && allocation.status === "needs_separate_goal" && (
        <aside className="review-note" aria-labelledby={reviewId + "-pause"}>
          <h2 id={reviewId + "-pause"}>Use a separate goal</h2>
          <p>{allocation.reason}</p>
          {edit && <button type="button" className="text-button" onClick={() => edit(allocation.editStep)}>Return to timing</button>}
        </aside>
      )}
    </>
  );
}
