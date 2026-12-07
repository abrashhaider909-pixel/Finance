import { useEffect, useRef, useState } from "react";
import { localToday } from "../lib/hijri";
import { PK_RATES_DATA, type PkRatesData } from "../lib/pkRatesData";
import {
  RATE_ALERTS_TEXT as T,
  anyOld,
  changesSince,
  floatingDealsLine,
  latestRows,
  readSeen,
  saveStartingPoint,
  snapshotOf,
  writeSeen,
  type DealLike,
} from "../lib/rateAlerts";
import { RATE_ALERTS_ON } from "../lib/rateAlertsSwitch";
import "./RateAlertsCard.css";

/**
 * RATES-ALERTS: the Dashboard card "Pakistan rates: what changed". Browser only: it reads and writes
 * only "noorfinance-rates-seen-v1", never makes a request, and saves nothing with a deal. With the
 * kill switch off it renders nothing and writes nothing.
 */
export default function RateAlertsCard({
  deals,
  data = PK_RATES_DATA,
  today,
}: {
  /** The deals the Dashboard already loads; only read, for the saved floating-rent deals line. */
  deals: readonly DealLike[];
  /** For tests only: other data than the shipped file. */
  data?: PkRatesData;
  /** For tests only: "YYYY-MM-DD". Defaults to the user's local date. */
  today?: string;
}) {
  const [seen, setSeen] = useState(() => (RATE_ALERTS_ON ? readSeen() : null));
  const [firstVisit] = useState(() => RATE_ALERTS_ON && seen === null);
  const [marked, setMarked] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    // Save the starting point once, only when nothing is stored (saveStartingPoint checks again).
    if (!RATE_ALERTS_ON || started.current) return;
    started.current = true;
    saveStartingPoint(data);
  }, [data]);

  if (!RATE_ALERTS_ON) return null;

  const day = today ?? localToday();
  const report = seen ? changesSince(seen, data) : null;
  const dealsLine = floatingDealsLine(deals, data);

  function gotIt() {
    const now = snapshotOf(data);
    writeSeen(now);
    setSeen(now);
    setMarked(true);
  }

  return (
    <section className="rate-alerts" aria-labelledby="rate-alerts-title">
      <h2 id="rate-alerts-title" className="rate-alerts-heading">{T.heading}</h2>
      {firstVisit || !report ? (
        <>
          <p className="rate-alerts-text">{T.firstVisit}</p>
          <div className="rate-alerts-lines">
            {latestRows(data).map((row) => <p key={row.label} className="rate-alerts-line">{T.latestLine(row.label, row.value, row.direction)}</p>)}
          </div>
        </>
      ) : report.changes.length ? (
        <>
          <p className="rate-alerts-text">{T.sinceLastLook}</p>
          <div className="rate-alerts-lines">
            {report.changes.map((change) => <p key={change.label} className="rate-alerts-line rate-alerts-change">{T.changeLine(change)}</p>)}
          </div>
          <button type="button" className="rate-alerts-button" onClick={gotIt}>{T.gotIt}</button>
        </>
      ) : report.dateOnly && report.latestAsOf ? (
        <>
          <p className="rate-alerts-text">{T.dateOnly(report.latestAsOf)}</p>
          <button type="button" className="rate-alerts-button" onClick={gotIt}>{T.gotIt}</button>
        </>
      ) : (
        <p className="rate-alerts-text">{report.latestAsOf ? T.noChange(report.latestAsOf) : T.noChangeNoDate}</p>
      )}
      {marked ? <p className="rate-alerts-marked" role="status">{T.marked}</p> : null}
      {anyOld(data, day) ? <p className="rate-alerts-old">{T.old}</p> : null}
      {dealsLine ? <p className="rate-alerts-text">{dealsLine}</p> : null}
      <p className="rate-alerts-note">{T.source}</p>
      <p className="rate-alerts-note">{T.storage}</p>
      <p className="rate-alerts-note">{T.advice}</p>
    </section>
  );
}
