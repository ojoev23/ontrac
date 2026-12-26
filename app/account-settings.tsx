import { useEffect, useRef, useState } from "react";
import { clearLocalDraft } from "./questionnaire-model";
import { snaptradeRequest } from "./snaptrade-client";

function leaveAccount() {
  clearLocalDraft();
  window.location.replace("/");
}

export function AccountSettings({ draftId }: { draftId: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const messages = useRef<BroadcastChannel | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const channel = new BroadcastChannel("ontrac-account");
    messages.current = channel;
    channel.onmessage = event => {
      if (event.data === "deleted") leaveAccount();
    };
    return () => channel.close();
  }, []);

  async function remove() {
    if (!confirmed || busy) return;
    setBusy(true);
    setError("");
    try {
      await snaptradeRequest({ action: "delete-account", draftId, confirm: true });
    } catch (e) {
      setBusy(false);
      setError(e instanceof Error ? e.message : "Could not delete your account. Please retry.");
      return;
    }
    messages.current?.postMessage("deleted");
    leaveAccount();
  }

  return <>
    <button className="text-button" type="button" onClick={() => {
      setConfirmed(false);
      setError("");
      dialog.current?.showModal();
    }}>Account settings</button>
    <dialog ref={dialog} className="goal-dialog" aria-labelledby="account-title" onCancel={event => {
      if (busy) event.preventDefault();
    }}>
      <h2 id="account-title">Account settings</h2>
      <p>Deleting your Ontrac account revokes access, signs you out everywhere and permanently removes your
        goals, drafts, account details, corrections and consent records. Your SnapTrade and brokerage accounts stay open.</p>
      <label className="checkbox-label">
        <input type="checkbox" checked={confirmed} disabled={busy} onChange={e => setConfirmed(e.target.checked)} />
        I understand this cannot be undone.
      </label>
      {error && <p role="alert" className="field-error">{error}</p>}
      <div className="dialog-actions">
        <button type="button" className="back-button" disabled={busy} onClick={() => dialog.current?.close()}>Cancel</button>
        <button type="button" className="primary-button delete-account" disabled={!confirmed || busy} onClick={remove}>
          {busy ? "Deleting…" : "Delete account and all data"}
        </button>
      </div>
    </dialog>
  </>;
}
