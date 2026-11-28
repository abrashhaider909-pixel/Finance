import { Link, Navigate, useLocation } from "react-router-dom";
import type { ReactNode } from "react";
import { useAuth } from "../context/AuthContext";
import { verifyPathFor } from "../lib/mfa";

/**
 * Asks for an authenticator code before showing sensitive content, but only to
 * a signed-in person who has a verified authenticator and has not entered a
 * code this session. Signed-out people and people without MFA see the content
 * exactly as before. Use `inline` inside a page to replace one card instead of
 * redirecting the whole page.
 */
export default function RequireAal2({
  children,
  inline = false,
  title,
}: {
  children: ReactNode;
  inline?: boolean;
  title?: string;
}) {
  const { user, loading, aalChecking, mfaRequired } = useAuth();
  const location = useLocation();

  if (loading || (user && aalChecking)) {
    return inline ? null : <div className="auth-loading" role="status">Checking your session…</div>;
  }
  if (!user || !mfaRequired) return children;

  const verifyPath = verifyPathFor(`${location.pathname}${location.search}`);
  if (!inline) return <Navigate to={verifyPath} replace />;
  return (
    <section className="saved-calculation-card" aria-label={title ?? "Verification needed"} style={{ marginBottom: 20 }}>
      {title ? <h2>{title}</h2> : null}
      <p>Enter a code from your authenticator app to change this.</p>
      <Link className="button-primary" to={verifyPath}>Verify it’s you</Link>
    </section>
  );
}
