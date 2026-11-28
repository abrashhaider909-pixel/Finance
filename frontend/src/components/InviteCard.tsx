import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  ORG_ERROR_MESSAGES,
  ROLE_DESCRIPTIONS,
  ROLE_LABELS,
  buildInviteLink,
  cleanInviteEmail,
  createInvitation,
  inviteRolesFor,
  listOpenInvitations,
  orgErrorMessage,
  revokeInvitation,
  type InviteRole,
  type OpenInvitation,
  type OrgRole,
} from "../lib/organizations";

export const INVITE_LINK_ONCE =
  "Copy this link now and send it to them yourself. It is shown only once, works once, and only for that email address.";

type CreatedLink = { link: string; email: string; expiresAt: string };

function formatDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString();
}

/**
 * Creates invite links (no email is sent) and lists open invitations.
 * The link lives only in this component's state, so it is shown once.
 */
export default function InviteCard({ orgId, myRole }: { orgId: string; myRole: OrgRole }) {
  const roles = inviteRolesFor(myRole);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<InviteRole>("member");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<CreatedLink | null>(null);
  const [copyNote, setCopyNote] = useState<string | null>(null);
  const [invitations, setInvitations] = useState<OpenInvitation[]>([]);
  const [listError, setListError] = useState<string | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setListError(null);
    try {
      setInvitations(await listOpenInvitations(orgId));
    } catch (cause) {
      setInvitations([]);
      setListError(orgErrorMessage(cause));
    }
  }, [orgId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setCreated(null);
    setCopyNote(null);
    const cleaned = cleanInviteEmail(email);
    if (!cleaned) {
      setError(ORG_ERROR_MESSAGES.invalid_email);
      return;
    }
    setCreating(true);
    try {
      const invitation = await createInvitation(orgId, cleaned, role);
      setCreated({ link: buildInviteLink(invitation.token), email: cleaned, expiresAt: invitation.expiresAt });
      setEmail("");
      await load();
    } catch (cause) {
      setError(orgErrorMessage(cause));
    } finally {
      setCreating(false);
    }
  }

  async function handleCopy() {
    if (!created) return;
    try {
      await navigator.clipboard.writeText(created.link);
      setCopyNote("Link copied.");
    } catch {
      setCopyNote("Could not copy. Select the link and copy it yourself.");
    }
  }

  async function handleRevoke(invitationId: string) {
    setRevokingId(invitationId);
    setListError(null);
    try {
      await revokeInvitation(invitationId);
      await load();
    } catch (cause) {
      setListError(orgErrorMessage(cause));
    } finally {
      setRevokingId(null);
    }
  }

  if (!roles.length) return null;

  return (
    <section className="saved-calculation-card" aria-labelledby="invite-title" style={{ marginBottom: 20 }}>
      <h2 id="invite-title">Invite a colleague</h2>
      <p>We make a link for you to send. No email is sent.</p>
      {error ? <p className="auth-error" role="alert">{error}</p> : null}

      {created ? (
        <div className="auth-success" role="status" style={{ marginBottom: 12 }}>
          <p>Invite link for <strong>{created.email}</strong> (expires {formatDate(created.expiresAt)}).</p>
          <p>{INVITE_LINK_ONCE}</p>
          <input
            type="text"
            readOnly
            aria-label="Invite link"
            value={created.link}
            onFocus={(event) => event.target.select()}
            style={{ width: "100%" }}
          />
          <p style={{ marginTop: 8 }}>
            <button className="button-primary" type="button" onClick={() => void handleCopy()}>Copy link</button>{" "}
            <button type="button" onClick={() => { setCreated(null); setCopyNote(null); }}>Done</button>
          </p>
          {copyNote ? <p>{copyNote}</p> : null}
        </div>
      ) : null}

      <form className="auth-form" onSubmit={handleCreate}>
        <label>
          Their email
          <input type="email" autoComplete="off" required value={email} onChange={(event) => setEmail(event.target.value)} />
        </label>
        <label>
          Role
          <select value={role} onChange={(event) => setRole(event.target.value as InviteRole)}>
            {roles.map((option) => (
              <option key={option} value={option}>{ROLE_LABELS[option]}</option>
            ))}
          </select>
        </label>
        <p data-testid="invite-role-description" style={{ margin: 0 }}>{ROLE_DESCRIPTIONS[role]}</p>
        <button className="button-primary" type="submit" disabled={creating}>
          {creating ? "Creating…" : "Create Invite Link"}
        </button>
      </form>

      <h3 style={{ marginTop: 20 }}>Open invitations</h3>
      {listError ? <p className="auth-error" role="alert">{listError}</p> : null}
      {!listError && invitations.length === 0 ? <p>No open invitations.</p> : null}
      {invitations.length ? (
        <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 8 }}>
          {invitations.map((invitation) => (
            <li key={invitation.id} style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
              <span>{invitation.email} · {ROLE_LABELS[invitation.role]} · expires {formatDate(invitation.expiresAt)}</span>
              <button
                className="saved-delete-button"
                type="button"
                disabled={revokingId !== null}
                onClick={() => void handleRevoke(invitation.id)}
              >
                {revokingId === invitation.id ? "Cancelling…" : `Cancel invitation for ${invitation.email}`}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
