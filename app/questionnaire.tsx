"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { selectAllocation, type AllocationResult } from "./allocation";
import { GoalQuestions, ReviewAnswers, RiskQuestions, TimingQuestions } from "./questionnaire-steps";
import { LivePortfolio } from "./live-portfolio";
import {
  clearLocalDraft, emptyBranch, goals, localDate, questionSteps, restoreDraft, saveDraft, validateStep,
  type Answers, type Draft, type Errors, type Goal, type Step,
} from "./questionnaire-model";
import { ResultsPreview } from "./results-preview";
import { SavedGoals } from "./saved-goals";
import { AccountSettings } from "./account-settings";
import { snaptradeRequest } from "./snaptrade-client";
import type { SavedSummary, SavedView, SessionView, StoredDraft } from "./snaptrade-contract";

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
  const [session, setSession] = useState<SessionView | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [setupError, setSetupError] = useState<string | null>(null);
  const [callbackNotice, setCallbackNotice] = useState<"denied" | "error" | null>(null);
  const [stored, setStored] = useState(true);
  const [attempted, setAttempted] = useState(false);
  const [pendingGoal, setPendingGoal] = useState<Goal | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [priorReference, setPriorReference] = useState<AllocationResult | null>(null);
  const [resultReference, setResultReference] = useState<AllocationResult | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const goalDialog = useRef<HTMLDialogElement>(null);
  const focusHeading = useRef(false);
  const step = draft?.step ?? "goal";

  useEffect(() => {
    const request = new AbortController();
    const url = new URL(window.location.href);
    const notice = url.searchParams.get("snaptrade");
    if (notice === "denied" || notice === "error") setCallbackNotice(notice);
    if (notice) {
      url.searchParams.delete("snaptrade");
      window.history.replaceState(null, "", url);
    }
    snaptradeRequest<SessionView>(undefined, request.signal).then((current) => {
      if (request.signal.aborted) return;
      setSession(current);
      if (current.draft) {
        clearLocalDraft();
        setDraft(current.draft.draft);
      } else {
        setDraft(restoreDraft());
      }
    }).catch((error) => {
      if (request.signal.aborted) return;
      setSetupError(error instanceof Error ? error.message : "Could not load the connection.");
      setDraft(restoreDraft());
    });
    return () => request.abort();
  }, []);

  useEffect(() => {
    if (draft && !session?.draft) setStored(saveDraft(draft));
  }, [draft, session?.draft]);

  useEffect(() => {
    if (focusHeading.current) {
      focusHeading.current = false;
      window.scrollTo(0, 0);
      heading.current?.focus({ preventScroll: true });
    }
  }, [step, showHistory, session?.draft?.id]);

  async function beginGoal(from?: SavedSummary, view?: SavedView) {
    if (!session?.draft || saving) return;
    setSaving(true);
    setSaveError(null);
    try {
      const { draft: next } = await snaptradeRequest<{ draft: StoredDraft }>({
        action: "new-draft", draftId: session.draft.id, revision: session.draft.revision, from: from?.id,
      });
      focusHeading.current = true;
      setAttempted(false);
      setPriorReference(view?.reference ?? null);
      setResultReference(null);
      setSession({ ...session, draft: next });
      setDraft(next.draft);
      setShowHistory(false);
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Could not start the draft.");
    } finally {
      setSaving(false);
    }
  }

  async function goTo(next: Step, editing = false) {
    if (!draft || saving) return;
    const updated = { ...draft, step: next, editing };
    setSaveError(null);
    if (session?.draft) {
      setSaving(true);
      try {
        const saved = await snaptradeRequest<{ draft: StoredDraft }>({
          action: "save", draftId: session.draft.id, revision: session.draft.revision, draft: updated,
        });
        setSession({ ...session, draft: saved.draft });
      } catch (error) {
        setSaveError(error instanceof Error ? error.message : "Could not save your answers. Try again.");
        return;
      } finally {
        setSaving(false);
      }
    }
    focusHeading.current = true;
    if (step === "preview" && resultReference) setPriorReference(resultReference);
    setAttempted(false);
    setDraft(updated);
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
      ? incomplete ? "Complete answers"
        : session?.status !== "sample" ? "Continue to accounts" : holdingsOnly ? "Preview holdings" : "Preview results"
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
            {session?.draft ? "Answers saved to your account" : stored ? "Answers stay in this tab" : "Draft storage is unavailable"}
          </p>
        </aside>
        <div className="main-column">
          {session?.draft && <nav className="portfolio-actions history-nav" aria-label="Goals and account">
            <button type="button" className="back-button" disabled={saving} onClick={() => {
              if (showHistory) focusHeading.current = true;
              setSaveError(null);
              setShowHistory(!showHistory);
            }}>{showHistory ? "Current goal" : "Saved goals"}</button>
            <button type="button" className="back-button" disabled={saving} onClick={() => void beginGoal()}>Start a new goal</button>
            <AccountSettings draftId={session.draft.id} />
          </nav>}
          {showHistory && <SavedGoals switching={saving} close={() => {
            focusHeading.current = true;
            setShowHistory(false);
          }} fork={(goal, view) => void beginGoal(goal, view)} />}
          {showHistory && saveError && <p className="field-error" role="alert">{saveError}</p>}
          <div hidden={showHistory}>
          <div className="page-heading">
            <h1 tabIndex={-1} ref={heading}>{step === "preview" && session?.status !== "sample" ? "Portfolio check" : title}</h1>
            <p>{step === "preview" && session?.status !== "sample" ? "Use your selected SnapTrade accounts." : description}</p>
          </div>
          {answers && draft ? (
            <form className="panel" onSubmit={continueForm} noValidate>
              <fieldset className="panel-content" disabled={saving}>
                {step === "goal" && <GoalQuestions {...{ answers, errors, update, chooseGoal }} />}
                {step === "timing" && <TimingQuestions {...{ answers, errors, update }} />}
                {step === "risk" && <RiskQuestions {...{ answers, errors, update }} />}
                {step === "review" && reviewErrors && allocation && (
                  <ReviewAnswers answers={answers} errors={reviewErrors} allocation={allocation} edit={(group) => goTo(group, true)} />
                )}
                {canShowPreview && allocation && session?.status === "sample"
                  && <ResultsPreview allocation={allocation} edit={(group) => void goTo(group, true)} />}
                {canShowPreview && allocation && session && session.status !== "sample" && (
                  <LivePortfolio key={session.draft?.id ?? "guest"} session={session} draft={draft} allocation={allocation}
                    previousReference={priorReference} onCompared={setResultReference}
                    edit={(group) => void goTo(group, true)} updateSession={setSession} callbackNotice={callbackNotice} />
                )}
                {setupError && <p className="field-error" role="alert">{setupError} Reload the page to retry.</p>}
                {step === "preview" && !canShowPreview && <p>Review your answers before opening the preview again.</p>}
                {saveError && <p className="field-error" role="alert">{saveError}</p>}
              </fieldset>
              <div className="panel-footer">
                {(step !== "goal" || draft.editing) && (
                  <button type="button" className="back-button" onClick={back} disabled={saving}>
                    <span aria-hidden="true">←</span> {step === "preview" || draft.editing ? "Back to review" : "Back"}
                  </button>
                )}
                {step !== "preview" && !(step === "review" && !incomplete && allocation?.status === "needs_separate_goal") && (
                  <button type="submit" className="primary-button" disabled={saving}>{saving ? "Saving…" : buttonLabel} <span aria-hidden="true">→</span></button>
                )}
              </div>
            </form>
          ) : <p role="status" className="loading">Opening questionnaire…</p>}
          </div>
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
