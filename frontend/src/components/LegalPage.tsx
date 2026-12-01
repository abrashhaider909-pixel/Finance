import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { LEGAL, LEGAL_DISCLAIMER, LEGAL_PATHS } from "../lib/legal";

type LegalPageProps = {
  title: string;
  intro: string;
  /** Show the "important" disclaimer box at the top. */
  showDisclaimer?: boolean;
  children: ReactNode;
};

/** Shared layout for the Terms, Privacy and Refund pages (Phase 133). Public: no login needed. */
export default function LegalPage({ title, intro, showDisclaimer = false, children }: LegalPageProps) {
  return (
    <div className="standard-page legal-page">
      <header className="page-heading">
        <p className="eyebrow">LEGAL</p>
        <h1>{title}</h1>
        <p className="legal-updated">Last updated: {LEGAL.lastUpdated}</p>
        <p>{intro}</p>
      </header>
      {showDisclaimer ? (
        <aside className="legal-disclaimer" aria-label="Important disclaimer">
          <strong>Important: what this is.</strong> {LEGAL_DISCLAIMER}
        </aside>
      ) : null}
      <div className="legal-body">{children}</div>
      <nav className="legal-related" aria-label="Legal pages">
        <Link to={LEGAL_PATHS.terms}>Terms of Service</Link>
        <Link to={LEGAL_PATHS.privacy}>Privacy Policy</Link>
        <Link to={LEGAL_PATHS.refunds}>Refund Policy</Link>
      </nav>
    </div>
  );
}

/** A short section with a heading. */
export function LegalSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="legal-section">
      <h2>{title}</h2>
      {children}
    </section>
  );
}

/** The contact email as a mailto link. */
export function ContactEmail() {
  return <a href={`mailto:${LEGAL.contactEmail}`}>{LEGAL.contactEmail}</a>;
}
