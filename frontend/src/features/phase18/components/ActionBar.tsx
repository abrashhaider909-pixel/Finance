import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useVault, type VaultDeal } from "../hooks/useVault";

type Props = {
  dealType: string;
  inputs: Record<string, unknown>;
  results: Record<string, unknown>;
  vaultDealCount: number;
};

export const SHARE_COMING_SOON = "Share links are coming soon.";
export const SIGN_IN_FOR_CLOUD = "Sign in to keep your deals in the cloud.";

export default function ActionBar({ dealType, inputs, results, vaultDealCount }: Props) {
  const navigate = useNavigate();
  const vault = useVault();
  const { saveDeal, mode, scope, scopes, scopeLabel, compareKey } = vault;
  const [target, setTarget] = useState<string | null>(null);
  const [savedDeal, setSavedDeal] = useState<VaultDeal | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Where "Save to Vault" goes: my choice here, else the scope chosen in the Vault.
  const choices = scopes.filter((option) => option.canCreate);
  const into = target && choices.some((option) => option.id === target)
    ? target
    : choices.some((option) => option.id === scope) ? scope : choices[0]?.id ?? scope;

  function resetFeedback() {
    setMessage(null);
    setError(null);
  }

  async function save(): Promise<VaultDeal> {
    const deal = await saveDeal(dealType, inputs, results, mode === "cloud" ? into : undefined);
    setSavedDeal(deal);
    return deal;
  }

  async function handleSave() {
    resetFeedback();
    setSaving(true);
    try {
      await save();
      setMessage(mode === "cloud" ? `Saved to your vault (${scopeLabel(into)}).` : "Saved to your local vault.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to save this deal.");
    } finally {
      setSaving(false);
    }
  }

  async function handleCompare() {
    resetFeedback();
    setSaving(true);
    try {
      const stored = window.localStorage.getItem(compareKey);
      const parsed: unknown = stored ? JSON.parse(stored) : [];
      if (!Array.isArray(parsed) || !parsed.every((id) => typeof id === "string")) {
        throw new Error("Saved comparison data has an unexpected format.");
      }
      const compareIds = parsed as string[];
      if (savedDeal && compareIds.includes(savedDeal.id)) {
        setMessage("This deal is already in your comparison.");
        navigate(`/compare?ids=${encodeURIComponent(compareIds.join(","))}`);
        return;
      }
      if (compareIds.length >= 3) {
        setError("You can compare up to three deals. Remove one from the vault first.");
        return;
      }
      const deal = savedDeal ?? await save();
      window.localStorage.setItem(compareKey, JSON.stringify([...compareIds, deal.id]));
      setMessage("Added to comparison in your vault.");
      navigate(`/compare?ids=${encodeURIComponent([...compareIds, deal.id].join(","))}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to add this deal to comparison.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div>
      {/* Same classes as the SaveCalculationButton row above, so both rows match. */}
      <div className="save-calculation-control action-bar-buttons">
        {mode === "cloud" && choices.length > 1 ? (
          <label className="action-bar-scope">
            Save to{" "}
            <select value={into} onChange={(event) => setTarget(event.target.value)} disabled={saving}>
              {choices.map((option) => (
                <option key={option.id} value={option.id}>{option.label}</option>
              ))}
            </select>
          </label>
        ) : null}
        <button
          className="button-primary save-calculation-button"
          type="button"
          onClick={() => void handleSave()}
          disabled={saving || vault.loading}
        >
          {saving ? "Saving…" : "Save to Vault"}
        </button>
        <button
          className="button-secondary save-calculation-button pdf-export-button"
          type="button"
          disabled
          aria-describedby="share-coming-soon"
          title={SHARE_COMING_SOON}
        >
          Share Link
        </button>
        <button
          className="button-secondary save-calculation-button pdf-export-button"
          type="button"
          onClick={() => void handleCompare()}
          disabled={saving || vault.loading}
        >
          Compare
        </button>
      </div>
      <p className="action-bar-count">
        {mode === "cloud"
          ? `${vaultDealCount} deal${vaultDealCount === 1 ? "" : "s"} in your vault (${scopeLabel(scope)}).`
          : `${vaultDealCount} deal${vaultDealCount === 1 ? "" : "s"} in your local vault.`}
      </p>
      <p className="action-bar-note" id="share-coming-soon">{SHARE_COMING_SOON}</p>
      {mode === "local" ? (
        <p className="action-bar-note"><Link to="/login">{SIGN_IN_FOR_CLOUD}</Link></p>
      ) : null}
      {message ? <p role="status">{message}</p> : null}
      {error ? <p role="alert" style={{ color: "#a32020" }}>{error}</p> : null}
    </div>
  );
}
