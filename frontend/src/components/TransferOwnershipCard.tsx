import { useCallback, useEffect, useState } from "react";
import { listMembers, orgErrorMessage, transferOwnership, type OrgMember } from "../lib/organizations";

export const TRANSFER_WARNING = "You will become an Admin. You will no longer be able to delete the organization or choose owners.";

type Props = {
  orgId: string;
  orgName: string;
  myUserId: string;
  /** Called after the transfer, so the page can re-read my (now Admin) role. */
  onTransferred: () => void;
};

/** Owner only: hand the organization to another member, and stay on as an Admin. */
export default function TransferOwnershipCard({ orgId, orgName, myUserId, onTransferred }: Props) {
  const [candidates, setCandidates] = useState<OrgMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [chosen, setChosen] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const members = await listMembers(orgId);
      setCandidates(members.filter((member) => member.userId !== myUserId && member.role !== "owner"));
    } catch (cause) {
      setCandidates([]);
      setError(orgErrorMessage(cause));
    } finally {
      setLoading(false);
    }
  }, [orgId, myUserId]);

  useEffect(() => {
    void load();
  }, [load]);

  const label = (member: OrgMember) => member.name ?? member.email ?? "Member";
  const target = candidates.find((member) => member.userId === chosen) ?? null;

  async function handleTransfer() {
    if (!target) return;
    setBusy(true);
    setError(null);
    try {
      await transferOwnership(orgId, target.userId);
      setConfirming(false);
      onTransferred();
    } catch (cause) {
      setError(orgErrorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="saved-calculation-card" aria-labelledby="transfer-title" style={{ marginBottom: 20 }}>
      <h2 id="transfer-title">Transfer ownership</h2>
      <p>Make another member the owner of this organization. {TRANSFER_WARNING}</p>
      {error ? <p className="auth-error" role="alert">{error}</p> : null}
      {loading ? <p role="status">Loading members…</p> : null}
      {!loading && candidates.length === 0 && !error ? (
        <p>There is no one to transfer to yet. Invite someone first.</p>
      ) : null}
      {!loading && candidates.length > 0 ? (
        <>
          <label>
            New owner{" "}
            <select
              value={chosen}
              disabled={busy}
              onChange={(event) => {
                setChosen(event.target.value);
                setConfirming(false);
              }}
            >
              <option value="">Choose a member</option>
              {candidates.map((member) => (
                <option key={member.userId} value={member.userId}>{label(member)}</option>
              ))}
            </select>
          </label>
          {!confirming ? (
            <p style={{ marginTop: 12 }}>
              <button className="saved-delete-button" type="button" disabled={!target || busy} onClick={() => setConfirming(true)}>
                Transfer Ownership
              </button>
            </p>
          ) : target ? (
            <div role="group" aria-label="Confirm transfer" style={{ marginTop: 12 }}>
              <p>
                Make <strong>{label(target)}</strong> the owner of <strong>{orgName}</strong>? {TRANSFER_WARNING}
              </p>
              <button className="saved-delete-button" type="button" disabled={busy} onClick={() => void handleTransfer()}>
                {busy ? "Transferring…" : `Yes, transfer to ${label(target)}`}
              </button>{" "}
              <button type="button" disabled={busy} onClick={() => setConfirming(false)}>Cancel</button>
            </div>
          ) : null}
        </>
      ) : null}
    </section>
  );
}
