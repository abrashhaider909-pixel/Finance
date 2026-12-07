import { useMemo, useState, type FormEvent } from "react";
import { Navigate } from "react-router-dom";
import CalculatorLayout from "../components/CalculatorLayout";
import PlanGate from "../components/PlanGate";
import SaveCalculationButton from "../components/SaveCalculationButton";
import ActionBar from "../features/phase18/components/ActionBar";
import { useVault } from "../features/phase18/hooks/useVault";
import { useCalculatorAccess } from "../hooks/useCalculatorAccess";
import { downloadCsv } from "../lib/csvExport";
import { FAMILY_TOOLS_ON } from "../lib/familyToolsSwitch";
import {
  DEFAULT_KG,
  FOODS,
  GIFTS_MAX,
  GIVING_CURRENCIES,
  GIVING_TEXT as T,
  fitranaErrors,
  fitranaResult,
  giftErrors,
  monthGifts,
  monthSummary,
  readSadaqah,
  writeSadaqah,
  type Food,
  type FitranaText,
  type SadaqahState,
} from "../lib/giving";
import { fitranaReport, sadaqahPlanReport } from "../lib/givingReport";
import { downloadReport } from "../lib/pdfReport";
import { downloadXlsx, xlsxFileName } from "../lib/xlsxExport";
import type { Currency } from "../lib/zakat";
import "./family.css";

/** FD-1B: /calculators/fitrana-sadaqah. Basic plan with the one free calculation. Kill switch off: back to /calculators. */
export default function GivingRoute() {
  if (!FAMILY_TOOLS_ON) return <Navigate to="/calculators" replace />;
  return (
    <PlanGate>
      <CalculatorLayout title={T.title} description={T.description}>
        <GivingCalculator />
      </CalculatorLayout>
    </PlanGate>
  );
}

const money = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function thisMonth(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

function today(now = new Date()): string {
  return `${thisMonth(now)}-${String(now.getDate()).padStart(2, "0")}`;
}

export function GivingCalculator() {
  const [tab, setTab] = useState<"fitrana" | "sadaqah">("fitrana");
  const { consumeFreeCalculation, freeCalculationsUsed, isFree } = useCalculatorAccess();
  const freeLimitReached = isFree && freeCalculationsUsed >= 1;
  return (
    <div className="special-calculator family-tool">
      <div className="family-tabs" role="group" aria-label={T.tabsLabel}>
        {(["fitrana", "sadaqah"] as const).map((item) => (
          <button key={item} type="button" aria-pressed={tab === item} className={tab === item ? "is-on" : undefined} onClick={() => setTab(item)}>
            {T.tabs[item]}
          </button>
        ))}
      </div>
      {tab === "fitrana" ? (
        <Fitrana isFree={isFree} freeLimitReached={freeLimitReached} consume={consumeFreeCalculation} />
      ) : (
        <Sadaqah isFree={isFree} freeLimitReached={freeLimitReached} consume={consumeFreeCalculation} />
      )}
      <p className="family-advice">{T.advice}</p>
    </div>
  );
}

type Access = { isFree: boolean; freeLimitReached: boolean; consume: () => boolean };

function Fitrana({ isFree, freeLimitReached, consume }: Access) {
  const F = T.fitrana;
  const { deals: vaultDeals } = useVault();
  const [people, setPeople] = useState("1");
  const [currency, setCurrency] = useState<Currency>("PKR");
  const [kg, setKg] = useState<Record<Food, string>>({ ...DEFAULT_KG });
  const [price, setPrice] = useState<Record<Food, string>>({ wheat: "", barley: "", dates: "", raisins: "" });
  const [payBy, setPayBy] = useState<Food>("wheat");
  const [hasCalculated, setHasCalculated] = useState(false);

  const text: FitranaText = { people, kg, price };
  const errors = fitranaErrors(text);
  const valid = errors.length === 0;
  const result = valid ? fitranaResult(text) : null;
  const showResults = valid && !(isFree && !hasCalculated);
  const count = Number(people);

  const savedInputs = useMemo(() => {
    const values: Record<string, unknown> = { people: count, currency, payBy };
    for (const food of FOODS) {
      values[`${food}Kg`] = Number(kg[food]);
      values[`${food}Price`] = price[food].trim() ? Number(price[food]) : null;
    }
    return values;
  }, [count, currency, payBy, kg, price]);
  const savedResults = useMemo(() => {
    if (!result) return {};
    const values: Record<string, unknown> = { payByPerPerson: result.perPerson[payBy], payByTotal: result.total[payBy] };
    for (const food of FOODS) {
      values[`${food}PerPerson`] = result.perPerson[food];
      values[`${food}Total`] = result.total[food];
    }
    return values;
  }, [result, payBy]);
  const canSave = showResults && result !== null && result.total[payBy] !== null;

  function calculate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!valid) return;
    if (!consume()) return;
    setHasCalculated(true);
  }

  function report() {
    if (!canSave) throw new Error(F.choosePrice);
    return fitranaReport(savedInputs, savedResults);
  }

  return (
    <section aria-label={T.tabs.fitrana}>
      <p className="family-note">{F.intro}</p>
      <p className="family-note">{F.kgNote}</p>
      <form className="panel inputs special-calculator-inputs" onSubmit={calculate}>
        <label>{F.fields.people}
          <input type="number" min="1" max="50" step="1" value={people} disabled={freeLimitReached} onChange={(event) => setPeople(event.target.value)} />
        </label>
        <label>{F.fields.currency}
          <select value={currency} disabled={freeLimitReached} onChange={(event) => setCurrency(event.target.value as Currency)}>
            {GIVING_CURRENCIES.map((code) => <option key={code} value={code}>{code}</option>)}
          </select>
        </label>
        <div className="family-foods">
          {FOODS.map((food) => (
            <div key={food} className="family-food">
              <label>{F.fields.kg(F.foods[food])}
                <input type="number" min="0" step="0.01" value={kg[food]} disabled={freeLimitReached} onChange={(event) => setKg({ ...kg, [food]: event.target.value })} />
              </label>
              <label>{F.fields.price(F.foods[food])}
                <input type="number" min="0" step="0.01" value={price[food]} disabled={freeLimitReached} onChange={(event) => setPrice({ ...price, [food]: event.target.value })} />
              </label>
            </div>
          ))}
        </div>
        <label>{F.fields.payBy}
          <select value={payBy} disabled={freeLimitReached} onChange={(event) => setPayBy(event.target.value as Food)}>
            {FOODS.map((food) => <option key={food} value={food}>{F.foods[food]}</option>)}
          </select>
        </label>
        <button className="go" type="submit" disabled={!valid || freeLimitReached}>{F.save}</button>
      </form>

      {!valid ? (
        <ul className="calculator-validation" role="alert">{errors.map((error) => <li key={error}>{error}</li>)}</ul>
      ) : null}
      {valid && isFree && !hasCalculated ? <p className="calculator-validation">Calculate once to use your free calculation.</p> : null}

      {showResults && result ? (
        <>
          <div className="table-wrap">
            <table className="family-table">
              <thead>
                <tr><th>{F.fields.payBy}</th><th>{F.perPerson}</th><th>{F.total(count)}</th></tr>
              </thead>
              <tbody>
                {FOODS.map((food) => (
                  <tr key={food}>
                    <td>{F.foods[food]}</td>
                    {result.perPerson[food] === null ? (
                      <td colSpan={2}>{F.noPrice}</td>
                    ) : (
                      <>
                        <td>{currency} {money.format(result.perPerson[food] as number)}</td>
                        <td>{currency} {money.format(result.total[food] as number)}</td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <section className="special-calculator-summary" aria-label="Fitrana results">
            <article className="panel special-calculator-metric">
              <span>{F.payByTotal}</span>
              <strong>{result.total[payBy] === null ? "-" : `${currency} ${money.format(result.total[payBy] as number)}`}</strong>
            </article>
          </section>
          {result.total[payBy] === null ? <p className="family-message">{F.choosePrice}</p> : null}
        </>
      ) : null}

      <SaveCalculationButton
        calculatorType="Fitrana"
        inputs={savedInputs}
        results={savedResults}
        disabled={!canSave}
        onExportPdf={async () => downloadReport(report())}
        onExportCsv={() => downloadCsv(report(), "fitrana")}
        onExportXlsx={async () => downloadXlsx(report(), xlsxFileName("fitrana"))}
      />
      {canSave ? <ActionBar dealType="Fitrana" vaultDealCount={vaultDeals.length} inputs={savedInputs} results={savedResults} /> : null}
    </section>
  );
}

function Sadaqah({ isFree, freeLimitReached, consume }: Access) {
  const S = T.sadaqah;
  const { deals: vaultDeals } = useVault();
  const [state, setState] = useState<SadaqahState>(() => readSadaqah());
  const [month, setMonth] = useState(thisMonth());
  const [targetText, setTargetText] = useState(() => (state.monthlyTarget === null ? "" : String(state.monthlyTarget)));
  const [gift, setGift] = useState({ date: today(), amount: "", note: "" });
  const [errors, setErrors] = useState<string[]>([]);

  const summary = monthSummary(state, month);
  const gifts = monthGifts(state, month);
  const locked = freeLimitReached;

  function persist(next: SadaqahState) {
    setState(next);
    if (writeSadaqah(next) !== "ok") setErrors([S.errors.blocked]);
  }

  function setTarget(value: string) {
    setTargetText(value);
    if (!value.trim()) {
      setErrors([]);
      persist({ ...state, monthlyTarget: null });
      return;
    }
    const target = Number(value);
    if (!Number.isFinite(target) || target < 0) {
      setErrors([S.errors.target]);
      return;
    }
    setErrors([]);
    persist({ ...state, monthlyTarget: target });
  }

  function addGift(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const problems = giftErrors(gift, state.gifts.length);
    if (problems.length) {
      setErrors(problems);
      return;
    }
    if (!consume()) return;
    setErrors([]);
    const id = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `gift-${Date.now()}-${state.gifts.length}`;
    persist({ ...state, gifts: [...state.gifts, { id, date: gift.date, amount: Math.round(Number(gift.amount) * 100) / 100, note: gift.note.trim() }] });
    setGift({ ...gift, amount: "", note: "" });
  }

  function removeGift(id: string) {
    persist({ ...state, gifts: state.gifts.filter((item) => item.id !== id) });
  }

  const savedInputs = useMemo(() => ({ month, currency: state.currency, monthlyTarget: state.monthlyTarget }), [month, state.currency, state.monthlyTarget]);
  const savedResults = useMemo(
    () => ({ given: summary.given, giftCount: summary.giftCount, remaining: summary.remaining, percentOfTarget: summary.percentOfTarget }),
    [summary.given, summary.giftCount, summary.remaining, summary.percentOfTarget],
  );
  const show = (value: number | null) => (value === null ? "-" : `${state.currency} ${money.format(value)}`);
  const report = () => sadaqahPlanReport(savedInputs, savedResults);

  return (
    <section aria-label={T.tabs.sadaqah}>
      <p className="family-note">{S.intro}</p>
      <p className="family-note">{S.storage}</p>
      <div className="panel inputs special-calculator-inputs">
        <label>{S.fields.currency}
          <select value={state.currency} disabled={locked} onChange={(event) => persist({ ...state, currency: event.target.value as Currency })}>
            {GIVING_CURRENCIES.map((code) => <option key={code} value={code}>{code}</option>)}
          </select>
        </label>
        <label>{S.fields.target}
          <input type="number" min="0" step="0.01" value={targetText} disabled={locked} onChange={(event) => setTarget(event.target.value)} />
        </label>
        <label>{S.fields.month}
          <input type="month" value={month} onChange={(event) => setMonth(event.target.value || thisMonth())} />
        </label>
      </div>
      <form className="panel inputs special-calculator-inputs" onSubmit={addGift} noValidate>
        <label>{S.fields.date}
          <input type="date" value={gift.date} disabled={locked} onChange={(event) => setGift({ ...gift, date: event.target.value })} />
        </label>
        <label>{S.fields.amount}
          <input type="number" min="0.01" step="0.01" value={gift.amount} disabled={locked} onChange={(event) => setGift({ ...gift, amount: event.target.value })} />
        </label>
        <label>{S.fields.note}
          <input type="text" maxLength={200} value={gift.note} disabled={locked} onChange={(event) => setGift({ ...gift, note: event.target.value })} />
        </label>
        <button className="go" type="submit" disabled={locked || state.gifts.length >= GIFTS_MAX}>{S.add}</button>
      </form>
      {errors.length ? <ul className="calculator-validation" role="alert">{errors.map((error) => <li key={error}>{error}</li>)}</ul> : null}
      {isFree && locked ? <p className="calculator-validation">The free plan includes one calculation. Upgrade to continue.</p> : null}

      <section className="special-calculator-summary" aria-label="Sadaqah results">
        <article className="panel special-calculator-metric"><span>{S.given}</span><strong>{show(summary.given)}</strong></article>
        <article className="panel special-calculator-metric"><span>{S.count}</span><strong>{summary.giftCount}</strong></article>
        <article className="panel special-calculator-metric"><span>{S.left}</span><strong>{show(summary.remaining)}</strong></article>
        <article className="panel special-calculator-metric"><span>{S.percent}</span><strong>{summary.percentOfTarget === null ? "-" : `${money.format(summary.percentOfTarget)}%`}</strong></article>
      </section>
      {gifts.length ? (
        <ul className="family-gifts" aria-label={S.count}>
          {gifts.map((item) => (
            <li key={item.id}>
              <span>{item.date}</span>
              <strong>{show(item.amount)}</strong>
              {item.note ? <span>{item.note}</span> : null}
              <button type="button" disabled={locked} onClick={() => removeGift(item.id)}>{S.remove}</button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="family-note">{S.none}</p>
      )}

      <SaveCalculationButton
        calculatorType="Sadaqah Plan"
        inputs={savedInputs}
        results={savedResults}
        disabled={summary.giftCount === 0}
        onExportPdf={async () => downloadReport(report())}
        onExportCsv={() => downloadCsv(report(), "sadaqah")}
        onExportXlsx={async () => downloadXlsx(report(), xlsxFileName("sadaqah"))}
      />
      {summary.giftCount ? <ActionBar dealType="Sadaqah Plan" vaultDealCount={vaultDeals.length} inputs={savedInputs} results={savedResults} /> : null}
    </section>
  );
}
