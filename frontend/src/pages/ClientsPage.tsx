import { useState } from "react";
import { Link, Navigate } from "react-router-dom";
import PlanGate from "../components/PlanGate";
import ProtectedRoute from "../components/ProtectedRoute";
import RequireAal2 from "../components/RequireAal2";
import { useVault, type VaultDeal } from "../features/phase18/hooks/useVault";
import { calculatorReportFor, hasCalculatorReport } from "../lib/calculatorReports";
import { CLIENTS_TEXT as T, groupByClient, withClient, withoutClient, clientNameErrors } from "../lib/clients";
import { CLIENTS_ON } from "../lib/clientsSwitch";
import { downloadReport } from "../lib/pdfReport";
import "./ClientsPage.css";

/**
 * CLIENTS-1: /clients. Signed in (same checks as /account) and Pro only (the existing PlanGate).
 * With the kill switch off it goes to the Dashboard.
 */
export default function ClientsRoute() {
  if (!CLIENTS_ON) return <Navigate to="/dashboard" replace />;
  return (
    <ProtectedRoute>
      <RequireAal2>
        <PlanGate requiredLevel="pro">
          <ClientsPage />
        </PlanGate>
      </RequireAal2>
    </ProtectedRoute>
  );
}

type Note = { kind: "ok" | "error"; text: string } | null;

/** The page. Its only writes are the existing updateDeal(id, { tags }) calls. */
export function ClientsPage() {
  const { deals, loading, error, updateDeal, canEdit, scope, scopeLabel } = useVault();
  const [note, setNote] = useState<Note>(null);
  const [busy, setBusy] = useState(false);
  const [names, setNames] = useState<Record<string, string>>({});
  const [renames, setRenames] = useState<Record<string, string>>({});
  const { clients, unassigned } = groupByClient(deals);

  async function change(deal: VaultDeal, tags: string[], ok: string) {
    setBusy(true);
    setNote(null);
    try {
      await updateDeal(deal.id, { tags });
      setNote({ kind: "ok", text: ok });
    } catch {
      setNote({ kind: "error", text: T.errors.save });
    } finally {
      setBusy(false);
    }
  }

  async function add(deal: VaultDeal) {
    const name = (names[deal.id] ?? "").trim();
    const result = withClient(deal.tags, name);
    if ("error" in result) {
      setNote({ kind: "error", text: result.error });
      return;
    }
    await change(deal, result.tags, T.messages.added(name));
    setNames((current) => ({ ...current, [deal.id]: "" }));
  }

  async function rename(from: string, list: VaultDeal[]) {
    const to = (renames[from] ?? "").trim();
    const problems = clientNameErrors(to);
    if (problems.length) {
      setNote({ kind: "error", text: problems[0] });
      return;
    }
    setBusy(true);
    setNote(null);
    let done = 0;
    let failed = 0;
    for (const deal of list) {
      const result = withClient(deal.tags, to);
      if (!canEdit(deal) || "error" in result) {
        failed += 1;
        continue;
      }
      try {
        await updateDeal(deal.id, { tags: result.tags });
        done += 1;
      } catch {
        failed += 1;
      }
    }
    setBusy(false);
    setRenames((current) => ({ ...current, [from]: "" }));
    setNote(failed ? { kind: "error", text: T.messages.renamedSome(done, failed) } : { kind: "ok", text: T.messages.renamed(done) });
  }

  async function download(deal: VaultDeal, name: string) {
    setNote(null);
    const report = calculatorReportFor(deal.calculator_type, deal.inputs, deal.results);
    if (!report) return;
    try {
      await downloadReport(CLIENTS_ON ? { ...report, preparedFor: name } : report);
      setNote({ kind: "ok", text: T.messages.downloaded });
    } catch {
      setNote({ kind: "error", text: T.errors.download });
    }
  }

  const existing = clients.map((client) => client.name);

  return (
    <section className="clients-page">
      <p><Link to="/dashboard">Back to Dashboard</Link></p>
      <h1>{T.title}</h1>
      <p className="clients-note">{T.intro}</p>
      <p className="clients-note clients-privacy">{T.privacy}</p>
      <p className="clients-note">{T.scope(scopeLabel(scope))}</p>
      <p className="clients-note">{T.branding} <Link to="/account/branding">PDF branding</Link></p>
      <p className="clients-note">{T.search}</p>

      {note ? <p className={note.kind === "ok" ? "clients-ok" : "clients-error"} role={note.kind === "ok" ? "status" : "alert"}>{note.text}</p> : null}
      {error ? <p className="clients-error">{error}</p> : null}

      {loading ? <p>{T.loading}</p> : !deals.length ? <p>{T.noDeals}</p> : (
        <>
          {!clients.length ? <p className="clients-note">{T.noClients}</p> : null}
          {clients.map((client) => (
            <section key={client.name} className="clients-client" aria-label={client.name}>
              <h2>{client.name} <span className="clients-count">{T.clientDeals(client.deals.length)}</span></h2>
              <ul className="clients-deals">
                {client.deals.map((deal) => (
                  <li key={deal.id}>
                    <span className="clients-deal-title">{deal.title}</span>
                    <span className="clients-deal-type">{deal.calculator_type}</span>
                    {hasCalculatorReport(deal.calculator_type) ? (
                      <button type="button" disabled={busy} onClick={() => void download(deal, client.name)}>{T.buttons.download(client.name)}</button>
                    ) : <span className="clients-note">{T.noReport}</span>}
                    {canEdit(deal) ? (
                      <button type="button" disabled={busy} onClick={() => void change(deal, withoutClient(deal.tags), T.messages.removed)}>{T.buttons.remove}</button>
                    ) : <span className="clients-note">{T.readOnly}</span>}
                  </li>
                ))}
              </ul>
              <div className="clients-rename">
                <label>{T.renameField(client.name)}
                  <input type="text" maxLength={100} value={renames[client.name] ?? ""} onChange={(event) => setRenames({ ...renames, [client.name]: event.target.value })} />
                </label>
                <button type="button" disabled={busy} onClick={() => void rename(client.name, client.deals)}>{T.buttons.rename}</button>
              </div>
            </section>
          ))}

          <section className="clients-client" aria-label={T.unassignedTitle}>
            <h2>{T.unassignedTitle}</h2>
            {!unassigned.length ? <p className="clients-note">{T.allAssigned}</p> : (
              <ul className="clients-deals">
                {unassigned.map((deal) => (
                  <li key={deal.id}>
                    <span className="clients-deal-title">{deal.title}</span>
                    <span className="clients-deal-type">{deal.calculator_type}</span>
                    {canEdit(deal) ? (
                      <>
                        <label>{T.clientField}
                          <input
                            type="text"
                            list="clients-existing"
                            maxLength={100}
                            value={names[deal.id] ?? ""}
                            onChange={(event) => setNames({ ...names, [deal.id]: event.target.value })}
                          />
                        </label>
                        <button type="button" disabled={busy} onClick={() => void add(deal)}>{T.buttons.add}</button>
                      </>
                    ) : <span className="clients-note">{T.readOnly}</span>}
                  </li>
                ))}
              </ul>
            )}
            <datalist id="clients-existing">
              {existing.map((name) => <option key={name} value={name} />)}
            </datalist>
          </section>
        </>
      )}
    </section>
  );
}
