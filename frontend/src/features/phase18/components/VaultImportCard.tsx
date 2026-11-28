import { useEffect, useState } from "react";
import {
  DEALS_STORAGE_KEY,
  VAULT_BACKUP_STORAGE_KEY,
  readLocalDealsRaw,
} from "../hooks/localVault";
import { importFullySucceeded, importLocalDeals, PERSONAL_DEAL_LIMIT, type ImportSummary } from "../../../lib/vault";

export const IMPORT_TITLE = "Import my saved deals to the cloud";
export const IMPORT_CONFIRM =
  "Copy the deals saved in this browser into your Personal vault in the cloud? Deals already imported are skipped. Nothing is deleted from this browser.";
export const CLEAR_LOCAL_CONFIRM =
  "Remove the deals saved in this browser? They are all in your cloud vault now. This cannot be undone.";
/** At most this many failures are listed; the rest are counted. */
const FAILURES_SHOWN = 20;

function countLocal(): { count: number; error: string | null } {
  const { items, error } = readLocalDealsRaw();
  return { count: items.length, error };
}

/**
 * For a signed-in person whose browser still holds deals from the browser-only
 * Vault. Imports them (in batches, idempotent: the local id becomes client_id)
 * into the Personal vault and reports imported / skipped / failed. Local data is
 * never deleted automatically: after a fully successful import a separate,
 * confirmed button removes the local copy.
 */
export default function VaultImportCard({ onImported }: { onImported: () => void }) {
  const [local, setLocal] = useState(countLocal);
  const [busy, setBusy] = useState(false);
  const [summary, setSummary] = useState<ImportSummary | null>(null);
  const [cleared, setCleared] = useState(false);
  const [clearError, setClearError] = useState<string | null>(null);

  useEffect(() => {
    const refresh = () => setLocal(countLocal());
    window.addEventListener("storage", refresh);
    window.addEventListener("noorfinance:vault-updated", refresh);
    return () => {
      window.removeEventListener("storage", refresh);
      window.removeEventListener("noorfinance:vault-updated", refresh);
    };
  }, []);

  if (cleared) {
    return (
      <section className="saved-calculation-card" aria-label={IMPORT_TITLE} style={{ marginBottom: 20 }}>
        <p role="status">The local copy was removed. Your deals are in your cloud vault.</p>
      </section>
    );
  }
  if (!local.count && !summary) return null;

  async function runImport() {
    if (!window.confirm(IMPORT_CONFIRM)) return;
    setBusy(true);
    setSummary(null);
    setClearError(null);
    try {
      const { items } = readLocalDealsRaw();
      const result = await importLocalDeals(items);
      setSummary(result);
      if (result.imported > 0) onImported();
    } finally {
      setBusy(false);
    }
  }

  function clearLocalCopy() {
    if (!window.confirm(CLEAR_LOCAL_CONFIRM)) return;
    setClearError(null);
    try {
      // Only the deals and their backup. The compare list and everything else stay.
      window.localStorage.removeItem(DEALS_STORAGE_KEY);
      window.localStorage.removeItem(VAULT_BACKUP_STORAGE_KEY);
      window.dispatchEvent(new Event("noorfinance:vault-updated"));
      setCleared(true);
    } catch {
      setClearError("This browser did not allow removing the local copy.");
    }
  }

  const fullySucceeded = summary !== null && importFullySucceeded(summary);

  return (
    <section className="saved-calculation-card" aria-labelledby="vault-import-title" style={{ marginBottom: 20 }}>
      <h2 id="vault-import-title">{IMPORT_TITLE}</h2>
      <p>
        {local.count} deal{local.count === 1 ? " is" : "s are"} saved only in this browser. Import them into your
        Personal vault so they are kept with your account (up to {PERSONAL_DEAL_LIMIT} personal deals). Running the
        import again never makes duplicates.
      </p>
      {local.error ? <p className="page-error" role="alert">{local.error}</p> : null}
      <button className="button-primary" type="button" onClick={() => void runImport()} disabled={busy || !local.count}>
        {busy ? "Importing…" : IMPORT_TITLE}
      </button>
      {summary ? (
        <div role="status" style={{ marginTop: 12 }}>
          <p>
            Imported {summary.imported}, skipped {summary.skipped} (already in your vault), failed {summary.failed}.
          </p>
          {summary.error ? (
            <p className="page-error">
              The import stopped: {summary.error}
              {summary.notSent ? ` ${summary.notSent} deal${summary.notSent === 1 ? " was" : "s were"} not sent; try again.` : ""}
            </p>
          ) : null}
          {summary.failures.length ? (
            <ul>
              {summary.failures.slice(0, FAILURES_SHOWN).map((failure, index) => (
                <li key={`${failure.clientId ?? "none"}-${index}`}>
                  {failure.title ?? failure.clientId ?? "A damaged entry"}: {failure.message}
                </li>
              ))}
              {summary.failures.length > FAILURES_SHOWN ? (
                <li>…and {summary.failures.length - FAILURES_SHOWN} more.</li>
              ) : null}
            </ul>
          ) : null}
          {fullySucceeded ? (
            <>
              <p>Every deal from this browser is now in your cloud vault. The local copy is still here.</p>
              {clearError ? <p className="page-error" role="alert">{clearError}</p> : null}
              <button className="button-secondary" type="button" onClick={clearLocalCopy}>
                Clear the local copy
              </button>
            </>
          ) : (
            <p>Nothing was removed from this browser.</p>
          )}
        </div>
      ) : null}
    </section>
  );
}
