import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import MembersCard from "../components/MembersCard";
import InviteCard from "../components/InviteCard";
import TransferOwnershipCard from "../components/TransferOwnershipCard";
import { can } from "../lib/permissions";
import {
  ORG_ERROR_MESSAGES,
  ORG_NAME_MAX,
  ROLE_DESCRIPTIONS,
  ROLE_LABELS,
  canManageOrg,
  cleanOrgName,
  deleteOrganization,
  loadOrganization,
  orgErrorMessage,
  renameOrganization,
  type Organization,
} from "../lib/organizations";

/** One organization: name, members, invitations, and owner-only delete. */
export default function OrganizationDetail() {
  const { orgId = "" } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const [org, setOrg] = useState<Organization | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [renaming, setRenaming] = useState(false);
  const [renameError, setRenameError] = useState<string | null>(null);
  const [renameNotice, setRenameNotice] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [transferNotice, setTransferNotice] = useState<string | null>(null);
  // Bumped to reload a card from scratch: members after a transfer, transfer choices after a role change.
  const [membersVersion, setMembersVersion] = useState(0);
  const [rolesVersion, setRolesVersion] = useState(0);
  // Bumped when members change, so the invite card reads its seat line again.
  const [seatsVersion, setSeatsVersion] = useState(0);

  const load = useCallback(async () => {
    if (!userId) return;
    setError(null);
    try {
      const next = await loadOrganization(orgId, userId);
      setOrg(next);
      setNewName((current) => current || next.name);
    } catch (cause) {
      setOrg(null);
      setError(orgErrorMessage(cause));
    } finally {
      setLoading(false);
    }
  }, [orgId, userId]);

  useEffect(() => {
    setLoading(true);
    void load();
  }, [load]);

  // "Name saved." belongs to one save on one organization: never carry it to another page view.
  useEffect(() => {
    setRenameNotice(null);
    setRenameError(null);
  }, [orgId]);

  async function handleRename(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setRenameError(null);
    setRenameNotice(null);
    const cleaned = cleanOrgName(newName);
    if (!cleaned) {
      setRenameError(ORG_ERROR_MESSAGES.invalid_name);
      return;
    }
    setRenaming(true);
    try {
      await renameOrganization(orgId, cleaned);
      setNewName(cleaned);
      setRenameNotice("Name saved.");
      await load();
    } catch (cause) {
      setRenameError(orgErrorMessage(cause));
    } finally {
      setRenaming(false);
    }
  }

  async function handleDelete() {
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteOrganization(orgId);
      navigate("/organizations", { replace: true });
    } catch (cause) {
      setDeleteError(orgErrorMessage(cause));
      setDeleting(false);
    }
  }

  if (loading) return <div className="auth-loading" role="status">Loading organization…</div>;

  if (!org || !userId) {
    return (
      <div className="standard-page">
        <div className="page-heading">
          <p className="eyebrow">TEAMS</p>
          <h1>Organization</h1>
        </div>
        <p className="auth-error" role="alert">{error ?? ORG_ERROR_MESSAGES.not_found}</p>
        <p><Link to="/organizations">Back to your organizations</Link></p>
      </div>
    );
  }

  const leave = () => navigate("/organizations", { replace: true });

  return (
    <div className="standard-page">
      <div className="page-heading">
        <p className="eyebrow">TEAMS</p>
        <h1>{org.name}</h1>
        <p>Your role: <span className="saved-calculator-badge">{ROLE_LABELS[org.role]}</span></p>
        <p>{ROLE_DESCRIPTIONS[org.role]}</p>
      </div>

      {transferNotice ? <p className="auth-success" role="status">{transferNotice}</p> : null}

      {can(org.role, "rename_org") ? (
        <section className="saved-calculation-card" aria-labelledby="rename-title" style={{ marginBottom: 20 }}>
          <h2 id="rename-title">Name</h2>
          {renameError ? <p className="auth-error" role="alert">{renameError}</p> : null}
          {renameNotice ? <p className="auth-success" role="status">{renameNotice}</p> : null}
          <form className="auth-form" onSubmit={handleRename}>
            <label>
              Organization name
              <input
                type="text"
                required
                maxLength={ORG_NAME_MAX}
                value={newName}
                onChange={(event) => {
                  setNewName(event.target.value);
                  setRenameNotice(null);
                }}
              />
            </label>
            <button className="button-primary" type="submit" disabled={renaming}>
              {renaming ? "Saving…" : "Save Name"}
            </button>
          </form>
        </section>
      ) : null}

      <MembersCard
        key={`members-${membersVersion}`}
        orgId={org.id}
        myUserId={userId}
        myRole={org.role}
        onLeft={leave}
        onChanged={() => {
          setRolesVersion((value) => value + 1);
          setSeatsVersion((value) => value + 1);
          void load();
        }}
      />

      {canManageOrg(org.role) ? <InviteCard orgId={org.id} myRole={org.role} seatsVersion={seatsVersion} /> : null}

      {can(org.role, "manage_owner") ? (
        <TransferOwnershipCard
          key={`transfer-${rolesVersion}`}
          orgId={org.id}
          orgName={org.name}
          myUserId={userId}
          onTransferred={() => {
            setTransferNotice("Ownership transferred. You are now an Admin.");
            setMembersVersion((value) => value + 1);
            void load();
          }}
        />
      ) : null}

      {can(org.role, "delete_org") ? (
        <section className="saved-calculation-card" aria-labelledby="delete-title" style={{ marginBottom: 20 }}>
          <h2 id="delete-title">Delete organization</h2>
          <p>This removes the organization, all its members and all its invitations. It cannot be undone.</p>
          {deleteError ? <p className="auth-error" role="alert">{deleteError}</p> : null}
          {!confirmDelete ? (
            <button className="saved-delete-button" type="button" onClick={() => setConfirmDelete(true)}>
              Delete Organization
            </button>
          ) : (
            <>
              <button className="saved-delete-button" type="button" disabled={deleting} onClick={() => void handleDelete()}>
                {deleting ? "Deleting…" : `Yes, delete ${org.name}`}
              </button>{" "}
              <button type="button" disabled={deleting} onClick={() => setConfirmDelete(false)}>Cancel</button>
            </>
          )}
        </section>
      ) : null}

      <p><Link to="/organizations">Back to your organizations</Link></p>
    </div>
  );
}
