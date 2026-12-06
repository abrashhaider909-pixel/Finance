import { useState, type KeyboardEvent } from "react";
import { RISK_LAB_FLOATING, RISK_LAB_SCREEN } from "../lib/glossary";
import FloatingRentRisk from "./FloatingRentRisk";
import SukukRateRisk from "./SukukRateRisk";
// QUANT-1E: the third tab, Asset value.
import AssetValue from "./AssetValue";
import { RISK_LAB_ASSET } from "../lib/glossary";

/**
 * QUANT-1A: the Risk Lab page (/calculators/risk-lab), lazy-loaded from App.tsx, with the Sukuk
 * rate risk tab.
 * QUANT-NAV: its main address is now /risk-lab (top navigation); /calculators/risk-lab redirects.
 * QUANT-1C: a second tab, Floating rent risk. It is mounted the first time it is opened and then
 * kept (hidden when not selected), so each tab keeps its inputs and its last run.
 * QUANT-1E: a third tab, Asset value (built the same way: mounted when first opened, then kept).
 */
type TabId = "sukuk" | "floating" | "asset";

const TABS: Array<{ id: TabId; label: string }> = [
  { id: "sukuk", label: RISK_LAB_SCREEN.tabs.sukuk },
  { id: "floating", label: RISK_LAB_FLOATING.tab },
  { id: "asset", label: RISK_LAB_ASSET.tab },
];

export default function RiskLab() {
  const [tab, setTab] = useState<TabId>("sukuk");
  const [opened, setOpened] = useState<ReadonlySet<TabId>>(() => new Set<TabId>(["sukuk"]));

  function choose(id: TabId) {
    setTab(id);
    setOpened((current) => (current.has(id) ? current : new Set([...current, id])));
  }

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    const index = TABS.findIndex((item) => item.id === tab);
    const next = TABS[(index + (event.key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length];
    choose(next.id);
    document.getElementById(`risk-tab-${next.id}`)?.focus();
  }

  return (
    <div className="risk-lab">
      <div className="risk-tabs" role="tablist" aria-label={RISK_LAB_SCREEN.tabs.label}>
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            id={`risk-tab-${item.id}`}
            aria-selected={tab === item.id ? "true" : "false"}
            aria-controls={`risk-panel-${item.id}`}
            tabIndex={tab === item.id ? 0 : -1}
            className={tab === item.id ? "is-on" : undefined}
            onClick={() => choose(item.id)}
            onKeyDown={onKeyDown}
          >
            {item.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id="risk-panel-sukuk" aria-labelledby="risk-tab-sukuk" hidden={tab !== "sukuk"}>
        <SukukRateRisk />
      </div>
      <div role="tabpanel" id="risk-panel-floating" aria-labelledby="risk-tab-floating" hidden={tab !== "floating"}>
        {opened.has("floating") ? <FloatingRentRisk /> : null}
      </div>
      <div role="tabpanel" id="risk-panel-asset" aria-labelledby="risk-tab-asset" hidden={tab !== "asset"}>
        {opened.has("asset") ? <AssetValue /> : null}
      </div>
    </div>
  );
}
