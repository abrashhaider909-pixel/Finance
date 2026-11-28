import { useCallback, useEffect, useId, useState } from "react";
import {
  DEFAULT_SHARE_DAYS,
  SHARE_EXPIRY_DAYS,
  SHARE_TITLE_MAX,
  buildShareLink,
  createShareLink,
  listShareLinks,
  revokeDealShareLinks,
  revokeShareLink,
  shareErrorMessage,
  shareLinkStatus,
  type ShareExpiryDays,
  type ShareLink,
} from "../../../lib/shareLinks";

export const SHARE_EXPLAINER =
  "Anyone with this link can see this deal's title, calculator, inputs and results as they are now. Not your name, organization or tags.";
export const SHARE_SNAPSHOT_NOTE = "Later edits to the deal do not appear in a link. Create a new link to share changes.";
export const SHARE_TITLE_HINT = "Use a general title if the real one names a client";
export const SHARE_SHOWN_ONCE = "You won't see this link again.";
export const STOP_SHARING_CONFIRM = "Stop sharing this deal? Every link to it stops working at once.";

const STATUS_LABELS = { active: "Active", expired: "Expired", revoked: "Revoked" } as const;

function formatDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "-" : date.toLocaleDateString();
}

type Props = {
  deal: { id: string; title: string };
  onClose: () => void;
};

/**
 * Share one Vault deal. The new link is shown once (only in this dialog's state)
 * and is gone when the dialog closes; the list below shows every link to this
 * deal that I may see, without their tokens.
 */
export default function ShareDialog({ deal, onClose }: Props) {
  const headingId = useId();
  const [days, setDays] = useState<ShareExpiryDays>(DEFAULT_SHARE_DAYS);
  const [title, setTitle] = useState("");
  const [created, setCreated] = useState<{ link: string; expiresAt: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [links, setLinks] = useState<ShareLink[]>([]);
  const [listLoading, setListLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  const loadLinks = useCallback(async () => {
    setListLoading(true);
    try {
      setLinks(await listShareLinks(deal.id));
    } catch (cause) {
      setError(shareErrorMessage(cause));
    } finally {
      setListLoading(false);
    }
  }, [deal.id]);

  useEffect(() => {
    void loadLinks();
  }, [loadLinks]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function create() {
    setError(null);
    setStatus(null);
    setCopied(false);
    if (title.trim().length > SHARE_TITLE_MAX) {
      setError(`Shared titles must be 1 to ${SHARE_TITLE_MAX} characters.`);
      return;
    }
    setBusy(true);
    try {
      const result = await createShareLink(deal.id, days, title);
      setCreated({ link: buildShareLink(result.token), expiresAt: result.expiresAt });
      await loadLinks();
    } catch (cause) {
      setError(shareErrorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    if (!created) return;
    try {
      await navigator.clipboard.writeText(created.link);
      setCopied(true);
    } catch {
      setError("Copying did not work. Select the link and copy it yourself.");
    }
  }

  async function revoke(link: ShareLink) {
    setError(null);
    setStatus(null);
    setBusy(true);
    try {
      await revokeShareLink(link.id);
      setStatus("Link revoked. It no longer opens.");
      await loadLinks();
    } catch (cause) {
      setError(shareErrorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function stopSharing() {
    if (!window.confirm(STOP_SHARING_CONFIRM)) return;
    setError(null);
    setStatus(null);
    setBusy(true);
    try {
      const count = await revokeDealShareLinks(deal.id);
      setCreated(null);
      setStatus(count ? `Stopped sharing: ${count} link${count === 1 ? "" : "s"} revoked.` : "There were no open links to revoke.");
      await loadLinks();
    } catch (cause) {
      setError(shareErrorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  const anyOpen = links.some((link) => !link.revokedAt);

  return (
    <div className="share-dialog-backdrop" style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.4)", zIndex: 50, overflowY: "auto" }}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        className="saved-calculation-card"
        style={{ maxWidth: 560, margin: "40px auto", background: "#fff", padding: 20 }}
      >
        <h2 id={headingId}>Share “{deal.title}”</h2>
        <p>{SHARE_EXPLAINER}</p>
        <p>{SHARE_SNAPSHOT_NOTE}</p>

        <div style={{ display: "grid", gap: 10 }}>
          <label>
            Link works for
            <select
              value={days}
              onChange={(event) => setDays(Number(event.target.value) as ShareExpiryDays)}
              disabled={busy}
            >
              {SHARE_EXPIRY_DAYS.map((option) => (
                <option key={option} value={option}>{option} day{option === 1 ? "" : "s"}</option>
              ))}
            </select>
          </label>
          <label>
            Title for the link (optional)
            <input
              value={title}
              maxLength={SHARE_TITLE_MAX}
              placeholder={deal.title}
              onChange={(event) => setTitle(event.target.value)}
              disabled={busy}
            />
            <small>{SHARE_TITLE_HINT}</small>
          </label>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button className="button-primary" type="button" onClick={() => void create()} disabled={busy}>
              {busy ? "Working…" : "Create link"}
            </button>
            <button className="button-secondary" type="button" onClick={onClose}>Close</button>
          </div>
        </div>

        {created ? (
          <section aria-label="New link" style={{ marginTop: 16 }}>
            <label>
              Your new link
              <input readOnly value={created.link} onFocus={(event) => event.currentTarget.select()} />
            </label>
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginTop: 6 }}>
              <button type="button" onClick={() => void copy()}>Copy</button>
              {copied ? <span role="status">Copied.</span> : null}
            </div>
            <p><strong>{SHARE_SHOWN_ONCE}</strong> It works until {formatDate(created.expiresAt)}.</p>
          </section>
        ) : null}

        {error ? <p className="page-error" role="alert">{error}</p> : null}
        {status ? <p role="status">{status}</p> : null}

        <section aria-label="Links for this deal" style={{ marginTop: 16 }}>
          <h3>Links for this deal</h3>
          {listLoading && !links.length ? (
            <p>Loading links…</p>
          ) : links.length ? (
            <ul style={{ listStyle: "none", padding: 0, display: "grid", gap: 8 }}>
              {links.map((link) => {
                const state = shareLinkStatus(link);
                return (
                  <li key={link.id} data-testid="share-link-row" style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
                    <span>Created {formatDate(link.createdAt)}</span>
                    <span>Expires {formatDate(link.expiresAt)}</span>
                    <span>{STATUS_LABELS[state]}</span>
                    <span>About {link.viewCount} view{link.viewCount === 1 ? "" : "s"}</span>
                    {state === "active" ? (
                      <button type="button" onClick={() => void revoke(link)} disabled={busy}>Revoke</button>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p>No links yet.</p>
          )}
          {anyOpen ? (
            <button type="button" onClick={() => void stopSharing()} disabled={busy}>Stop sharing this deal</button>
          ) : null}
        </section>
      </div>
    </div>
  );
}
