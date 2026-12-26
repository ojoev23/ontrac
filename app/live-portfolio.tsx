import { useEffect, useState } from "react";
import { termsUrl, termsVersion } from "./snaptrade-terms";
import type { AllocationResult } from "./allocation";
import { goals, localDate, type Draft, type QuestionStep } from "./questionnaire-model";
import { ResultsPreview } from "./results-preview";
import type { Change } from "./exposure";
import { snaptradeRequest, SnapTradeRequestError } from "./snaptrade-client";
import type { AccountView, PortfolioView, SavedSummary, SessionView, StoredDraft } from "./snaptrade-contract";

const signInMessage = {
  denied: "SnapTrade access was canceled. Your answers are still here.",
  error: "SnapTrade sign-in did not finish. Try connecting again.",
};

type LiveSession = Exclude<SessionView, { status: "sample" }>;

function referenceChange(before: AllocationResult | null, after: AllocationResult) {
  if (!before) return null;
  if (before.status === "selected" && after.status === "selected") {
    if (before.model_id === after.model_id) return "The reference mix stayed the same.";
    return "The stock reference changed from " + before.weights.stocks + "% to " + after.weights.stocks + "%.";
  }
  if (before.status === "selected") return "This version shows holdings only. Review the reason below.";
  return after.status === "selected" ? "This version now has a reference mix." : null;
}

function SaveGoal({ portfolio, goal }: { portfolio: PortfolioView; goal: Draft["answers"] }) {
  const [title, setTitle] = useState(goal.goal_name?.trim() || (goal.goal_type ? goals[goal.goal_type].label : ""));
  const [requestId, setRequestId] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<SavedSummary | null>(null);
  const [error, setError] = useState("");
  async function save() {
    if (!title.trim() || busy) return;
    setBusy(true);
    setError("");
    const key = requestId ?? crypto.randomUUID();
    setRequestId(key);
    try {
      setSaved(await snaptradeRequest<SavedSummary>({
        action: "save-goal", draftId: portfolio.draft.id, revision: portfolio.draft.revision, title, requestId: key,
      }));
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not save this goal.");
    } finally {
      setBusy(false);
    }
  }
  return <section className="preview-detail" aria-labelledby="save-heading">
    <h2 id="save-heading">Save this goal</h2>
    <p>We save your answers and account selection. Open the goal to fetch updated values.</p>
    {saved ? <p role="status">Saved “{saved.title}”. Open Saved goals to find it again.</p> : <>
      <label htmlFor="saved-goal-name">Saved goal name</label>
      <div className="portfolio-actions">
        <input className="saved-goal-name" id="saved-goal-name" maxLength={100} value={title} disabled={busy}
          onChange={event => { setTitle(event.target.value); setRequestId(undefined); }}
          onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); void save(); } }} />
        <button type="button" className="primary-button" disabled={busy || !title.trim()} onClick={save}>
          {busy ? "Saving…" : "Save goal"}
        </button>
      </div>
      {error && <p className="field-error" role="alert">{error}</p>}
    </>}
  </section>;
}

export function LivePortfolio({ session, draft, allocation, edit, updateSession, callbackNotice, previousReference, onCompared }: {
  session: LiveSession;
  draft: Draft;
  allocation: AllocationResult;
  edit: (step: QuestionStep) => void;
  updateSession: (session: SessionView) => void;
  callbackNotice: keyof typeof signInMessage | null;
  previousReference: AllocationResult | null;
  onCompared: (result: AllocationResult) => void;
}) {
  const [accepted, setAccepted] = useState(false);
  const [accounts, setAccounts] = useState<AccountView[] | null>(null);
  const [selected, setSelected] = useState<string[]>(session.draft?.selectedAccountIds ?? []);
  const [portfolio, setPortfolio] = useState<PortfolioView | null>(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(callbackNotice ? signInMessage[callbackNotice] : null);

  function handleError(error: unknown) {
    setError(error instanceof Error ? error.message : "Try again in a moment.");
    if (error instanceof SnapTradeRequestError && error.status === 401 && session.draft) {
      setAccounts(null);
      setPortfolio(null);
      updateSession({ status: "reauthorize", draft: session.draft });
    }
  }

  function receiveAccounts(list: AccountView[]) {
    setAccounts(list);
    setSelected((ids) => ids.filter((id) => list.some((account) => account.id === id)));
  }

  useEffect(() => {
    if (session.status !== "connected") return;
    const request = new AbortController();
    setBusy("Loading accounts…");
    snaptradeRequest<{ accounts: AccountView[] }>({ action: "accounts" }, request.signal)
      .then(({ accounts }) => { if (!request.signal.aborted) receiveAccounts(accounts); })
      .catch((error) => { if (!request.signal.aborted) handleError(error); })
      .finally(() => { if (!request.signal.aborted) setBusy(null); });
    return () => request.abort();
    // Reload the list when the authorization state changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.status]);

  async function run(label: string, action: () => Promise<void>) {
    if (busy) return;
    setError(null);
    setBusy(label);
    try { await action(); } catch (error) { handleError(error); }
    finally { setBusy(null); }
  }

  function connect() {
    return run("Opening SnapTrade…", async () => {
      const { url } = await snaptradeRequest<{ url: string }>({ action: "connect", draft, accepted, termsVersion });
      window.location.assign(url);
    });
  }

  function refresh() {
    return run("Refreshing accounts…", async () => {
      setPortfolio(null);
      const { accounts } = await snaptradeRequest<{ accounts: AccountView[] }>({ action: "accounts" });
      receiveAccounts(accounts);
    });
  }

  function compare(change?: Change) {
    const saved = session.draft;
    if (!saved || selected.length === 0) return;
    return run(change ? "Updating comparison…" : "Loading selected holdings and cash…", async () => {
      setNotice("");
      if (!change) setPortfolio(null);
      const next = await snaptradeRequest<PortfolioView>({
        action: "compare", draftId: saved.id, revision: saved.revision, accountIds: selected, analysisDate: localDate(), change,
      });
      updateSession({ status: "connected", draft: next.draft });
      setPortfolio(next);
      onCompared(next.reference ?? allocation);
      if (change) setNotice(change.correction ? "Correction saved. Comparison updated." : "Imported classification restored.");
    });
  }

  function disconnect() {
    return run("Disconnecting…", async () => {
      const next = await snaptradeRequest<SessionView>({ action: "disconnect" });
      setPortfolio(null);
      setAccounts(null);
      setSelected([]);
      updateSession(next);
    });
  }

  function signOut() {
    return run("Signing out…", async () => {
      await snaptradeRequest({ action: "sign-out" });
      window.location.replace("/");
    });
  }

  if (session.status !== "connected") {
    return (
      <section className="preview-detail">
        <h2>{session.status === "reauthorize" ? "Reconnect SnapTrade" : "Connect SnapTrade"}</h2>
        <p>SnapTrade connects your brokerage accounts with read-only access. Ontrac saves your answers,
          account details, selections, corrections, consent and encrypted access tokens. Holdings, prices and
          balances are used for the comparison and are never saved by Ontrac.</p>
        <p>We send public instrument identifiers to TickerInside for classifications.</p>
        <label className="checkbox-label">
          <input type="checkbox" checked={accepted} disabled={!!busy} onChange={event => setAccepted(event.target.checked)} />
          <span>I agree to the <a href={termsUrl} target="_blank" rel="noreferrer">SnapTrade End User Terms and Conditions</a>.</span>
        </label>
        {error && <p className="field-error" role="alert">{error}</p>}
        <div className="portfolio-actions">
          <button type="button" className="primary-button" disabled={!!busy || !accepted} onClick={connect}>
            {busy || "Agree and Continue"}
          </button>
          {session.draft && <button type="button" className="text-button" disabled={!!busy} onClick={signOut}>Sign out</button>}
        </div>
      </section>
    );
  }

  return (
    <div className="preview">
      <section className="preview-detail" aria-labelledby="account-selection">
        <h2 id="account-selection">Choose accounts</h2>
        <p>Each account you include counts in full.</p>
        {accounts?.length === 0 && <p>No connected accounts. Add a brokerage in SnapTrade Personal, then refresh.</p>}
        {accounts && accounts.length > 0 && (
          <fieldset className="account-list" disabled={!!busy}>
            <legend className="sr-only">Connected accounts</legend>
            {accounts.map((account) => (
              <label key={account.id} className="choice">
                <input type="checkbox" checked={selected.includes(account.id)} onChange={(event) => {
                  const checked = event.target.checked;
                  setPortfolio(null);
                  setSelected((items) => checked ? [...items, account.id] : items.filter((id) => id !== account.id));
                }} />
                <span>
                  <span className="choice-label">{account.name}</span>
                  <span className="choice-description">
                    {[account.institution, account.type, account.currency,
                      account.connection === "disabled" ? "Disabled · cached data" : account.connection === "unknown" ? "Connection status unknown" : null
                    ].filter(Boolean).join(" · ")}
                  </span>
                </span>
              </label>
            ))}
          </fieldset>
        )}
        {error && <p className="field-error" role="alert">{error}</p>}
        {busy && <p className="field-hint" role="status">{busy}</p>}
        <div className="portfolio-actions">
          <button type="button" className="primary-button" onClick={() => compare()} disabled={!!busy || !accounts || selected.length === 0}>
            {allocation.status === "selected" ? "Compare selected accounts" : "Show selected holdings"}
          </button>
          <button type="button" className="back-button" onClick={refresh} disabled={!!busy}>Refresh accounts</button>
          <a className="text-button" href="https://dashboard.snaptrade.com/" target="_blank" rel="noreferrer">Manage in SnapTrade ↗</a>
        </div>
      </section>
      {portfolio && <fieldset disabled={!!busy} className="panel-content">
        {notice && <p role="status">{notice}</p>}
        {previousReference && <p role="status">{referenceChange(previousReference, portfolio.reference ?? allocation)}</p>}
        <ResultsPreview allocation={portfolio.reference ?? allocation} edit={edit} portfolio={portfolio} saveClassification={compare} />
        <SaveGoal key={portfolio.draft.id + ":" + portfolio.draft.revision} portfolio={portfolio} goal={draft.answers} />
      </fieldset>}
      <div className="portfolio-actions">
        <button type="button" className="text-button" onClick={disconnect} disabled={!!busy}>Disconnect SnapTrade</button>
        <button type="button" className="text-button" onClick={signOut} disabled={!!busy}>Sign out</button>
      </div>
    </div>
  );
}
