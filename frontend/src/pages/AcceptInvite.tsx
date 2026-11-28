import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import RequireAal2 from "../components/RequireAal2";
import {
  INVITE_PATH,
  INVITE_STATUS_MESSAGES,
  ORG_ERROR_MESSAGES,
  ROLE_LABELS,
  acceptInvitation,
  clearPendingInvite,
  orgErrorMessage,
  previewInvitation,
  readInviteTokenFromHash,
  readPendingInvite,
  savePendingInvite,
  type InvitePreview,
} from "../lib/organizations";

export const INVITE_SIGN_IN_INTRO =
  "You have been invited to join an organization. Sign in, or create an account, with the email address the invitation was sent to.";

const NEXT = `?next=${encodeURIComponent(INVITE_PATH)}`;

/** Statuses after which the saved token is useless and is removed. */
const FINAL = new Set(["invalid", "used", "revoked", "expired", "already_member"]);

/**
 * Landing page for invite links (/invite#t=…). The token is read from the
 * #fragment, saved briefly so it survives sign-in, and removed from the
 * address bar. Works for signed-out visitors, so it is not a ProtectedRoute.
 */
export default function AcceptInvite() {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, loading } = useAuth();
  const userId = user?.id ?? null;
  const [token] = useState<string | null>(() => {
    const fromLink = readInviteTokenFromHash(location.hash);
    if (fromLink) {
      savePendingInvite(fromLink);
      return fromLink;
    }
    return readPendingInvite();
  });
  const [preview, setPreview] = useState<InvitePreview | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);

  // Take the token out of the address bar (and browser history).
  useEffect(() => {
    if (location.hash) navigate({ pathname: location.pathname, search: location.search }, { replace: true });
  }, [location.hash, location.pathname, location.search, navigate]);

  useEffect(() => {
    if (!token || !userId) return;
    let active = true;
    setPreview(null);
    setPreviewError(null);
    previewInvitation(token)
      .then((result) => {
        if (!active) return;
        if (FINAL.has(result.status)) clearPendingInvite();
        setPreview(result);
      })
      .catch((cause: unknown) => {
        if (active) setPreviewError(orgErrorMessage(cause));
      });
    return () => {
      active = false;
    };
  }, [token, userId]);

  async function handleJoin() {
    if (!token) return;
    setJoining(true);
    setJoinError(null);
    try {
      const orgId = await acceptInvitation(token);
      clearPendingInvite();
      navigate(`/organizations/${orgId}`, { replace: true });
    } catch (cause) {
      const error = orgErrorMessage(cause);
      setJoinError(error);
      setJoining(false);
    }
  }

  let body;
  if (loading) {
    body = <p role="status">Checking your invitation…</p>;
  } else if (!token) {
    body = <p className="auth-error" role="alert">{ORG_ERROR_MESSAGES.invite_invalid}</p>;
  } else if (!user) {
    body = (
      <>
        <p className="auth-intro">{INVITE_SIGN_IN_INTRO}</p>
        <p className="auth-switch">
          <Link to={`/login${NEXT}`}>Sign in</Link> · <Link to={`/signup${NEXT}`}>Create an account</Link>
        </p>
        <p>If you need to confirm your email first, come back to this page afterwards.</p>
      </>
    );
  } else if (previewError) {
    body = <p className="auth-error" role="alert">{previewError}</p>;
  } else if (!preview) {
    body = <p role="status">Checking your invitation…</p>;
  } else if (preview.status === "valid") {
    body = (
      <>
        <p>
          Join <strong>{preview.orgName}</strong> as <strong>{preview.role ? ROLE_LABELS[preview.role] : "Member"}</strong>?
        </p>
        {joinError ? <p className="auth-error" role="alert">{joinError}</p> : null}
        <RequireAal2 inline title="Verify to join">
          <button className="button-primary" type="button" disabled={joining} onClick={() => void handleJoin()}>
            {joining ? "Joining…" : "Join Organization"}
          </button>
        </RequireAal2>
      </>
    );
  } else if (preview.status === "already_member") {
    body = (
      <>
        <p className="auth-success" role="status">{INVITE_STATUS_MESSAGES.already_member}</p>
        {preview.orgId ? <p><Link to={`/organizations/${preview.orgId}`}>Open the organization</Link></p> : null}
      </>
    );
  } else {
    body = <p className="auth-error" role="alert">{INVITE_STATUS_MESSAGES[preview.status]}</p>;
  }

  return (
    <div className="auth-page">
      <section className="auth-card">
        <Link className="auth-brand" to="/">
          <span className="brand-mark" aria-hidden="true">N</span>
          <span>NoorFinance</span>
        </Link>
        <p className="eyebrow">INVITATION</p>
        <h1>Join an organization</h1>
        {body}
      </section>
    </div>
  );
}
