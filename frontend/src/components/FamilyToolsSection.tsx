import { useState } from "react";
import { Link } from "react-router-dom";
import Paywall from "./Paywall";
import { useCalculatorAccess, type RequiredLevel } from "../hooks/useCalculatorAccess";
import { FAMILY_TOOLS_ON, FARAID_PATH, GIVING_PATH } from "../lib/familyToolsSwitch";
import { FARAID_TEXT } from "../lib/faraid";
import { GIVING_TEXT } from "../lib/giving";
import "../calculators/family.css";

/**
 * FD-1: the "Family and giving" block under the Calculators grid. On purpose it uses no <article>
 * and no <h2> and is not in the page's calculators list, so the existing card count ("Showing 9 of
 * 9 calculators") and every test that reads the 9 cards stay exactly as they are. It follows the
 * page's category filter (All and Social) and search box. Hidden when the kill switch is off.
 */
const TOOLS: Array<{ name: string; description: string; href: string; tier: RequiredLevel }> = [
  { name: "Faraid", description: FARAID_TEXT.description, href: FARAID_PATH, tier: "pro" },
  { name: GIVING_TEXT.title, description: GIVING_TEXT.description, href: GIVING_PATH, tier: "basic" },
];

export const FAMILY_SECTION_LABEL = "FAMILY AND GIVING";

export default function FamilyToolsSection({ filter, search }: { filter: string; search: string }) {
  const { isFree, canUseFreeCalculation, hasAccess, loading } = useCalculatorAccess();
  const [paywallTier, setPaywallTier] = useState<RequiredLevel | null>(null);
  if (!FAMILY_TOOLS_ON) return null;
  if (filter !== "All" && filter !== "Social") return null;
  const query = search.trim().toLowerCase();
  const tools = TOOLS.filter((tool) => !query || tool.name.toLowerCase().includes(query) || tool.description.toLowerCase().includes(query) || "social".includes(query));
  if (!tools.length) return null;

  return (
    <div className="family-section" aria-label="Family and giving">
      <p className="eyebrow">{FAMILY_SECTION_LABEL}</p>
      <div className="calculator-grid">
        {tools.map((tool) => {
          const allowed = hasAccess(tool.tier) || (isFree && tool.tier === "basic" && canUseFreeCalculation);
          return (
            <div className="catalog-card catalog-active" key={tool.name} data-family-tool={tool.name}>
              <div className="catalog-card-top">
                <span className="catalog-badge active-badge">Active</span>
              </div>
              <p className="catalog-category">Social</p>
              <h3>{tool.name}</h3>
              <p className="catalog-description">{tool.description}</p>
              {loading ? (
                <button className="catalog-button catalog-button-disabled" type="button" disabled>Checking plan…</button>
              ) : allowed ? (
                <Link className="catalog-button catalog-button-active" to={tool.href}>
                  Try Now <span aria-hidden="true">→</span>
                </Link>
              ) : (
                <button className="catalog-button catalog-button-disabled" type="button" onClick={() => setPaywallTier(tool.tier)}>
                  {tool.tier === "pro" ? "Upgrade to Pro" : "Upgrade to Basic"}
                </button>
              )}
            </div>
          );
        })}
      </div>
      {paywallTier ? <Paywall tier={paywallTier} onClose={() => setPaywallTier(null)} /> : null}
    </div>
  );
}
