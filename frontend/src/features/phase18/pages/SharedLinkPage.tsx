import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { LINK_NOT_AVAILABLE, openShareLink, readShareTokenFromHash, type SharedDeal } from "../../../lib/shareLinks";
import { calculatorReportFor } from "../../../lib/calculatorReports";
import { formatValue as formatReportValue, type ReportField } from "../../../lib/pdfReport";

/**
 * The public page a share link opens: /shared#t=<token>. Works for anyone, signed
 * in or not (no ProtectedRoute, no MFA step, no licence check), and never loads
 * the Vault. The token stays in the #fragment, so it is never sent to a server in a
 * URL, and stays in the address bar so the visitor can come back to it.
 * Every failure shows the same message, so a visitor cannot tell why a link does
 * not open (wrong, expired, revoked or deleted).
 */

export const SHARED_BANNER_NOTE = "Figures are illustrative.";

function formatDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "-" : date.toLocaleDateString();
}

function formatPlain(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

const CASHFLOW_COLUMNS = [
  { key: "date", label: "Date", format: "date" },
  { key: "total", label: "Total", format: "money" },
  { key: "rental", label: "Rental", format: "money" },
  { key: "balance", label: "Balance", format: "money" },
  { key: "principal", label: "Principal", format: "money" },
] as const;

/** The cashflow rows of a result, or null when it is not a list of rows. */
function cashflowRows(label: string, value: unknown): Record<string, unknown>[] | null {
  if (label !== "cashflows" || !Array.isArray(value)) return null;
  return value.filter(
    (row): row is Record<string, unknown> => typeof row === "object" && row !== null && !Array.isArray(row),
  );
}

/** Cashflows as a small table instead of raw text. Presentation only. */
function CashflowTable({ rows }: { rows: Record<string, unknown>[] }) {
  return (
    <div className="history-table-wrap">
      <h2>Cashflows</h2>
      <table className="history-table">
        <thead>
          <tr>{CASHFLOW_COLUMNS.map((column) => <th key={column.key}>{column.label}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={index}>
              {CASHFLOW_COLUMNS.map((column) => (
                <td key={column.key}>{formatReportValue(row[column.key], column.format)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Search engines must not list shared deals: noindex while this page is open. */
function useNoIndex() {
  useEffect(() => {
    const existing = document.head.querySelector<HTMLMetaElement>('meta[name="robots"]');
    const previous = existing?.getAttribute("content") ?? null;
    const meta = existing ?? document.head.appendChild(document.createElement("meta"));
    meta.setAttribute("name", "robots");
    meta.setAttribute("content", "noindex");
    return () => {
      if (existing && previous !== null) existing.setAttribute("content", previous);
      else meta.remove();
    };
  }, []);
}

function Fields({ fields }: { fields: ReportField[] }) {
  return (
    <dl className="saved-results-preview">
      {fields.map((field) => (
        <div key={field.label}>
          <dt>{field.label}</dt>
          <dd>
            {formatReportValue(field.value, field.format, field.decimals)}
            {field.suffix && formatReportValue(field.value, field.format, field.decimals) !== "-" ? field.suffix : ""}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function SharedDealView({ deal }: { deal: SharedDeal }) {
  const report = calculatorReportFor(deal.calculatorType, deal.inputs, deal.results);
  return (
    <>
      <p className="shared-banner" role="note" style={{ padding: 12, border: "1px solid #c9d6cc", borderRadius: 8 }}>
        Read-only snapshot shared on {formatDate(deal.sharedAt)}. Expires {formatDate(deal.expiresAt)}. {SHARED_BANNER_NOTE}
      </p>
      <header className="page-heading">
        <p className="eyebrow">SHARED DEAL</p>
        <h1>{deal.title}</h1>
        <p>{deal.calculatorType}</p>
      </header>
      <section className="saved-calculation-card">
        {report ? (
          <>
            <h2>Inputs</h2>
            <Fields fields={report.inputs} />
            <h2>Results</h2>
            <Fields fields={report.results} />
            {(report.tables ?? []).map((table) => (
              <div key={table.title} className="history-table-wrap">
                <h2>{table.title}</h2>
                <table className="history-table">
                  <thead>
                    <tr>{table.columns.map((column) => <th key={column.key}>{column.label}</th>)}</tr>
                  </thead>
                  <tbody>
                    {table.rows.map((row, index) => (
                      <tr key={index}>
                        {table.columns.map((column) => (
                          <td key={column.key}>{formatReportValue(row[column.key], column.format, column.decimals)}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
                {table.note ? <p>{table.note}</p> : null}
              </div>
            ))}
            {report.disclaimer ? <p>{report.disclaimer}</p> : null}
          </>
        ) : (
          <>
            <h2>Inputs</h2>
            <dl className="saved-results-preview">
              {Object.entries(deal.inputs).map(([label, value]) => (
                <div key={label}><dt>{label}</dt><dd>{formatPlain(value)}</dd></div>
              ))}
            </dl>
            <h2>Results</h2>
            <dl className="saved-results-preview">
              {Object.entries(deal.results)
                .filter(([label, value]) => cashflowRows(label, value) === null)
                .map(([label, value]) => (
                  <div key={label}><dt>{label}</dt><dd>{formatPlain(value)}</dd></div>
                ))}
            </dl>
            {Object.entries(deal.results).map(([label, value]) => {
              const rows = cashflowRows(label, value);
              return rows ? <CashflowTable key={label} rows={rows} /> : null;
            })}
          </>
        )}
      </section>
    </>
  );
}

type State = { kind: "loading" } | { kind: "ready"; deal: SharedDeal } | { kind: "unavailable" };

export default function SharedLinkPage() {
  const { hash } = useLocation();
  const [state, setState] = useState<State>({ kind: "loading" });
  useNoIndex();

  useEffect(() => {
    let active = true;
    const token = readShareTokenFromHash(hash);
    if (!token) {
      setState({ kind: "unavailable" });
      return;
    }
    setState({ kind: "loading" });
    openShareLink(token)
      .then((deal) => {
        if (active) setState(deal ? { kind: "ready", deal } : { kind: "unavailable" });
      })
      .catch(() => {
        if (active) setState({ kind: "unavailable" });
      });
    return () => {
      active = false;
    };
  }, [hash]);

  return (
    <div className="standard-page">
      {state.kind === "loading" ? (
        <p role="status">Opening the shared deal…</p>
      ) : state.kind === "ready" ? (
        <SharedDealView deal={state.deal} />
      ) : (
        <section className="empty-state">
          <h1>{LINK_NOT_AVAILABLE}</h1>
        </section>
      )}
    </div>
  );
}
