import { useId } from "react";
import { localToday } from "../lib/hijri";
import { PK_RATES_DATA, type PkRatesData } from "../lib/pkRatesData";
import {
  PK_RATES_TEXT as T,
  fillValue,
  isUsablePercent,
  kiborRateState,
  policyRateState,
  type PkRateState,
} from "../lib/pkRates";
import "./PkRatesCard.css";

/**
 * PK-1: "Pakistan rates (for reference)". Shows the hand-typed policy rate and KIBOR (bid and offer),
 * each with its as-of date and source. With onUse, each usable KIBOR row has a "Use this rate" button
 * that passes the OFFER value (as stored) to the page; the page decides which field it fills. The
 * policy rate never has a button. Nothing is fetched, saved or exported.
 *
 * Plain markup on purpose: no form, no label, no aria-label, no alert/status/note role, no article,
 * table or list, so it never changes how the page's existing fields and messages are found.
 */
export default function PkRatesCard({
  onUse,
  disabled = false,
  place,
  data = PK_RATES_DATA,
  today,
}: {
  /** Called with the KIBOR offer as text (for example "12.51"). Without it the card has no buttons. */
  onUse?: (value: string) => void;
  disabled?: boolean;
  /** Which page shows the card: picks the line about what the button fills (and, on the Risk Lab, the examples note). */
  place?: "mortgage" | "riskLab";
  /** For tests only: other data than the shipped file. */
  data?: PkRatesData;
  /** For tests only: "YYYY-MM-DD". Defaults to the user's local date. */
  today?: string;
}) {
  const baseId = useId();
  if (!data.showCard) return null;
  const hint = !onUse ? undefined : place === "mortgage" ? T.mortgageHint : place === "riskLab" ? T.riskLabHint : undefined;
  const note = place === "riskLab" ? T.riskLabSampleNote : undefined;
  const day = today ?? localToday();
  const policy = data.policyRate;
  const policyState = policyRateState(policy.percent, policy.asOf, day, data.staleAfterDays.policy);
  const kiborStates = data.kibor.map((row) => kiborRateState(row.bid, row.offer, row.asOf, day, data.staleAfterDays.kibor));
  const noneSet = policyState === "unset" && kiborStates.every((state) => state === "unset");
  const headingId = `${baseId}-heading`;

  return (
    <section className="pk-rates" aria-labelledby={headingId}>
      <h3 id={headingId} className="pk-rates-heading">{T.heading}</h3>
      <p className="pk-rates-intro">{T.intro}</p>
      {hint ? <p className="pk-rates-hint">{hint}</p> : null}
      {note ? <p className="pk-rates-hint">{note}</p> : null}
      {noneSet ? <p className="pk-rates-warning">{T.noneSet}</p> : null}
      <div className="pk-rates-rows">
        <div className="pk-rates-row">
          <span className="pk-rates-name">{T.policyLabel}</span>
          {isUsablePercent(policy.percent) ? <strong className="pk-rates-value">{T.value(policy.percent)}</strong> : <strong className="pk-rates-value">{T.notSet}</strong>}
          <RowDetails state={policyState} asOf={policy.asOf} source={policy.source} staleAfterDays={data.staleAfterDays.policy} />
          {policyState !== "unset" ? <small className="pk-rates-meta">{T.policyNote}</small> : null}
        </div>
        {data.kibor.map((row, index) => {
          const state = kiborStates[index];
          const nameId = `${baseId}-kibor-${row.months}`;
          const usable = (state === "ok" || state === "old") && isUsablePercent(row.offer);
          return (
            <div className="pk-rates-row" key={row.months}>
              <span className="pk-rates-name" id={nameId}>{T.kiborLabel(row.months)}</span>
              {isUsablePercent(row.offer) ? (
                <>
                  <strong className="pk-rates-value">{T.offer(row.offer)}</strong>
                  <span className="pk-rates-bid">{isUsablePercent(row.bid) ? T.bid(row.bid) : T.bidNotSet}</span>
                </>
              ) : (
                <strong className="pk-rates-value">{T.notSet}</strong>
              )}
              <RowDetails state={state} asOf={row.asOf} source={row.source} staleAfterDays={data.staleAfterDays.kibor} />
              {onUse && usable ? (
                <button
                  type="button"
                  className="pk-rates-use"
                  aria-describedby={nameId}
                  disabled={disabled}
                  onClick={() => onUse(fillValue(row.offer as number))}
                >
                  {T.use}
                </button>
              ) : null}
            </div>
          );
        })}
      </div>
      <p className="pk-rates-advice">{T.advice}</p>
    </section>
  );
}

function RowDetails({
  state,
  asOf,
  source,
  staleAfterDays,
}: {
  state: PkRateState;
  asOf: string | null;
  source: string | null;
  staleAfterDays: number;
}) {
  if (state === "unset") return null;
  const dateShown = state !== "badDate" && asOf !== null;
  return (
    <>
      {dateShown ? <small className="pk-rates-meta">{T.asOf(asOf)}</small> : null}
      {source && source.trim() ? <small className="pk-rates-meta">{T.source(source.trim())}</small> : null}
      {state === "badDate" ? <small className="pk-rates-warning">{T.badDate}</small> : null}
      {state === "badNumbers" ? <small className="pk-rates-warning">{T.badNumbers}</small> : null}
      {state === "old" ? <small className="pk-rates-warning">{T.old(staleAfterDays)}</small> : null}
    </>
  );
}
