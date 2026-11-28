import { useCallback, useEffect, useState } from "react";
import {
  ROLE_LABELS,
  changeMemberRole,
  leaveOrganization,
  listMembers,
  memberActionsFor,
  orgErrorMessage,
  removeMember,
  type OrgMember,
  type OrgRole,
} from "../lib/organizations";

type Props = {
  orgId: string;
  myUserId: string;
  myRole: OrgRole;
  /** Called after the signed-in person has left the organization. */
  onLeft: () => void;
  /** Called after a role change, so the page can re-read the person's own role. */
  onChanged?: () => void;
};

/** "3 Nov 2026", or null when the date is missing or not a date. */
function formatJoined(value: string | null): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

function memberCountText(count: number): string {
  return count === 1 ? "1 member" : `${count} members`;
}

/** Members of one organization, with the actions the person's role allows. */
export default function MembersCard({ orgId, myUserId, myRole, onLeft, onChanged }: Props) {
  const [members, setMembers] = useState<OrgMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  const [confirmOwner, setConfirmOwner] = useState<string | null>(null);
  const [confirmLeave, setConfirmLeave] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setMembers(await listMembers(orgId));
    } catch (cause) {
      setMembers([]);
      setError(orgErrorMessage(cause));
    } finally {
      setLoading(false);
    }
  }, [orgId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function run(action: () => Promise<void>, after?: () => void) {
    setBusy(true);
    setActionError(null);
    try {
      await action();
      setConfirmRemove(null);
      setConfirmOwner(null);
      if (after) {
        after();
      } else {
        await load();
        onChanged?.();
      }
    } catch (cause) {
      setActionError(orgErrorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  function label(member: OrgMember): string {
    return member.name ?? member.email ?? "Member";
  }

  return (
    <section className="saved-calculation-card" aria-labelledby="members-title" style={{ marginBottom: 20 }}>
      <h2 id="members-title">Members</h2>
      {loading ? <p role="status">Loading members…</p> : null}
      {error ? <p className="auth-error" role="alert">{error}</p> : null}
      {actionError ? <p className="auth-error" role="alert">{actionError}</p> : null}
      {!loading && !error ? (
        <p data-testid="member-count" style={{ marginTop: 0 }}>{memberCountText(members.length)}</p>
      ) : null}
      {!loading && !error ? (
        <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 10 }}>
          {members.map((member) => {
            const actions = memberActionsFor(myRole, myUserId, member);
            const isMe = member.userId === myUserId;
            const joined = formatJoined(member.joinedAt);
            return (
              <li key={member.userId} style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
                <span>
                  <strong>{label(member)}</strong>
                  {member.name && member.email ? <> · {member.email}</> : null}
                  {isMe ? " (you)" : null}
                  {joined ? <span className="member-joined"> · joined {joined}</span> : null}
                </span>
                {actions.roleOptions.length ? (
                  <select
                    aria-label={`Role for ${label(member)}`}
                    value={member.role}
                    disabled={busy}
                    onChange={(event) => {
                      const role = event.target.value as OrgRole;
                      if (role === "owner") {
                        // Making someone an Owner needs a second click (see below).
                        setConfirmRemove(null);
                        setConfirmOwner(member.userId);
                        return;
                      }
                      void run(() => changeMemberRole(orgId, member.userId, role));
                    }}
                  >
                    {actions.roleOptions.map((role) => (
                      <option key={role} value={role}>{ROLE_LABELS[role]}</option>
                    ))}
                  </select>
                ) : (
                  <span className="saved-calculator-badge">{ROLE_LABELS[member.role]}</span>
                )}
                {actions.canRemove && confirmRemove !== member.userId ? (
                  <button className="saved-delete-button" type="button" disabled={busy} onClick={() => { setConfirmOwner(null); setConfirmRemove(member.userId); }}>
                    Remove
                  </button>
                ) : null}
                {actions.canRemove && confirmRemove === member.userId ? (
                  <>
                    <button
                      className="saved-delete-button"
                      type="button"
                      disabled={busy}
                      onClick={() => void run(() => removeMember(orgId, member.userId))}
                    >
                      Yes, remove {label(member)}
                    </button>
                    <button type="button" disabled={busy} onClick={() => setConfirmRemove(null)}>Cancel</button>
                  </>
                ) : null}
                {confirmOwner === member.userId ? (
                  <span role="group" aria-label={`Make ${label(member)} an Owner`}>
                    Are you sure? Owners can do everything, including removing other owners.{" "}
                    <button
                      className="button-primary"
                      type="button"
                      disabled={busy}
                      onClick={() => void run(() => changeMemberRole(orgId, member.userId, "owner"))}
                    >
                      Yes, make {label(member)} an Owner
                    </button>{" "}
                    <button type="button" disabled={busy} onClick={() => setConfirmOwner(null)}>Cancel</button>
                  </span>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}

      <div style={{ marginTop: 16 }}>
        {!confirmLeave ? (
          <button className="saved-delete-button" type="button" disabled={busy} onClick={() => setConfirmLeave(true)}>
            Leave organization
          </button>
        ) : (
          <>
            <p>Leave this organization? You will need a new invitation to come back.</p>
            <button
              className="saved-delete-button"
              type="button"
              disabled={busy}
              onClick={() => void run(() => leaveOrganization(orgId), onLeft)}
            >
              Yes, leave
            </button>{" "}
            <button type="button" disabled={busy} onClick={() => setConfirmLeave(false)}>Cancel</button>
          </>
        )}
      </div>
    </section>
  );
}
