import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { RISK_LAB_PAGE } from "../lib/glossary";

/**
 * QUANT-NAV: the heading of the Risk Lab, its own section of the site (top navigation, /risk-lab).
 * The same look as CalculatorLayout (same classes), but a back link to the home page and the
 * label "NoorFinance Risk Lab" instead of "All calculators" and "NoorFinance calculator".
 * CalculatorLayout itself is unchanged.
 */
export default function RiskLabLayout({ children }: { children: ReactNode }) {
  return (
    <div className="calculator-page risk-lab-page">
      <div className="calculator-page-heading">
        <Link className="back-link" to="/">{RISK_LAB_PAGE.back}</Link>
        <p className="eyebrow">{RISK_LAB_PAGE.eyebrow}</p>
        <h1>{RISK_LAB_PAGE.title}</h1>
        <p>{RISK_LAB_PAGE.description}</p>
      </div>
      {children}
    </div>
  );
}
