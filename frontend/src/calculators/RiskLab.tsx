import { RISK_LAB_SCREEN } from "../lib/glossary";
import SukukRateRisk from "./SukukRateRisk";

/**
 * QUANT-1A: the Risk Lab page (/calculators/risk-lab), lazy-loaded from App.tsx.
 * Only the Sukuk rate risk tab exists for now; later stages add more tabs here.
 */
export default function RiskLab() {
  return (
    <div className="risk-lab">
      <div className="risk-tabs" role="tablist" aria-label={RISK_LAB_SCREEN.tabs.label}>
        <button type="button" role="tab" id="risk-tab-sukuk" aria-selected="true" aria-controls="risk-panel-sukuk" className="is-on">
          {RISK_LAB_SCREEN.tabs.sukuk}
        </button>
      </div>
      <div role="tabpanel" id="risk-panel-sukuk" aria-labelledby="risk-tab-sukuk">
        <SukukRateRisk />
      </div>
    </div>
  );
}
