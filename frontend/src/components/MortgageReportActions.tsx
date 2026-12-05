import { useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { useVault } from "../features/phase18/hooks/useVault";
import { MORTGAGE_REPORT_SCREEN } from "../lib/glossary";

type Props = {
  inputs: Record<string, unknown>;
  /** The same results as the normal save, with the `comparison` key added last. */
  results: Record<string, unknown>;
  disabled?: boolean;
  /** Builds and downloads the PDF comparison report. */
  onDownload: () => Promise<void>;
};

const WORDS = MORTGAGE_REPORT_SCREEN;

/**
 * Phase 145C, Compare all view only: "Download PDF report" and "Save comparison". The save uses
 * the same Vault save, sign-in handling and plan rule as "Save to Dashboard"; it is the only way
 * the `comparison` key is saved.
 */
export default function MortgageReportActions({ inputs, results, disabled = false, onDownload }: Props) {
  const { user, loading: authLoading } = useAuth();
  const { saveDeal, mode, scope, scopeLabel, loading: vaultLoading } = useVault();
  const [saving, setSaving] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleDownload() {
    setDownloading(true);
    setMessage(null);
    setError(null);
    try {
      await onDownload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : WORDS.downloadError);
    } finally {
      setDownloading(false);
    }
  }

  async function handleSave() {
    setSaving(true);
    setMessage(null);
    setError(null);
    try {
      await saveDeal("Islamic Mortgage", inputs, results);
      setMessage(mode === "cloud" ? WORDS.savedCloud(scopeLabel(scope)) : WORDS.saved);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : WORDS.saveError);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="panel mortgage-report-actions" aria-label={WORDS.title}>
      <div className="mortgage-report-buttons">
        <button className="button-secondary mortgage-report-download" type="button" onClick={() => void handleDownload()} disabled={disabled || downloading}>
          {downloading ? WORDS.preparing : WORDS.download}
        </button>
        {user ? (
          <button className="button-secondary mortgage-report-save" type="button" onClick={() => void handleSave()} disabled={disabled || saving || authLoading || vaultLoading}>
            {saving ? WORDS.saving : WORDS.save}
          </button>
        ) : (
          <Link className="button-secondary mortgage-report-save" to="/login">{WORDS.login}</Link>
        )}
      </div>
      {message ? <span className="save-success mortgage-report-message" role="status">{message}</span> : null}
      {error ? <span className="page-error save-error mortgage-report-error" role="alert">{error}</span> : null}
      <p className="calculator-assumption mortgage-report-note">{WORDS.note}</p>
    </section>
  );
}
