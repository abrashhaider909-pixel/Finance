/**
 * Phase 134: /account, where a signed-in person can delete their account. It is not part of the
 * Billing page because that page is hidden while the billing flag is off.
 */
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ContactEmail } from "../components/LegalPage";
import { useAuth } from "../context/AuthContext";
import { isBillingEnabled } from "../lib/billing";
import { clearBrowserData, deleteAccount, DELETE_ERRORS, type DeleteError } from "../lib/deleteAccount";
import { LEGAL_PATHS } from "../lib/legal";

export default function Account() {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const [typed, setTyped] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<DeleteError | null>(null);
  // State changes only after a render; this also stops a second click before that.
  const busy = useRef(false);
  const closed = useRef(false);
  const onClosed = useRef<() => void>();
  useEffect(() => {
    closed.current = false;
    return () => {
      closed.current = true;
      onClosed.current?.();
    };
  }, []);
  const email = user?.email ?? "";
  const matches = email !== "" && typed === email;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!matches || busy.current) return;
    busy.current = true;
    setDeleting(true);
    setError(null);
    const problem = await deleteAccount(typed);
    if (problem) {
      busy.current = false;
      setDeleting(false);
      setError(problem);
      return;
    }
    // Sign out only once this page has closed: it needs a login, so signing out on it opens Login.
    navigate("/", { replace: true, state: { accountDeleted: true } });
    if (!closed.current) await new Promise<void>((resolve) => { onClosed.current = resolve; });
    try {
      await signOut();
    } catch {
      // The account is gone, so Supabase may refuse. This browser is signed out either way.
    }
    clearBrowserData();
  }

  return (
    <div className="standard-page">
      <div className="page-heading">
        <p className="eyebrow">YOUR ACCOUNT</p>
        <h1>Account</h1>
        <p><Link to="/dashboard">Back to Dashboard</Link></p>
      </div>
      <section className="saved-calculation-card" aria-labelledby="delete-account-title">
        <h2 id="delete-account-title">Delete your account</h2>
        <p>This is permanent. We cannot bring your account back.</p>
        <p><strong>What is deleted:</strong></p>
        <ul>
          <li>your login and profile;</li>
          <li>your personal Vault deals and their share links;</li>
          <li>your API keys, organization memberships and plan records;</li>
          <li>everything this site saved in this browser, including deals saved only here. Export them first if you want a copy.</li>
        </ul>
        <p>
          Deals you saved inside an organization stay with it. We also keep some payment records: see
          the <Link to={LEGAL_PATHS.privacy}>Privacy Policy</Link>.
        </p>
        <p><strong>You cannot delete your account while:</strong></p>
        <ul>
          <li>
            you have a plan. {isBillingEnabled() ? <>Cancel it under <Link to="/billing">Billing</Link></> : "Cancel it"} and
            wait until the paid period ends. If we gave you the plan directly, email <ContactEmail />.
          </li>
          <li>
            you are the only owner of an organization. Make someone else an owner, or delete it,
            under <Link to="/organizations">Organizations</Link>.
          </li>
        </ul>
        <form className="auth-form" onSubmit={(event) => void handleSubmit(event)}>
          <label>
            Type your email address ({email}) to confirm
            <input
              type="text"
              inputMode="email"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              value={typed}
              disabled={deleting}
              onChange={(event) => setTyped(event.target.value)}
            />
          </label>
          {error ? <p className="auth-error" role="alert">{DELETE_ERRORS[error]}</p> : null}
          <button className="saved-delete-button" type="submit" disabled={!matches || deleting}>
            {deleting ? "Deleting…" : "Delete my account"}
          </button>
        </form>
      </section>
    </div>
  );
}
