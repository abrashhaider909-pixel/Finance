import { useMemo, useState } from "react";
import { Navigate } from "react-router-dom";
import CalculatorLayout from "../components/CalculatorLayout";
import PlanGate from "../components/PlanGate";
import SaveCalculationButton from "../components/SaveCalculationButton";
import ActionBar from "../features/phase18/components/ActionBar";
import { useVault } from "../features/phase18/hooks/useVault";
import { downloadCsv } from "../lib/csvExport";
import { FAMILY_TOOLS_ON } from "../lib/familyToolsSwitch";
import { FARAID_TEXT as T, amountEachText, faraid, shownQuestions, type Deceased, type FaraidHeirs, type FaraidInput, type QuestionId } from "../lib/faraid";
import { faraidReport } from "../lib/faraidReport";
import { downloadReport } from "../lib/pdfReport";
import { downloadXlsx, xlsxFileName } from "../lib/xlsxExport";
import "./family.css";

/** FD-1A: /calculators/faraid. Pro plan (the existing PlanGate). Kill switch off: back to /calculators. */
export default function FaraidRoute() {
  if (!FAMILY_TOOLS_ON) return <Navigate to="/calculators" replace />;
  return (
    <PlanGate requiredLevel="pro">
      <CalculatorLayout title={T.title} description={T.description}>
        <FaraidCalculator />
      </CalculatorLayout>
    </PlanGate>
  );
}

const money = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const percent = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Blank text counts as `blank`; anything else must be a number. */
function parse(text: string, blank: number): number {
  return text.trim() === "" ? blank : Number(text);
}

type CountKey = "sons" | "daughters" | "fullBrothers" | "fullSisters";

export function FaraidCalculator() {
  const { deals: vaultDeals } = useVault();
  const [deceased, setDeceased] = useState<Deceased>("man");
  const [estate, setEstate] = useState("1250000");
  const [funeralCosts, setFuneralCosts] = useState("10000");
  const [debts, setDebts] = useState("40000");
  const [bequest, setBequest] = useState("");
  const [bequestNotToHeir, setBequestNotToHeir] = useState(false);
  const [husband, setHusband] = useState("0");
  const [wives, setWives] = useState("1");
  const [counts, setCounts] = useState<Record<CountKey, string>>({ sons: "2", daughters: "1", fullBrothers: "0", fullSisters: "0" });
  const [father, setFather] = useState("0");
  const [mother, setMother] = useState("0");
  const [answers, setAnswers] = useState<Partial<Record<QuestionId, boolean>>>({});

  const heirs: FaraidHeirs = {
    husband: deceased === "woman" ? parse(husband, 0) : 0,
    wives: deceased === "man" ? parse(wives, 0) : 0,
    sons: parse(counts.sons, 0),
    daughters: parse(counts.daughters, 0),
    father: parse(father, 0),
    mother: parse(mother, 0),
    fullBrothers: parse(counts.fullBrothers, 0),
    fullSisters: parse(counts.fullSisters, 0),
  };
  const input: FaraidInput = {
    deceased,
    estate: parse(estate, Number.NaN),
    funeralCosts: parse(funeralCosts, 0),
    debts: parse(debts, 0),
    bequest: parse(bequest, 0),
    bequestNotToHeir,
    heirs,
    answers,
  };
  const key = JSON.stringify(input);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const result = useMemo(() => faraid(input), [key]);
  const questions = shownQuestions(heirs).filter(() => result.status !== "invalid");

  const ok = result.status === "ok" ? result : null;
  const savedInputs = useMemo(
    () => ({
      deceased,
      estate: input.estate,
      funeralCosts: input.funeralCosts,
      debts: input.debts,
      bequest: input.bequest,
      bequestNotToHeir,
      ...heirs,
      school: "hanafi",
      rulesVersion: 1,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key],
  );
  const savedResults = useMemo(
    () =>
      ok
        ? {
            netEstate: ok.netEstate,
            bequestUsed: ok.bequestUsed,
            shared: ok.shared,
            bequestCapped: ok.bequestCapped,
            awl: ok.awl,
            radd: ok.radd,
            shares: ok.shares,
          }
        : {},
    [ok],
  );

  function report() {
    if (!ok) throw new Error("Complete the form to see the shares before exporting.");
    return faraidReport(savedInputs, savedResults);
  }

  const setCount = (field: CountKey, value: string) => setCounts((current) => ({ ...current, [field]: value }));
  const yesNo = (value: string, onChange: (next: string) => void, label: string) => (
    <label>{label}
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="0">{T.no}</option>
        <option value="1">{T.yes}</option>
      </select>
    </label>
  );
  const countField = (field: CountKey) => (
    <label>{T.fields[field]}
      <input type="number" min="0" max="30" step="1" value={counts[field]} onChange={(event) => setCount(field, event.target.value)} />
    </label>
  );

  return (
    <div className="special-calculator family-tool">
      <p className="family-note">{T.school}</p>
      <p className="family-note">{T.order}</p>
      <form className="panel inputs special-calculator-inputs" onSubmit={(event) => event.preventDefault()}>
        <label>{T.fields.deceased}
          <select value={deceased} onChange={(event) => setDeceased(event.target.value as Deceased)}>
            <option value="man">{T.deceased.man}</option>
            <option value="woman">{T.deceased.woman}</option>
          </select>
        </label>
        <label>{T.fields.estate}
          <input type="number" min="0" step="0.01" value={estate} onChange={(event) => setEstate(event.target.value)} />
        </label>
        <label>{T.fields.funeralCosts}
          <input type="number" min="0" step="0.01" value={funeralCosts} onChange={(event) => setFuneralCosts(event.target.value)} />
        </label>
        <label>{T.fields.debts}
          <input type="number" min="0" step="0.01" value={debts} onChange={(event) => setDebts(event.target.value)} />
        </label>
        <label>{T.fields.bequest}
          <input type="number" min="0" step="0.01" value={bequest} onChange={(event) => setBequest(event.target.value)} />
        </label>
        <label className="family-check">
          <input type="checkbox" checked={bequestNotToHeir} onChange={(event) => setBequestNotToHeir(event.target.checked)} />
          {T.fields.bequestNotToHeir}
        </label>
        {deceased === "woman" ? yesNo(husband, setHusband, T.fields.husband) : (
          <label>{T.fields.wives}
            <input type="number" min="0" max="4" step="1" value={wives} onChange={(event) => setWives(event.target.value)} />
          </label>
        )}
        {countField("sons")}
        {countField("daughters")}
        {yesNo(father, setFather, T.fields.father)}
        {yesNo(mother, setMother, T.fields.mother)}
        {countField("fullBrothers")}
        {countField("fullSisters")}
      </form>

      {questions.length ? (
        <section className="panel family-questions" aria-labelledby="faraid-questions-title">
          <h2 id="faraid-questions-title">{T.questionsTitle}</h2>
          <p className="family-note">{T.questionsHint}</p>
          {questions.map((id) => (
            <fieldset key={id} className="family-question">
              <legend>{T.questions[id]}</legend>
              {([true, false] as const).map((value) => (
                <label key={String(value)} className="family-check">
                  <input
                    type="radio"
                    name={`faraid-${id}`}
                    checked={answers[id] === value}
                    onChange={() => setAnswers((current) => ({ ...current, [id]: value }))}
                  />
                  {value ? T.yes : T.no}
                </label>
              ))}
            </fieldset>
          ))}
        </section>
      ) : null}

      {result.status === "invalid" ? (
        <ul className="calculator-validation" role="alert">
          {result.errors.map((error) => <li key={error}>{error}</li>)}
        </ul>
      ) : null}
      {result.status === "nothing" ? <p className="family-message" role="status">{T.nothing}</p> : null}
      {result.status === "unanswered" ? <p className="family-message" role="status">{T.answerQuestions}</p> : null}
      {result.status === "refused" ? (
        <div className="family-refused" role="alert">
          <strong>{T.notSupported}</strong>
          <p>{result.message}</p>
        </div>
      ) : null}

      {ok ? (
        <>
          <section className="special-calculator-summary" aria-label="Faraid results">
            <article className="panel special-calculator-metric"><span>{T.results.netEstate}</span><strong>{money.format(ok.netEstate)}</strong></article>
            <article className="panel special-calculator-metric"><span>{T.results.bequestUsed}</span><strong>{money.format(ok.bequestUsed)}</strong></article>
            <article className="panel special-calculator-metric"><span>{T.results.shared}</span><strong>{money.format(ok.shared)}</strong></article>
          </section>
          {ok.bequestCapped ? <p className="family-message">{T.bequestCapped}</p> : null}
          {ok.awl ? <p className="family-message">{T.awl}</p> : null}
          {ok.radd ? <p className="family-message">{T.radd}</p> : null}
          <div className="table-wrap">
            <table className="family-table">
              <thead>
                <tr>
                  <th>{T.columns.heir}</th>
                  <th>{T.columns.count}</th>
                  <th>{T.columns.fractionEach}</th>
                  <th>{T.columns.percentEach}</th>
                  <th>{T.columns.amountEach}</th>
                  <th>{T.columns.amountGroup}</th>
                  <th>{T.columns.note}</th>
                </tr>
              </thead>
              <tbody>
                {ok.shares.map((row) => (
                  <tr key={row.heir}>
                    <td>{T.heirNames[row.heir]}</td>
                    <td>{row.count}</td>
                    <td>{row.fractionEach}</td>
                    <td>{percent.format(row.percentEach)}%</td>
                    <td>{amountEachText(row, (value) => money.format(value))}</td>
                    <td>{money.format(row.amountGroup)}</td>
                    <td>{row.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="family-note">{T.rounding}</p>
        </>
      ) : null}
      <p className="family-advice">{T.advice}</p>

      <SaveCalculationButton
        calculatorType="Faraid"
        inputs={savedInputs}
        results={savedResults}
        disabled={!ok}
        onExportPdf={async () => downloadReport(report())}
        onExportCsv={() => downloadCsv(report(), "faraid")}
        onExportXlsx={async () => downloadXlsx(report(), xlsxFileName("faraid"))}
      />
      {ok ? <ActionBar dealType="Faraid" vaultDealCount={vaultDeals.length} inputs={savedInputs} results={savedResults} /> : null}
    </div>
  );
}
