import { useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { useVault } from "../features/phase18/hooks/useVault";

type Props = {
  calculatorType: string;
  inputs: Record<string, unknown>;
  results: Record<string, unknown>;
  disabled?: boolean;
  /** Builds and downloads the PDF report. */
  onExportPdf: () => Promise<void>;
  /** Shows an Export CSV button next to Export PDF, enabled under the same conditions. */
  onExportCsv?: () => void;
  /** Shows an Export Excel button next to Export CSV, enabled under the same conditions. */
  onExportXlsx?: () => Promise<void>;
};

export default function SaveCalculationButton({ calculatorType, inputs, results, disabled = false, onExportPdf, onExportCsv, onExportXlsx }: Props) {
  const { user, loading: authLoading } = useAuth();
  // One Save: "Save to Dashboard" goes into the same Vault as "Save to Vault" (Phase 117).
  const { saveDeal, mode, scope, scopeLabel, loading: vaultLoading } = useVault();
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportingXlsx, setExportingXlsx] = useState(false);

  async function handleExportPdf() {
    setExporting(true);
    setMessage(null);
    setError(null);
    try {
      await onExportPdf();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to export this calculation as a PDF.");
    } finally {
      setExporting(false);
    }
  }

  function handleExportCsv() {
    if (!onExportCsv) return;
    setMessage(null);
    setError(null);
    try {
      onExportCsv();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to export this calculation as a CSV.");
    }
  }

  async function handleExportXlsx() {
    if (!onExportXlsx) return;
    setExportingXlsx(true);
    setMessage(null);
    setError(null);
    try {
      await onExportXlsx();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to export this calculation as an Excel file.");
    } finally {
      setExportingXlsx(false);
    }
  }

  async function handleSave() {
    setSaving(true);
    setMessage(null);
    setError(null);
    try {
      await saveDeal(calculatorType, inputs, results);
      setMessage(mode === "cloud" ? `Saved to your vault (${scopeLabel(scope)}).` : "Saved!");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to save this calculation.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="save-calculation-control">
      {user ? (
        <button
          className="button-primary save-calculation-button"
          type="button"
          onClick={handleSave}
          disabled={disabled || saving || authLoading || vaultLoading}
        >
          {saving ? "Saving…" : "Save to Dashboard"}
        </button>
      ) : (
        <Link className="button-primary save-calculation-button" to="/login">
          {authLoading ? "Checking session…" : "Login to Save"}
        </Link>
      )}
      <button className="button-secondary save-calculation-button pdf-export-button" type="button" onClick={() => void handleExportPdf()} disabled={disabled || exporting}>
        {exporting ? "Preparing PDF…" : "Export PDF"}
      </button>
      {onExportCsv ? (
        <button className="button-secondary save-calculation-button pdf-export-button" type="button" onClick={handleExportCsv} disabled={disabled || exporting}>
          Export CSV
        </button>
      ) : null}
      {onExportXlsx ? (
        <button className="button-secondary save-calculation-button pdf-export-button" type="button" onClick={() => void handleExportXlsx()} disabled={disabled || exporting || exportingXlsx}>
          {exportingXlsx ? "Preparing…" : "Export Excel"}
        </button>
      ) : null}
      {message ? <span className="save-success" role="status">{message}</span> : null}
      {error ? <span className="page-error save-error" role="alert">{error}</span> : null}
    </div>
  );
}
