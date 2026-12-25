import { useEffect, useRef, useState } from "react";
import { dateLabel } from "./questionnaire-model";
import { ReviewAnswers } from "./questionnaire-steps";
import { ResultsPreview } from "./results-preview";
import { snaptradeRequest } from "./snaptrade-client";
import type { SavedSummary, SavedView } from "./snaptrade-contract";

type AnalysesPage = { items: SavedSummary[]; next: string | null };

export function SavedAnalyses({ close, fork, switching }: {
  close: () => void; fork: (view: SavedView) => void; switching: boolean;
}) {
  const [page, setPage] = useState<AnalysesPage | null>(null);
  const [open, setOpen] = useState<SavedView | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    snaptradeRequest<AnalysesPage>({ action: "list-analyses" }, controller.signal)
      .then(setPage)
      .catch(e => { if (!controller.signal.aborted) setError(e.message); })
      .finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, []);

  useEffect(() => { heading.current?.focus(); }, [open]);

  async function run(operation: () => Promise<void>) {
    setBusy(true);
    setError("");
    try { await operation(); }
    catch (error) { setError(error instanceof Error ? error.message : "Try again in a moment."); }
    finally { setBusy(false); }
  }

  function loadMore() {
    return run(async () => {
      const next = await snaptradeRequest<AnalysesPage>({ action: "list-analyses", after: page?.next ?? undefined });
      setPage({ items: [...(page?.items ?? []), ...next.items], next: next.next });
    });
  }

  function remove(view: SavedView) {
    if (!window.confirm("Delete “" + view.title + "” permanently?")) return;
    void run(async () => {
      await snaptradeRequest({ action: "delete-analysis", id: view.id });
      setOpen(null);
      setPage(await snaptradeRequest<AnalysesPage>({ action: "list-analyses" }));
    });
  }

  return <section className="panel saved-analyses" aria-labelledby="history-title">
    <h1 tabIndex={-1} ref={heading} id="history-title">{open?.title ?? "Saved analyses"}</h1>
    <div className="portfolio-actions">
      <button type="button" className="back-button" disabled={switching} onClick={open ? () => setOpen(null) : close}>
        {open ? "Back to saved analyses" : "Back to current goal"}
      </button>
      {open && <button type="button" className="primary-button" disabled={switching || busy}
        onClick={() => fork(open)}>Edit a copy</button>}
    </div>
    {busy && <p role="status">Loading saved analyses…</p>}
    {error && <p className="field-error" role="alert">{error}</p>}
    {open ? (
      <>
        <ResultsPreview allocation={open.reference} portfolio={open.portfolio} archived={open} />
        <details className="account-evidence">
          <summary>Saved answers</summary>
          <ReviewAnswers answers={open.answers} allocation={open.reference} />
        </details>
        <button type="button" className="text-button" disabled={switching || busy} onClick={() => remove(open)}>Delete saved analysis</button>
      </>
    ) : page ? (
      <>
        {!page.items.length && <p>No saved analyses yet.</p>}
        <ul className="saved-list">
          {page.items.map(item => <li key={item.id}>
            <button type="button" className="text-button" disabled={busy} onClick={() => run(async () => {
              setOpen(await snaptradeRequest<SavedView>({ action: "open-analysis", id: item.id }));
            })}>{item.title}</button>
            <span>Analysis {dateLabel(item.analysisDate)} · Saved {new Date(item.savedAt).toLocaleString()}</span>
          </li>)}
        </ul>
        {page.next && <button type="button" className="back-button" disabled={busy} onClick={loadMore}>Load more</button>}
      </>
    ) : !busy && <button type="button" className="back-button" onClick={loadMore}>Retry</button>}
  </section>;
}
