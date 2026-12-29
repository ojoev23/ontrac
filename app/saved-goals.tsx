import { useEffect, useRef, useState } from "react";
import { localDate } from "./questionnaire-model";
import { ReviewAnswers } from "./questionnaire-steps";
import { ResultsPreview } from "./results-preview";
import { snaptradeRequest } from "./snaptrade-client";
import type { SavedSummary, SavedView } from "./snaptrade-contract";

type GoalsPage = { items: SavedSummary[]; next: string | null };

export function SavedGoals({ close, fork, switching }: {
  close: () => void; fork: (goal: SavedSummary, view?: SavedView) => void; switching: boolean;
}) {
  const [page, setPage] = useState<GoalsPage | null>(null);
  const [goal, setGoal] = useState<SavedSummary | null>(null);
  const [view, setView] = useState<SavedView | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    snaptradeRequest<GoalsPage>({ action: "list-goals" }, controller.signal)
      .then(setPage)
      .catch(e => { if (!controller.signal.aborted) setError(e.message); })
      .finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, []);

  useEffect(() => { heading.current?.focus(); }, [goal]);

  async function run(operation: () => Promise<void>) {
    setBusy(true);
    setError("");
    try { await operation(); }
    catch (error) { setError(error instanceof Error ? error.message : "Try again in a moment."); }
    finally { setBusy(false); }
  }

  function loadMore() {
    return run(async () => {
      const next = await snaptradeRequest<GoalsPage>({ action: "list-goals", after: page?.next ?? undefined });
      setPage({ items: [...(page?.items ?? []), ...next.items], next: next.next });
    });
  }

  function open(item: SavedSummary) {
    setGoal(item);
    setView(null);
    return run(async () => {
      setView(await snaptradeRequest<SavedView>({ action: "open-goal", id: item.id, analysisDate: localDate() }));
    });
  }

  function remove(item: SavedSummary) {
    if (!window.confirm("Delete “" + item.title + "” permanently?")) return;
    void run(async () => {
      await snaptradeRequest({ action: "delete-goal", id: item.id });
      setGoal(null);
      setView(null);
      setPage(null);
      setPage(await snaptradeRequest<GoalsPage>({ action: "list-goals" }));
    });
  }

  return <section className="saved-goals" aria-labelledby="history-title">
    <header className="page-heading">
      <h1 tabIndex={-1} ref={heading} id="history-title">{goal?.title ?? "Saved goals"}</h1>
      {!goal && !!page?.items.length && <p>Open a goal to compare it using the latest available account values.</p>}
    </header>
    <div className="panel">
      <div className="panel-content">
        <div className="portfolio-actions saved-goal-actions">
          <button type="button" className="back-button" disabled={switching || busy} onClick={goal ? () => {
            setGoal(null); setView(null); setError("");
          } : close}>
            {goal ? "Back to saved goals" : "Back to current goal"}
          </button>
          {goal && <button type="button" className="primary-button" disabled={switching || busy}
            onClick={() => fork(goal, view ?? undefined)}>Edit a copy</button>}
        </div>
        {busy && <p role="status">{goal ? "Fetching current account values…" : "Loading saved goals…"}</p>}
        {error && <p className="field-error" role="alert">{error}</p>}
        {goal ? (
          <>
            {!busy && !view && <div className="portfolio-actions">
              <button type="button" className="back-button" onClick={() => open(goal)}>Retry</button>
              <p>Use Edit a copy to reconnect or choose different accounts.</p>
            </div>}
            {view && <>
              {view.portfolio
                ? <ResultsPreview allocation={view.reference} portfolio={view.portfolio} />
                : <p role="status">{view.reference.status !== "selected" && view.reference.reason} Edit a copy to review your answers.</p>}
              <details className="account-evidence">
                <summary>Saved answers</summary>
                <ReviewAnswers answers={view.answers} allocation={view.reference} />
              </details>
            </>}
            <button type="button" className="text-button" disabled={switching || busy} onClick={() => remove(goal)}>Delete saved goal</button>
          </>
        ) : page?.items.length ? (
          <>
            <ul className="saved-list">
              {page.items.map(item => <li key={item.id}>
                <button type="button" className="saved-goal-row" aria-labelledby={"saved-goal-" + item.id}
                  disabled={busy || switching} onClick={() => open(item)}>
                  <span className="saved-goal-name-and-date">
                    <strong id={"saved-goal-" + item.id}>{item.title}</strong>
                    <time dateTime={item.savedAt}>Saved {new Date(item.savedAt).toLocaleString()}</time>
                  </span>
                  <span aria-hidden="true">→</span>
                </button>
              </li>)}
            </ul>
            {page.next && <button type="button" className="back-button" disabled={busy} onClick={loadMore}>Load more</button>}
          </>
        ) : page ? <p>No saved goals yet.</p>
          : !busy && <button type="button" className="back-button" onClick={loadMore}>Retry</button>}
      </div>
    </div>
  </section>;
}
