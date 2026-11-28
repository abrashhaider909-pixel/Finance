import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  ORG_ERROR_MESSAGES,
  ROLE_DESCRIPTIONS,
  ROLE_LABELS,
  buildInviteLink,
  cleanInviteEmail,
  createInvitation,
  getOrgSeats,
  inviteRolesFor,
  listMembers,
  listOpenInvitations,
  orgErrorMessage,
  revokeInvitation,
  seatsFull,
  seatsUsed,
  type InviteRole,
  type OpenInvitation,
  type OrgRole,
  type OrgSeats,
} from "../lib/organizations";

export const INVITE_LINK_ONCE =
  "Copy this link now and send it to them yourself. It is shown only once, works once, and only for that email address.";
export const NEW_LINK_NOTE = "The old link for this person no longer works.";
export const SEATS_FULL_MESSAGE =
  "All seats are used. To invite someone new, remove a member or cancel an open invitation.";

type CreatedLink = { link: string; email: string; expiresAt: string; renewed: boolean };

function formatDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString();
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

type Props = {
  orgId: string;
  myRole: OrgRole;
  /** Bumped by the page after a member is removed or changed, so the seat line is read again. */
  seatsVersion?: number;
};

/**
 * Creates invite links (no email is sent) and lists open invitations.
 * The link lives only in this component's state, so it is shown once.
 * Phase 116: shows seats when the organization has a limit, and a New link
 * button per open invitation (only for roles this person may invite).
 */
export default function InviteCard({ orgId, myRole, seatsVersion = 0 }: Props) {
  const roles = inviteRolesFor(myRole);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<InviteRole>("member");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<CreatedLink | null>(null);
  const [copyNote, setCopyNote] = useState<string | null>(null);
  const [invitations, setInvitations] = useState<OpenInvitation[]>([]);
  const [listError, setListError] = useState<string | null>(null);
  const [busy, setBusy] = useState<{ id: string; kind: "revoke" | "renew" } | null>(null);
  const [seats, setSeats] = useState<OrgSeats | null>(null);
  const linkInput = useRef<HTMLInputElement | null>(null);

  const load = useCallback(async () => {
    setListError(null);
    try {
      const [open, members] = await Promise.all([
        listOpenInvitations(orgId),
        // If members cannot be read, show the invitations as they are.
        listMembers(orgId).catch(() => []),
      ]);
      // An invitation for someone who is already a member is not open any more
      // (they joined another way), so it is not listed.
      const memberEmails = new Set(members.flatMap((member) => (member.email ? [member.email.trim().toLowerCase()] : [])));
      setInvitations(open.filter((invitation) => !memberEmails.has(invitation.email.trim().toLowerCase())));
    } catch (cause) {
      setInvitations([]);
      setListError(orgErrorMessage(cause));
    }
  }, [orgId]);

  // Never throws: null simply hides the seat line.
  const loadSeats = useCallback(async () => {
    setSeats(await getOrgSeats(orgId));
  }, [orgId]);

  // Read again when members change, so the list matches who is in the organization.
  useEffect(() => {
    void load();
  }, [load, seatsVersion]);

  useEffect(() => {
    void loadSeats();
  }, [loadSeats, seatsVersion]);

  // Put the cursor on a new link so it is easy to copy (and easy to see after New link).
  useEffect(() => {
    if (created) linkInput.current?.focus();
  }, [created]);

  const full = seatsFull(seats);

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setCreated(null);
    setCopyNote(null);
    if (full) {
      setError(SEATS_FULL_MESSAGE);
      return;
    }
    const cleaned = cleanInviteEmail(email);
    if (!cleaned) {
      setError(ORG_ERROR_MESSAGES.invalid_email);
      return;
    }
    setCreating(true);
    try {
      const invitation = await createInvitation(orgId, cleaned, role);
      setCreated({ link: buildInviteLink(invitation.token), email: cleaned, expiresAt: invitation.expiresAt, renewed: false });
      setEmail("");
      await Promise.all([load(), loadSeats()]);
    } catch (cause) {
      setError(orgErrorMessage(cause));
      await loadSeats();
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
    setBusy({ id: invitationId, kind: "revoke" });
    setListError(null);
    try {
      await revokeInvitation(invitationId);
      await Promise.all([load(), loadSeats()]);
    } catch (cause) {
      setListError(orgErrorMessage(cause));
    } finally {
      setBusy(null);
    }
  }

  /** A fresh link for the same email and role. The database cancels the old one. */
  async function handleNewLink(invitation: OpenInvitation) {
    setBusy({ id: invitation.id, kind: "renew" });
    setListError(null);
    setError(null);
    setCreated(null);
    setCopyNote(null);
    try {
      const fresh = await createInvitation(orgId, invitation.email, invitation.role);
      setCreated({ link: buildInviteLink(fresh.token), email: invitation.email, expiresAt: fresh.expiresAt, renewed: true });
      await Promise.all([load(), loadSeats()]);
    } catch (cause) {
      setListError(orgErrorMessage(cause));
      await loadSeats();
    } finally {
      setBusy(null);
    }
  }

  if (!roles.length) return null;

  return (
    <section className="saved-calculation-card" aria-labelledby="invite-title" style={{ marginBottom: 20 }}>
      <h2 id="invite-title">Invite a colleague</h2>
      <p>We make a link for you to send. No email is sent.</p>
      {seats && seats.limit !== null ? (
        <p data-testid="seats-line">
          <strong>{seatsUsed(seats)} of {seats.limit} seats used</strong>{" "}
          ({plural(seats.members, "member", "members")}, {plural(seats.open, "open invitation", "open invitations")})
        </p>
      ) : null}
      {full ? <p className="auth-error" data-testid="seats-full">{SEATS_FULL_MESSAGE}</p> : null}
      {error ? <p className="auth-error" role="alert">{error}</p> : null}

      {created ? (
        <div className="auth-success" role="status" style={{ marginBottom: 12 }}>
          <p>
            {created.renewed ? "New invite link" : "Invite link"} for <strong>{created.email}</strong> (expires {formatDate(created.expiresAt)}).
          </p>
          {created.renewed ? <p>{NEW_LINK_NOTE}</p> : null}
          <p>{INVITE_LINK_ONCE}</p>
          <input
            ref={linkInput}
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
          <input
            type="email"
            autoComplete="off"
            required
            disabled={full}
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </label>
        <label>
          Role
          <select value={role} disabled={full} onChange={(event) => setRole(event.target.value as InviteRole)}>
            {roles.map((option) => (
              <option key={option} value={option}>{ROLE_LABELS[option]}</option>
            ))}
          </select>
        </label>
        <p data-testid="invite-role-description" style={{ margin: 0 }}>{ROLE_DESCRIPTIONS[role]}</p>
        <button className="button-primary" type="submit" disabled={creating || full}>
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
              {roles.includes(invitation.role) ? (
                <button
                  type="button"
                  aria-label={`New link for ${invitation.email}`}
                  disabled={busy !== null}
                  onClick={() => void handleNewLink(invitation)}
                >
                  {busy?.id === invitation.id && busy.kind === "renew" ? "Working…" : "New link"}
                </button>
              ) : null}
              <button
                className="saved-delete-button"
                type="button"
                disabled={busy !== null}
                onClick={() => void handleRevoke(invitation.id)}
              >
                {busy?.id === invitation.id && busy.kind === "revoke" ? "Cancelling…" : `Cancel invitation for ${invitation.email}`}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
