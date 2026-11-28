import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { PERSONAL_SCOPE, useVault, type VaultDeal } from "../hooks/useVault";
import VaultImportCard from "../components/VaultImportCard";
import ShareDialog from "../components/ShareDialog";
import { canShareDeal } from "../hooks/shareAccess";
import { generateDealPDF, generateComparisonPdf } from "../utils/pdfGenerator";
import { exportDealsToCSV } from "../../../lib/excelGenerator";
import { calculatorReportFor, hasCalculatorReport } from "../../../lib/calculatorReports";
import { downloadReport } from "../../../lib/pdfReport";
import { downloadCsv } from "../../../lib/csvExport";
import { downloadXlsx, xlsxFileName } from "../../../lib/xlsxExport";

type VaultFilter = "All" | "Debt" | "Equity" | "Social";
type VaultSort = "newest" | "amount";

function formatValue(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

/** The drafts without this deal's entry (after it was saved). */
function withoutDraft(drafts: Record<string, string>, id: string): Record<string, string> {
  const next = { ...drafts };
  delete next[id];
  return next;
}

function dealAmount(deal: VaultDeal): number {
  const amountKeys = /amount|cost|capital|price|face|coverage|wealth|principal|investment|project/i;
  const entries = Object.entries(deal.inputs);
  const match = entries.find(([key, value]) => amountKeys.test(key) && typeof value === "number");
  return match && typeof match[1] === "number" ? match[1] : 0;
}

function categoryOf(deal: VaultDeal): Exclude<VaultFilter, "All"> {
  const type = deal.calculator_type.toLowerCase();
  if (/musharaka|mudaraba|equity/.test(type)) return "Equity";
  if (/zakat|takaful|social/.test(type)) return "Social";
  return "Debt";
}

export const VAULT_SIGN_IN_HINT = "Sign in to keep your deals in the cloud.";

/** "3 deals deleted." / "2 deals deleted, 1 could not be deleted: …" */
export function bulkDeleteMessage(done: number, failed: number, firstReason: string | null): string {
  const deleted = `${done} deal${done === 1 ? "" : "s"} deleted`;
  if (!failed) return `${deleted}.`;
  return `${deleted}, ${failed} could not be deleted${firstReason ? `: ${firstReason}` : "."}`;
}

export default function VaultPage() {
  const vault = useVault();
  const {
    deals, error: vaultError, loading, mode, scope, setScope, scopes, scopeLabel,
    deleteDeal, updateDeal, duplicateDeal, canEdit, canCreateIn, refresh,
  } = vault;
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<VaultFilter>("All");
  const [sort, setSort] = useState<VaultSort>("newest");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [tagDrafts, setTagDrafts] = useState<Record<string, string>>({});
  const [titleDrafts, setTitleDrafts] = useState<Record<string, string>>({});
  const [actionError, setActionError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [xlsxBusyId, setXlsxBusyId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [sharing, setSharing] = useState<VaultDeal | null>(null);

  // Only deals I may delete can be selected; keep the selection to deals still listed.
  const selectable = useMemo(() => new Set(deals.filter(canEdit).map((deal) => deal.id)), [deals, canEdit]);
  const selected = selectedIds.filter((id) => selectable.has(id));
  const canSaveHere = canCreateIn(scope);

  const visibleDeals = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return deals
      .filter((deal) => filter === "All" || categoryOf(deal) === filter)
      .filter((deal) => !needle || [
        deal.title,
        deal.calculator_type,
        ...Object.values(deal.inputs).map(formatValue),
        ...(deal.tags ?? []),
      ].some((value) => value.toLowerCase().includes(needle)))
      .sort((left, right) => sort === "newest"
        ? new Date(right.created_at).getTime() - new Date(left.created_at).getTime()
        : dealAmount(right) - dealAmount(left));
  }, [deals, filter, query, sort]);

  function reportActionError(cause: unknown, fallback: string) {
    setActionError(cause instanceof Error ? cause.message : fallback);
    setStatus(null);
  }

  async function exportDeal(deal: VaultDeal) {
    setActionError(null);
    setStatus(null);
    try {
      const report = calculatorReportFor(deal.calculator_type, deal.inputs, deal.results);
      if (report) await downloadReport(report);
      else await generateDealPDF({ title: deal.title, inputs: deal.inputs, results: deal.results });
    } catch (cause) {
      reportActionError(cause, "Unable to export this deal as a PDF.");
    }
  }

  function exportDealCsv(deal: VaultDeal) {
    setActionError(null);
    setStatus(null);
    try {
      const report = calculatorReportFor(deal.calculator_type, deal.inputs, deal.results);
      if (!report) throw new Error("CSV export is not available for this calculator.");
      downloadCsv(report, deal.calculator_type);
    } catch (cause) {
      reportActionError(cause, "Unable to export this deal as a CSV.");
    }
  }

  async function exportDealXlsx(deal: VaultDeal) {
    setActionError(null);
    setStatus(null);
    setXlsxBusyId(deal.id);
    try {
      const report = calculatorReportFor(deal.calculator_type, deal.inputs, deal.results);
      if (!report) throw new Error("Excel export is not available for this calculator.");
      await downloadXlsx(report, xlsxFileName(deal.calculator_type));
    } catch (cause) {
      reportActionError(cause, "Unable to export this deal as an Excel file.");
    } finally {
      setXlsxBusyId(null);
    }
  }

  function toggleSelected(id: string) {
    setSelectedIds((current) => current.includes(id)
      ? current.filter((selectedId) => selectedId !== id)
      : [...current, id]);
  }

  /** One at a time, so each refusal is counted; the rest still go ahead. */
  async function bulkDelete() {
    const ids = [...selected];
    if (!ids.length) return;
    if (!window.confirm(`Delete ${ids.length} deal${ids.length === 1 ? "" : "s"}? This cannot be undone.`)) return;
    setActionError(null);
    setStatus(null);
    setBulkBusy(true);
    let done = 0;
    let failed = 0;
    let firstReason: string | null = null;
    const left: string[] = [];
    for (const id of ids) {
      try {
        await deleteDeal(id);
        done += 1;
      } catch (cause) {
        failed += 1;
        left.push(id);
        firstReason ??= cause instanceof Error ? cause.message : null;
      }
    }
    setSelectedIds(left);
    setBulkBusy(false);
    if (failed) setActionError(bulkDeleteMessage(done, failed, firstReason));
    else setStatus(bulkDeleteMessage(done, failed, firstReason));
  }

  async function deleteOne(deal: VaultDeal) {
    if (!window.confirm(`Delete “${deal.title}”? This cannot be undone.`)) return;
    setActionError(null);
    setStatus(null);
    setBusyId(deal.id);
    try {
      await deleteDeal(deal.id);
      setSelectedIds((current) => current.filter((id) => id !== deal.id));
      setStatus("Deal deleted.");
    } catch (cause) {
      reportActionError(cause, "Unable to delete this deal.");
    } finally {
      setBusyId(null);
    }
  }

  async function exportSelected() {
    setActionError(null);
    setStatus(null);
    const selectedDeals = deals.filter((deal) => selectedIds.includes(deal.id));
    try {
      await generateComparisonPdf(selectedDeals);
    } catch (cause) {
      reportActionError(cause, "Unable to export selected deals.");
    }
  }

  function exportAll() {
    setActionError(null);
    setStatus(null);
    try {
      exportDealsToCSV(deals);
    } catch (cause) {
      reportActionError(cause, "Unable to export vault deals as CSV.");
    }
  }

  async function saveTags(deal: VaultDeal) {
    setActionError(null);
    setStatus(null);
    setBusyId(deal.id);
    try {
      const tags = (tagDrafts[deal.id] ?? (deal.tags ?? []).join(","))
        .split(",")
        .map((tag) => tag.trim())
        .filter(Boolean);
      await updateDeal(deal.id, { tags: [...new Set(tags)] });
      setTagDrafts((current) => withoutDraft(current, deal.id));
      setStatus("Deal tags saved.");
    } catch (cause) {
      reportActionError(cause, "Unable to save deal tags.");
    } finally {
      setBusyId(null);
    }
  }

  async function saveTitle(deal: VaultDeal) {
    const title = (titleDrafts[deal.id] ?? deal.title).trim();
    setActionError(null);
    setStatus(null);
    if (!title || title.length > 200) {
      setActionError("Use a title of 1 to 200 characters.");
      return;
    }
    setBusyId(deal.id);
    try {
      await updateDeal(deal.id, { title });
      setTitleDrafts((current) => withoutDraft(current, deal.id));
      setStatus("Deal renamed.");
    } catch (cause) {
      reportActionError(cause, "Unable to rename this deal.");
    } finally {
      setBusyId(null);
    }
  }

  async function duplicate(deal: VaultDeal) {
    setActionError(null);
    setStatus(null);
    setBusyId(deal.id);
    try {
      await duplicateDeal(deal.id);
      setStatus("Deal duplicated.");
    } catch (cause) {
      reportActionError(cause, "Unable to duplicate this deal.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="standard-page">
      <header className="page-heading">
        <p className="eyebrow">PRO WORKSPACE</p>
        <h1>Your Vault</h1>
        {mode === "cloud" ? (
          <p>Your deals are saved to your account, so they are there on any device you sign in on.</p>
        ) : (
          <>
            <p>Saved estimates are stored in this browser.</p>
            <p><Link to="/login">{VAULT_SIGN_IN_HINT}</Link></p>
          </>
        )}
      </header>
      {mode === "cloud" ? <VaultImportCard onImported={() => void refresh()} /> : null}
      {mode === "cloud" ? (
        <section aria-label="Choose a vault" style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "end", marginBottom: 16 }}>
          <label>
            Vault
            <select
              value={scope}
              onChange={(event) => {
                setSelectedIds([]);
                setStatus(null);
                setActionError(null);
                setScope(event.target.value);
              }}
            >
              {scopes.some((option) => option.id === scope) ? null : <option value={scope}>{scopeLabel(scope)}</option>}
              {scopes.map((option) => (
                <option key={option.id} value={option.id}>{option.label}</option>
              ))}
            </select>
          </label>
          <button type="button" onClick={() => void refresh()} disabled={loading}>Refresh</button>
          {scope !== PERSONAL_SCOPE && !canSaveHere ? (
            <span>You can view this organization's deals but not add to it.</span>
          ) : null}
        </section>
      ) : null}
      {vaultError ? <p className="page-error" role="alert">{vaultError}</p> : null}
      {actionError ? <p className="page-error" role="alert">{actionError}</p> : null}
      {status ? <p role="status">{status}</p> : null}
      <section aria-label="Vault tools" style={{ display: "grid", gap: 12, marginBottom: 20 }}>
        <label>
          Search deals
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search calculator, title, tag, or amount"
          />
        </label>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
          <label>Category
            <select value={filter} onChange={(event) => setFilter(event.target.value as VaultFilter)}>
              <option>All</option><option>Debt</option><option>Equity</option><option>Social</option>
            </select>
          </label>
          <label>Sort
            <select value={sort} onChange={(event) => setSort(event.target.value as VaultSort)}>
              <option value="newest">Newest</option><option value="amount">Amount High-Low</option>
            </select>
          </label>
          <button type="button" onClick={exportAll} disabled={!deals.length}>Export All → CSV</button>
          <Link className="button-secondary" to="/compare">Compare deals</Link>
        </div>
      </section>
      {selected.length ? (
        <section aria-label="Bulk deal actions" style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 18 }}>
          <span>{selected.length} selected</span>
          <button type="button" onClick={() => void exportSelected()} disabled={bulkBusy}>Export selected → PDF</button>
          <button type="button" onClick={() => void bulkDelete()} disabled={bulkBusy}>
            {bulkBusy ? "Deleting…" : "Delete selected"}
          </button>
        </section>
      ) : null}
      {loading && !deals.length ? (
        <p className="saved-loading" role="status">Loading your vault…</p>
      ) : visibleDeals.length ? (
        <div className="saved-calculations-grid">
          {visibleDeals.map((deal) => {
            const editable = canEdit(deal);
            const busy = busyId === deal.id || bulkBusy;
            return (
              <article className="saved-calculation-card" key={deal.id}>
                <div className="saved-card-heading">
                  <div>
                    <h2>{deal.title}</h2>
                    <span className="saved-calculator-badge">{deal.calculator_type}</span>
                    <span style={{ marginLeft: 8 }}>{categoryOf(deal)}</span>
                  </div>
                  <time dateTime={deal.created_at}>{new Date(deal.created_at).toLocaleString()}</time>
                </div>
                <dl className="saved-results-preview">
                  {Object.entries(deal.results).filter(([, value]) => !Array.isArray(value)).slice(0, 4).map(([label, value]) => (
                    <div key={label}><dt>{label}</dt><dd>{formatValue(value)}</dd></div>
                  ))}
                </dl>
                <p>Tags: {(deal.tags ?? []).join(", ") || "None"}</p>
                {editable ? (
                  <>
                    <label>
                      Title
                      <input
                        value={titleDrafts[deal.id] ?? deal.title}
                        maxLength={200}
                        onChange={(event) => setTitleDrafts((current) => ({ ...current, [deal.id]: event.target.value }))}
                      />
                    </label>
                    <label>
                      Edit tags (comma separated)
                      <input
                        value={tagDrafts[deal.id] ?? (deal.tags ?? []).join(", ")}
                        onChange={(event) => setTagDrafts((current) => ({ ...current, [deal.id]: event.target.value }))}
                      />
                    </label>
                  </>
                ) : (
                  <p>Only the person who saved it, or an owner or admin, can change this deal.</p>
                )}
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 10 }}>
                  {editable ? (
                    <label>
                      <input type="checkbox" checked={selectedIds.includes(deal.id)} onChange={() => toggleSelected(deal.id)} />
                      Select
                    </label>
                  ) : null}
                  {editable ? (
                    <button type="button" onClick={() => void saveTitle(deal)} disabled={busy}>Save title</button>
                  ) : null}
                  {editable ? (
                    <button type="button" onClick={() => void saveTags(deal)} disabled={busy}>Save tags</button>
                  ) : null}
                  <button type="button" onClick={() => void exportDeal(deal)}>Export PDF</button>
                  {hasCalculatorReport(deal.calculator_type) ? (
                    <button type="button" onClick={() => exportDealCsv(deal)}>Export CSV</button>
                  ) : null}
                  {hasCalculatorReport(deal.calculator_type) ? (
                    <button type="button" onClick={() => void exportDealXlsx(deal)} disabled={xlsxBusyId === deal.id}>
                      {xlsxBusyId === deal.id ? "Preparing…" : "Export Excel"}
                    </button>
                  ) : null}
                  {canSaveHere ? (
                    <button type="button" onClick={() => void duplicate(deal)} disabled={busy}>Duplicate Deal</button>
                  ) : null}
                  {canShareDeal(mode, deal, scopes) ? (
                    <button type="button" onClick={() => setSharing(deal)} disabled={busy}>Share</button>
                  ) : null}
                  {editable ? (
                    <button type="button" onClick={() => void deleteOne(deal)} disabled={busy}>
                      {busyId === deal.id ? "Working…" : "Delete"}
                    </button>
                  ) : null}
                </div>
              </article>
            );
          })}
        </div>
      ) : deals.length ? (
        <section className="empty-state"><h2>No matching deals</h2><p>Adjust your search or category filter.</p></section>
      ) : vaultError ? null : (
        <section className="empty-state">
          <h2>{mode === "cloud" ? `No deals in ${scopeLabel(scope)} yet` : "Your vault is empty"}</h2>
          <p>Use Save to Vault on a calculator result to keep an estimate here.</p>
        </section>
      )}
      {sharing ? <ShareDialog deal={sharing} onClose={() => setSharing(null)} /> : null}
    </div>
  );
}
