import { useEffect, useState } from "react";
import { clearVaultFromDevice, readVaultDeals } from "../features/phase18/hooks/localVault";
import { exportDealsToCSV } from "../lib/excelGenerator";

export const SIGNED_OUT_EVENT = "noorfinance:signed-out";
export const DEVICE_DEALS_NOTICE =
  "Deals saved to your account stay in your account. The deals below were saved only in this browser: they stay here until you export or clear them.";
export const CLEAR_DEALS_CONFIRM =
  "Clear all saved deals from this device? This cannot be undone. Export them first if you want to keep a copy.";

/** Call after any sign-out (manual, idle or all devices) to offer the saved-deals notice. */
export function announceSignedOut(): void {
  window.dispatchEvent(new Event(SIGNED_OUT_EVENT));
}

/**
 * After a sign-out, and only if this browser still holds deals from the
 * browser-only Vault, says so and offers to export or clear them. Deals in the
 * cloud Vault (Phase 117) belong to the account and are not mentioned or touched.
 * Nothing is removed unless they click Clear and confirm.
 */
export default function DeviceDataNotice() {
  const [count, setCount] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const show = () => {
      setError(null);
      setCount(readVaultDeals().length);
    };
    window.addEventListener(SIGNED_OUT_EVENT, show);
    return () => window.removeEventListener(SIGNED_OUT_EVENT, show);
  }, []);

  if (!count) return null;

  function exportDeals() {
    setError(null);
    try {
      exportDealsToCSV(readVaultDeals());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to export your saved deals.");
    }
  }

  function clearDeals() {
    if (!window.confirm(CLEAR_DEALS_CONFIRM)) return;
    setError(null);
    try {
      clearVaultFromDevice();
      setCount(0);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to clear your saved deals.");
    }
  }

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="device-data-title" className="paywall-backdrop">
      <section className="paywall-dialog">
        <button className="paywall-close" type="button" aria-label="Close" onClick={() => setCount(0)}>
          ×
        </button>
        <p className="eyebrow">SIGNED OUT</p>
        <h2 id="device-data-title">Some deals are saved only on this device</h2>
        <p>{DEVICE_DEALS_NOTICE}</p>
        <p>
          {count} saved deal{count === 1 ? "" : "s"} in this browser. On a shared computer, export them and then clear them.
        </p>
        {error ? <p className="auth-error" role="alert">{error}</p> : null}
        <div className="paywall-actions">
          <button className="button-primary" type="button" onClick={exportDeals}>Export my deals</button>
          <button className="button-secondary" type="button" onClick={clearDeals}>Clear saved deals on this device</button>
        </div>
      </section>
    </div>
  );
}
