import { useState } from "react";
import { Link } from "react-router-dom";
import Paywall from "./Paywall";
import { useCalculatorAccess } from "../hooks/useCalculatorAccess";
import { HOME_COMPARE_TEXT } from "../lib/homeCompare";
import { HOME_COMPARE_ON, HOME_COMPARE_PATH } from "../lib/homeCompareSwitch";
import "../calculators/HomeCompareCalculator.css";

/**
 * GROUP-3 Stage 1: the "Compare" block under the Calculators grid. Like the Family and giving block it
 * uses no <article> and no <h2> and is not in the page's list, so the 9 cards and "Showing 9 of 9
 * calculators" stay exactly as before. It shows under All and Debt and follows the search box.
 */
export const COMPARE_SECTION_LABEL = "COMPARE";
const NAME = "Islamic and conventional home finance";

export default function CompareToolsSection({ filter, search }: { filter: string; search: string }) {
  const { isFree, canUseFreeCalculation, hasAccess, loading } = useCalculatorAccess();
  const [paywall, setPaywall] = useState(false);
  if (!HOME_COMPARE_ON) return null;
  if (filter !== "All" && filter !== "Debt") return null;
  const query = search.trim().toLowerCase();
  if (query && !NAME.toLowerCase().includes(query) && !HOME_COMPARE_TEXT.card.toLowerCase().includes(query) && !"debt".includes(query)) return null;
  const allowed = hasAccess("basic") || (isFree && canUseFreeCalculation);

  return (
    <div className="compare-section" aria-label="Compare">
      <p className="eyebrow">{COMPARE_SECTION_LABEL}</p>
      <div className="calculator-grid">
        <div className="catalog-card catalog-active">
          <div className="catalog-card-top">
            <span className="catalog-badge active-badge">Active</span>
          </div>
          <p className="catalog-category">Debt</p>
          <h3>{NAME}</h3>
          <p className="catalog-description">{HOME_COMPARE_TEXT.card}</p>
          {loading ? (
            <button className="catalog-button catalog-button-disabled" type="button" disabled>Checking plan…</button>
          ) : allowed ? (
            <Link className="catalog-button catalog-button-active" to={HOME_COMPARE_PATH}>
              Try Now <span aria-hidden="true">→</span>
            </Link>
          ) : (
            <button className="catalog-button catalog-button-disabled" type="button" onClick={() => setPaywall(true)}>Upgrade to Basic</button>
          )}
        </div>
      </div>
      {paywall ? <Paywall tier="basic" onClose={() => setPaywall(false)} /> : null}
    </div>
  );
}
