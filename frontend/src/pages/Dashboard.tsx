import { useState } from "react";
import { Link } from "react-router-dom";
import { useAccount } from "../hooks/useAccount";
import { usePlan } from "../hooks/usePlan";
import { useVault, type VaultDeal } from "../features/phase18/hooks/useVault";
import { keyToLabel } from "../lib/glossary";
import { isBillingEnabled } from "../lib/billing";
import { planName } from "../lib/plan";
import ChangeEmailCard from "../components/ChangeEmailCard";
import RequireAal2 from "../components/RequireAal2";
import OrganizationsCard from "../components/OrganizationsCard";
import BrandingCard from "../components/BrandingCard";
import RateAlertsCard from "../components/RateAlertsCard";
import ClientsCard from "../components/ClientsCard";
import WhatsAppShareCard from "../components/WhatsAppShareCard";
import { ACCOUNT_PATH } from "../lib/deleteAccount";
import { MFA_SECURITY_PATH } from "../lib/mfa";

function formatPreview(value: unknown): string {
  if (typeof value === "number") return new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(value);
  if (typeof value === "string" || typeof value === "boolean") return String(value);
  return JSON.stringify(value);
}

function ResultsPreview({ results }: { results: Record<string, unknown> }) {
  const entries = Object.entries(results).filter(([, value]) => value === null || ["string", "number", "boolean"].includes(typeof value)).slice(0, 4);
  if (!entries.length) return <p className="saved-preview-empty">No result summary available.</p>;
  return (
    <dl className="saved-results-preview">
      {entries.map(([label, value]) => (
        <div key={label}>
          <dt>{keyToLabel(label)}</dt>
          <dd>{formatPreview(value)}</dd>
        </div>
      ))}
    </dl>
  );
}

function SavedCalculationCard({
  calculation,
  onDelete,
}: {
  calculation: VaultDeal;
  /** Absent when I may not delete this deal. */
  onDelete?: (id: string) => Promise<void>;
}) {
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleDelete() {
    if (!onDelete) return;
    setDeleting(true);
    setError(null);
    try {
      await onDelete(calculation.id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to delete this calculation.");
      setDeleting(false);
    }
  }

  return (
    <article className="saved-calculation-card">
      <div className="saved-card-heading">
        <div>
          <h2>{calculation.title}</h2>
          <span className="saved-calculator-badge">{calculation.calculator_type}</span>
        </div>
        <time dateTime={calculation.created_at}>
          {new Date(calculation.created_at).toLocaleString()}
        </time>
      </div>
      <ResultsPreview results={calculation.results ?? {}} />
      {error ? <p className="page-error" role="alert">{error}</p> : null}
      {onDelete ? (
        <button className="saved-delete-button" type="button" onClick={() => void handleDelete()} disabled={deleting}>
          {deleting ? "Deleting…" : "Delete"}
        </button>
      ) : null}
    </article>
  );
}

export default function Dashboard() {
  const { displayName } = useAccount();
  const { planId, calculatorsBasic, calculatorsPro, loading: subscriptionLoading } = usePlan();
  // The saved list and the stats both come from the Vault (Phase 117), one load.
  const { deals, error: vaultError, loading, deleteDeal, canEdit, mode, scope, scopeLabel } = useVault();
  // The plan comes from the account (public.my_plan), never from the browser.
  const proStatus = calculatorsPro ? "Pro active" : `Plan: ${planName(planId)}`;
  const calculatorAllowance = !calculatorsBasic
    ? "1 free calculation"
    : !calculatorsPro
      ? "Core calculators"
      : planId === "enterprise"
        ? "All calculators · enterprise features"
        : "All available calculators · unlimited";
  const monthlyCutoff = new Date();
  monthlyCutoff.setDate(1);
  monthlyCutoff.setHours(0, 0, 0, 0);
  const dealsThisMonth = deals.filter((deal) => new Date(deal.created_at) >= monthlyCutoff).length;
  const amountKey = /amount|cost|capital|price|face|coverage|wealth|principal|investment|project/i;
  const dealAmounts = deals
    .map((deal) => Object.entries(deal.inputs).find(([key, value]) => amountKey.test(key) && typeof value === "number"))
    .map((entry) => entry?.[1])
    .filter((value): value is number => typeof value === "number");
  const averageDealSize = dealAmounts.length
    ? new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(
        dealAmounts.reduce((sum, value) => sum + value, 0) / dealAmounts.length,
      )
    : "—";
  const calculatorCounts = new Map<string, number>();
  deals.forEach((deal) => calculatorCounts.set(deal.calculator_type, (calculatorCounts.get(deal.calculator_type) ?? 0) + 1));
  const mostUsedCalculator = [...calculatorCounts.entries()].sort((left, right) => right[1] - left[1])[0]?.[0] ?? "—";
  const folderCount = new Set(deals.flatMap((deal) => deal.tags ?? [])).size;

  function timeAgo(createdAt: string): string {
    const elapsedMinutes = Math.max(0, Math.floor((Date.now() - new Date(createdAt).getTime()) / 60_000));
    if (elapsedMinutes < 1) return "just now";
    if (elapsedMinutes < 60) return `${elapsedMinutes} min${elapsedMinutes === 1 ? "" : "s"} ago`;
    const elapsedHours = Math.floor(elapsedMinutes / 60);
    if (elapsedHours < 24) return `${elapsedHours} hour${elapsedHours === 1 ? "" : "s"} ago`;
    const elapsedDays = Math.floor(elapsedHours / 24);
    return `${elapsedDays} day${elapsedDays === 1 ? "" : "s"} ago`;
  }

  return (
    <div className="standard-page">
      <div className="page-heading">
        <p className="eyebrow">YOUR WORKSPACE</p>
        <h1>Your Dashboard</h1>
        <p>Welcome, {displayName ?? "there"}</p>
      </div>
      <RateAlertsCard deals={deals} />
      <section
        aria-label="Phase 18 workspace overview"
        style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: 14, marginBottom: 24 }}
      >
        <article className="saved-calculation-card">
          <p className="eyebrow">TOTAL DEALS</p>
          <h2>{deals.length} <span className="saved-calculator-badge">Folders · {folderCount}</span></h2>
          <Link to="/vault">Open vault</Link>
        </article>
        <article className="saved-calculation-card">
          <p className="eyebrow">PRO STATUS</p>
          <h2>{proStatus}</h2>
          <Link to="/api-keys">API keys & embed</Link>
        </article>
        <article className="saved-calculation-card">
          <p className="eyebrow">RECENT DEALS</p>
          {deals.length ? (
            <ul style={{ margin: 0, paddingLeft: 20 }}>
              {deals.slice(0, 3).map((deal) => (
                <li key={deal.id}>{deal.title}</li>
              ))}
            </ul>
          ) : <p>No recent deals</p>}
          {vaultError ? <p className="page-error" role="alert">{vaultError}</p> : null}
        </article>
      </section>
      <section className="saved-calculation-card" aria-labelledby="quick-stats-title" style={{ marginBottom: 20 }}>
        <h2 id="quick-stats-title">Quick Stats</h2>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 14 }}>
          <div><p className="eyebrow">AVERAGE DEAL SIZE</p><strong>{averageDealSize}</strong></div>
          <div><p className="eyebrow">MOST USED CALCULATOR</p><strong>{mostUsedCalculator}</strong></div>
          <div><p className="eyebrow">DEALS THIS MONTH</p><strong>{dealsThisMonth}</strong></div>
        </div>
      </section>
      <section className="saved-calculation-card" aria-labelledby="recent-activity-title" style={{ marginBottom: 20 }}>
        <h2 id="recent-activity-title">Recent Activity</h2>
        {deals.length ? (
          <ol style={{ marginBottom: 0 }}>
            {deals.slice(0, 5).map((deal) => (
              <li key={deal.id}>Saved deal “{deal.title}” · {timeAgo(deal.created_at)}</li>
            ))}
          </ol>
        ) : <p>No recent activity.</p>}
      </section>
      <section className="saved-calculation-card" aria-label="More Pro tools" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16, flexWrap: "wrap", marginBottom: 20 }}>
        <div><h2>Need API access?</h2><p>See your API access and the embed code.</p><Link to="/api-keys">Open API keys</Link></div>
        <Link className="button-primary" to="/compare">Try Comparison</Link>
      </section>
      <RequireAal2 inline title="Email address">
        <ChangeEmailCard />
      </RequireAal2>
      <section className="saved-calculation-card" aria-labelledby="security-title" style={{ marginBottom: 20 }}>
        <h2 id="security-title">Two-step sign-in</h2>
        <p>Optional. Add a code from an authenticator app to your sign-in.</p>
        <Link to={MFA_SECURITY_PATH}>Manage account security</Link>
      </section>
      <section className="saved-calculation-card" aria-labelledby="account-title" style={{ marginBottom: 20 }}>
        <h2 id="account-title">Your account</h2>
        <p>Delete your account and your data.</p>
        <Link to={ACCOUNT_PATH}>Account deletion</Link>
      </section>
      <BrandingCard />
      <ClientsCard />
      <WhatsAppShareCard />
      <OrganizationsCard />
      <section className="subscription-summary" aria-label="Subscription summary">
        <div>
          <p className="eyebrow">CURRENT PLAN</p>
          <h2>
            <span className={`subscription-plan-badge subscription-plan-${planId}`}>
              {subscriptionLoading ? "Checking…" : planName(planId)}
            </span>
          </h2>
          <p>{calculatorAllowance}</p>
          {isBillingEnabled() ? <Link to="/billing">Billing</Link> : null}
        </div>
        <div>
          {!subscriptionLoading && !calculatorsPro ? (
            <Link className="button-primary" to="/pricing">
              {planId === "basic" ? "Upgrade to Pro" : "Choose a plan"}
            </Link>
          ) : null}
        </div>
      </section>
      <h2 className="dashboard-section-title">
        Your calculations{mode === "cloud" ? ` · ${scopeLabel(scope)}` : ""}
      </h2>
      {loading ? <p className="saved-loading" role="status">Loading your saved calculations…</p> : null}
      {!loading && !vaultError && deals.length ? (
        <div className="saved-calculations-grid">
          {deals.map((deal) => (
            <SavedCalculationCard
              key={deal.id}
              calculation={deal}
              onDelete={canEdit(deal) ? deleteDeal : undefined}
            />
          ))}
        </div>
      ) : null}
      {!loading && !vaultError && !deals.length ? (
        <section className="empty-state">
          <span className="empty-mark" aria-hidden="true">↗</span>
          <h2>No saved calculations yet</h2>
          <p>Run a calculation and select “Save to Dashboard” or “Save to Vault” to keep it here.</p>
          <Link className="button-primary" to="/calculators">Explore calculators</Link>
        </section>
      ) : null}
    </div>
  );
}
