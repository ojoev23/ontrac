"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { selectAllocation } from "./allocation";
import { GoalQuestions, ReviewAnswers, RiskQuestions, TimingQuestions } from "./questionnaire-steps";
import {
  emptyBranch, goals, localDate, questionSteps, restoreDraft, saveDraft, validateStep,
  type Answers, type Draft, type Errors, type Goal, type Step,
} from "./questionnaire-model";
import { ResultsPreview } from "./results-preview";

const steps = ["goal", "timing", "risk", "review"] as const;

const stepInfo: Record<Step, { label: string; title: string; description: string }> = {
  goal: { label: "Goal", title: "Start with your goal", description: "Choose one goal for this portfolio check." },
  timing: { label: "Timing", title: "Set your timeline", description: "Tell us when you expect to first use the money." },
  risk: { label: "Risk", title: "Where do you stand on risk?", description: "Think about what you could live with and what a loss would change." },
  review: { label: "Review", title: "Review your answers", description: "Check your goal, timing and risk choices before opening the preview." },
  preview: { label: "Results", title: "Results preview", description: "See your goal’s comparison with test holdings." },
};

function Progress({ step }: { step: Step }) {
  const current = step === "preview" ? steps.length : steps.indexOf(step);
  return (
    <nav className="progress" aria-label="Questionnaire progress">
      <p className="progress-label">{step === "preview" ? "Review complete" : "Step " + (current + 1) + " of 4"}</p>
      <ol>
        {steps.map((item, index) => (
          <li key={item} data-state={index < current ? "done" : index === current ? "current" : "upcoming"}
            aria-current={index === current ? "step" : undefined}>
            <span className="step-number" aria-hidden="true">{index < current ? "✓" : index + 1}</span>
            <span>{stepInfo[item].label}</span>
            {index < current && <span className="sr-only">Complete</span>}
          </li>
        ))}
      </ol>
    </nav>
  );
}

export function Questionnaire() {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [stored, setStored] = useState(true);
  const [attempted, setAttempted] = useState(false);
  const [pendingGoal, setPendingGoal] = useState<Goal | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const goalDialog = useRef<HTMLDialogElement>(null);
  const focusHeading = useRef(false);
  const step = draft?.step ?? "goal";

  useEffect(() => { setDraft(restoreDraft()); }, []);

  useEffect(() => {
    if (draft) setStored(saveDraft(draft));
  }, [draft]);

  useEffect(() => {
    if (focusHeading.current) {
      focusHeading.current = false;
      window.scrollTo(0, 0);
      heading.current?.focus({ preventScroll: true });
    }
  }, [step]);

  function goTo(next: Step, editing = false) {
    focusHeading.current = true;
    setAttempted(false);
    setDraft((current) => current && { ...current, step: next, editing });
  }

  function update(patch: Partial<Answers>) {
    setDraft((current) => current && { ...current, answers: { ...current.answers, ...patch } });
  }

  function chooseGoal(value: Goal) {
    if (!draft || draft.answers.goal_type === value) return;
    const hasBranchAnswers = Object.keys(emptyBranch).some((key) => draft.answers[key as keyof typeof emptyBranch] !== null);
    if (hasBranchAnswers) {
      setPendingGoal(value);
      goalDialog.current?.showModal();
    } else {
      update({ ...emptyBranch, goal_type: value });
    }
  }

  function focusError(errors: Errors) {
    const field = document.getElementById(Object.keys(errors)[0]);
    const target = field instanceof HTMLFieldSetElement ? field.querySelector("input") : field;
    target?.focus();
  }

  function continueForm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft || step === "preview") return;

    if (step === "review") {
      const today = localDate();
      const incomplete = questionSteps.find((group) => Object.keys(validateStep(group, draft.answers, today)).length > 0);
      if (incomplete) {
        goTo(incomplete, true);
      } else {
        const result = selectAllocation(draft.answers, today);
        if (result.status === "selected" || result.allowHoldingsPreview) goTo("preview");
      }
      return;
    }

    const errors = validateStep(step, draft.answers, localDate());
    if (Object.keys(errors).length > 0) {
      setAttempted(true);
      requestAnimationFrame(() => focusError(errors));
      return;
    }

    goTo(draft.editing ? "review" : steps[steps.indexOf(step) + 1]);
  }

  function back() {
    if (!draft) return;
    if (step === "preview" || draft.editing) goTo("review");
    else if (step !== "goal") goTo(steps[steps.indexOf(step) - 1]);
  }

  const answers = draft?.answers;
  const today = localDate();
  const reviewErrors = answers && {
    goal: validateStep("goal", answers, today),
    timing: validateStep("timing", answers, today),
    risk: validateStep("risk", answers, today),
  };
  const incomplete = reviewErrors ? Object.values(reviewErrors).some((group) => Object.keys(group).length > 0) : true;
  const allocation = answers ? selectAllocation(answers, today) : null;
  const holdingsOnly = allocation?.status !== "selected" && allocation?.allowHoldingsPreview;
  // Recheck before showing a restored preview, including dates that may now be past.
  const canShowPreview = step === "preview" && !incomplete && (allocation?.status === "selected" || holdingsOnly);
  const errors = attempted && reviewErrors && step !== "review" && step !== "preview" ? reviewErrors[step] : {};
  const { title, description } = stepInfo[step];
  const buttonLabel = draft?.editing
    ? "Save changes"
    : step === "review"
      ? incomplete ? "Complete answers" : holdingsOnly ? "Preview holdings" : "Preview results"
      : "Continue";

  return (
    <>
      <header className="site-header">
        <div className="header-inner">
          <span className="brand">
            <span className="brand-mark" aria-hidden="true"><i /><i /><i /></span>
            ontrac
          </span>
          <span className="header-section">Portfolio check</span>
        </div>
      </header>

      <main className="workspace">
        <aside className="sidebar">
          <Progress step={step} />
          <p className="draft-status">
            <span aria-hidden="true" className="status-dot" />
            {stored ? "Answers stay in this tab" : "Draft storage is unavailable"}
          </p>
        </aside>
        <div className="main-column">
          <div className="page-heading">
            <h1 tabIndex={-1} ref={heading}>{title}</h1>
            <p>{description}</p>
          </div>
          {answers && draft ? (
            <form className="panel" onSubmit={continueForm} noValidate>
              <div className="panel-content">
                {step === "goal" && <GoalQuestions {...{ answers, errors, update, chooseGoal }} />}
                {step === "timing" && <TimingQuestions {...{ answers, errors, update }} />}
                {step === "risk" && <RiskQuestions {...{ answers, errors, update }} />}
                {step === "review" && reviewErrors && allocation && (
                  <ReviewAnswers answers={answers} errors={reviewErrors} allocation={allocation} edit={(group) => goTo(group, true)} />
                )}
                {canShowPreview && allocation && <ResultsPreview allocation={allocation} edit={(group) => goTo(group, true)} />}
                {step === "preview" && !canShowPreview && <p>Review your answers before opening the preview again.</p>}
              </div>
              <div className="panel-footer">
                {(step !== "goal" || draft.editing) && (
                  <button type="button" className="back-button" onClick={back}>
                    <span aria-hidden="true">←</span> {step === "preview" || draft.editing ? "Back to review" : "Back"}
                  </button>
                )}
                {step !== "preview" && !(step === "review" && !incomplete && allocation?.status === "needs_separate_goal") && (
                  <button type="submit" className="primary-button">{buttonLabel} <span aria-hidden="true">→</span></button>
                )}
              </div>
            </form>
          ) : <p role="status" className="loading">Opening questionnaire…</p>}
        </div>
      </main>

      <dialog ref={goalDialog} className="goal-dialog" aria-labelledby="goal-dialog-title" onClose={() => setPendingGoal(null)}>
        <h2 id="goal-dialog-title">Change your goal?</h2>
        <p>Switching to {pendingGoal ? goals[pendingGoal].label.toLowerCase() : "a new goal"} clears saved timing and target amounts. Your name, contribution and risk answers carry over.</p>
        <div className="dialog-actions">
          <button type="button" className="back-button" onClick={() => goalDialog.current?.close()}>Keep current goal</button>
          <button type="button" className="primary-button" onClick={() => {
            if (pendingGoal) update({ ...emptyBranch, goal_type: pendingGoal });
            goalDialog.current?.close();
          }}>Change goal</button>
        </div>
      </dialog>
    </>
  );
}
