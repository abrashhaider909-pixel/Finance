import { useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { readAuthRedirectParams } from "../lib/authRedirect";
import { INVITE_PATH, hasPendingInvite } from "../lib/organizations";

export const CONTINUE_TO_INVITE = "Continue to your invitation";

export const CONFIRM_LINK_INVALID =
  "This confirmation link is invalid or has expired. Sign in to check your account, or sign up again to get a new link.";
export const CONFIRM_ONE_OF_TWO =
  "Link accepted. To finish changing your email, also open the confirmation link sent to your other email address.";
export const CONFIRM_DONE = "Your email address is confirmed.";
export const CONFIRM_SIGN_IN = "If you just confirmed your email, sign in to continue.";

/**
 * Landing page for sign-up and email-change confirmation links. Supabase's
 * own text in the URL is never shown; only fixed messages are.
 */
export default function AuthConfirmed() {
  const { user, loading } = useAuth();
  const [params] = useState(() => readAuthRedirectParams());
  // Someone who opened an invite link before signing up is sent back to it.
  const [pendingInvite] = useState(() => hasPendingInvite());
  const inviteLink = user ? INVITE_PATH : `/login?next=${encodeURIComponent(INVITE_PATH)}`;

  if (!params.hasError && loading) return <div className="auth-loading" role="status">Checking your link…</div>;

  let body;
  if (params.hasError) {
    body = (
      <>
        <p className="auth-error" role="alert">{CONFIRM_LINK_INVALID}</p>
        <p className="auth-switch"><Link to="/login">Sign in</Link> · <Link to="/signup">Sign up</Link></p>
      </>
    );
  } else if (params.hasMessage) {
    body = <p className="auth-success" role="status">{CONFIRM_ONE_OF_TWO}</p>;
  } else if (user) {
    body = (
      <>
        <p className="auth-success" role="status">{CONFIRM_DONE}</p>
        <p className="auth-switch"><Link to="/dashboard">Go to your dashboard</Link></p>
      </>
    );
  } else {
    body = (
      <>
        <p className="auth-intro">{CONFIRM_SIGN_IN}</p>
        <p className="auth-switch"><Link to="/login">Sign in</Link></p>
      </>
    );
  }

  return (
    <div className="auth-page">
      <section className="auth-card">
        <Link className="auth-brand" to="/">
          <span className="brand-mark" aria-hidden="true">N</span>
          <span>NoorFinance</span>
        </Link>
        <p className="eyebrow">EMAIL CONFIRMATION</p>
        <h1>Confirm your email</h1>
        {body}
        {pendingInvite && !params.hasError ? (
          <p className="auth-switch"><Link to={inviteLink}>{CONTINUE_TO_INVITE}</Link></p>
        ) : null}
      </section>
    </div>
  );
}
