import { useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { saveCalculation } from "./history";
import SaveCalculationButton from "../components/SaveCalculationButton";
import ZakatHistory from "../components/ZakatHistory";
import { useCalculatorAccess } from "../hooks/useCalculatorAccess";
import ActionBar from "../features/phase18/components/ActionBar";
import { useVault } from "../features/phase18/hooks/useVault";
import { downloadReport, type ReportData } from "../lib/pdfReport";
import { downloadCsv } from "../lib/csvExport";
import { downloadXlsx, xlsxFileName } from "../lib/xlsxExport";
import { zakatReport } from "../lib/calculatorReports";
import {
  CURRENCY_SYMBOLS,
  OTHER_ASSETS,
  SCHOOLS,
  amountError,
  assetBreakdown,
  calculateZakat,
  jewelleryError,
  metalValue,
  nisabBasis,
  roundedDeal,
  zakatRate,
  type Currency,
  type Metal,
  type NisabUnits,
  type School,
  type WeightUnit,
  type YearType,
  type ZakatInputs,
} from "../lib/zakat";
import {
  LOCAL_HIJRI_DATES,
  gregorianText,
  hawlStartError,
  hijriText,
  localToday,
  nextHijriYear,
  nextSolarYear,
  type LocalHijriDate,
} from "../lib/hijri";
import { loadMetalQuote, pricesPerGram, quoteSource, type MetalQuote } from "../lib/metalPrices";
import { ZAKAT, formLabel } from "../lib/glossary";

/** What is typed in the number fields. */
type Amounts = {
  goldValue: string;
  silverValue: string;
  cashSavings: string;
  inventory: string;
  receivables: string;
  businessReceivables: string;
  shares: string;
  foreignCurrency: string;
  crypto: string;
  rentalIncome: string;
  jewellery: string;
  bankDeduction: string;
  debtsOwed: string;
  goldPricePerGram: string;
  silverPricePerGram: string;
  goldWeight: string;
  silverWeight: string;
};

type Entry = "value" | "weight";

const BREAKDOWN_LABELS = {
  goldValue: "Gold",
  silverValue: "Silver",
  cashSavings: ZAKAT.fields.cashSavings.label,
  inventory: ZAKAT.fields.inventory.label,
  receivables: ZAKAT.fields.receivables.label,
  businessReceivables: ZAKAT.fields.businessReceivables.label,
  shares: ZAKAT.fields.shares.label,
  foreignCurrency: ZAKAT.fields.foreignCurrency.label,
  crypto: ZAKAT.fields.crypto.label,
  rentalIncome: ZAKAT.fields.rentalIncome.label,
};
const METALS: Metal[] = ["gold", "silver"];

const amountFormat = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const initialInputs: Amounts = {
  goldValue: "0",
  silverValue: "0",
  cashSavings: "0",
  inventory: "0",
  receivables: "0",
  businessReceivables: "0",
  shares: "0",
  foreignCurrency: "0",
  crypto: "0",
  rentalIncome: "0",
  jewellery: "0",
  bankDeduction: "0",
  debtsOwed: "0",
  goldPricePerGram: "0",
  silverPricePerGram: "0",
  goldWeight: "0",
  silverWeight: "0",
};

const assetFields: { key: keyof Amounts; label: string; help?: string }[] = [
  { key: "cashSavings", label: formLabel(ZAKAT.fields.cashSavings) },
  {
    key: "inventory",
    label: formLabel(ZAKAT.fields.inventory),
    help: "Value business inventory at its current selling (market) price.",
  },
  { key: "receivables", label: formLabel(ZAKAT.fields.receivables) },
  {
    key: "businessReceivables",
    label: formLabel(ZAKAT.fields.businessReceivables),
    help: "Money customers owe the business that you expect to be paid. Enter each amount only once, not in both Debts owed to you and Business receivables.",
  },
  { key: "shares", label: formLabel(ZAKAT.fields.shares), help: "Their market value today." },
  {
    key: "foreignCurrency",
    label: formLabel(ZAKAT.fields.foreignCurrency),
    help: "Its value today in the currency chosen at the top.",
  },
  { key: "crypto", label: formLabel(ZAKAT.fields.crypto), help: "Its market value today." },
  {
    key: "rentalIncome",
    label: formLabel(ZAKAT.fields.rentalIncome),
    help: "Rent you have saved and not already counted in cash savings.",
  },
  {
    key: "debtsOwed",
    label: formLabel(ZAKAT.fields.debtsDueSoon),
    help: "For long-term loans (home or car finance), enter only the next 12 months of instalments, not the full loan.",
  },
];

type AmountFieldProps = {
  label: string;
  value: string;
  disabled: boolean;
  onChange: (value: string) => void;
  help?: ReactNode;
  /** Another problem with the amount, shown when the amount itself is fine. */
  problem?: string | null;
};

/** A number field with its help text and its own error message underneath. */
function AmountField({ label, value, disabled, onChange, help, problem }: AmountFieldProps) {
  const id = useId();
  const error = amountError(value) ?? problem;
  return (
    <div className="zakat-field">
      <label>
        {label}
        <input
          type="number"
          min="0"
          step="any"
          value={value}
          disabled={disabled}
          aria-invalid={error ? true : undefined}
          aria-describedby={error || help ? id : undefined}
          onChange={(event) => onChange(event.target.value)}
          required
        />
      </label>
      {error || help ? (
        <div id={id}>
          {error ? <p className="zakat-field-error">{error}</p> : null}
          {help ? <p className="zakat-help">{help}</p> : null}
        </div>
      ) : null}
    </div>
  );
}

type ChoiceFieldProps = {
  label: string;
  value: string;
  options: [value: string, text: string][];
  disabled: boolean;
  onChange: (value: string) => void;
  help?: ReactNode;
};

function ChoiceField({ label, value, options, disabled, onChange, help }: ChoiceFieldProps) {
  const id = useId();
  return (
    <div className="zakat-field">
      <label>
        {label}
        <select
          value={value}
          disabled={disabled}
          aria-describedby={help ? id : undefined}
          onChange={(event) => onChange(event.target.value)}
        >
          {options.map(([option, text]) => <option key={option} value={option}>{text}</option>)}
        </select>
      </label>
      {help ? <p className="zakat-help" id={id}>{help}</p> : null}
    </div>
  );
}

export default function ZakatCalculator() {
  const { consumeFreeCalculation, freeCalculationsUsed, isFree } = useCalculatorAccess();
  const {
    deals: vaultDeals, loading: vaultLoading, error: vaultError, canEdit: canEditDeal, updateDeal, mode: vaultMode,
  } = useVault();
  const freeLimitReached = isFree && freeCalculationsUsed >= 1;
  const [hasCalculated, setHasCalculated] = useState(false);
  const [inputs, setInputs] = useState<Amounts>(initialInputs);
  const [currency, setCurrency] = useState<Currency>("PKR");
  const [nisabStandard, setNisabStandard] = useState<Metal>("gold");
  const [nisabUnits, setNisabUnits] = useState<NisabUnits>("international");
  const [entry, setEntry] = useState<Record<Metal, Entry>>({ gold: "value", silver: "value" });
  const [weightUnit, setWeightUnit] = useState<WeightUnit>("gram");
  const [goldKarat, setGoldKarat] = useState("24");
  const [isBusiness, setIsBusiness] = useState(false);
  const [school, setSchool] = useState<School>("hanafi");
  const [yearType, setYearType] = useState<YearType>("lunar");
  const [hawlStart, setHawlStart] = useState("");
  const [localHijriDate, setLocalHijriDate] = useState<LocalHijriDate>("same");
  const hawlHelpId = useId();
  // Live prices: a quote while the two price fields hold them.
  const [live, setLive] = useState<"off" | "loading" | "failed" | MetalQuote>("off");
  // Goes up whenever a running price request is no longer wanted, so its late reply is ignored.
  const liveRequest = useRef(0);
  const [error, setError] = useState<string | null>(null);

  const values = Object.fromEntries(
    Object.entries(inputs).map(([key, value]) => [key, Number(value)])
  ) as Record<keyof Amounts, number>;
  const byWeight = METALS.filter((metal) => entry[metal] === "weight");
  const weighedValue: Record<Metal, number> = {
    gold: metalValue(values.goldWeight, weightUnit, values.goldPricePerGram, Number(goldKarat)),
    silver: metalValue(values.silverWeight, weightUnit, values.silverPricePerGram),
  };
  // A field that is not on screen must not block or change the result.
  const hidden: string[] = METALS.map((metal) => (entry[metal] === "weight" ? `${metal}Value` : `${metal}Weight`));
  if (school === "hanafi") hidden.push("jewellery");
  if (!isBusiness) hidden.push("businessReceivables");
  const today = localToday();
  const hawlError = hawlStartError(hawlStart, today);
  // Null when no Hawl start date was entered: Zakat is then due as soon as wealth reaches Nisab.
  const hawlDue =
    !hawlStart || hawlError ? null : yearType === "solar" ? nextSolarYear(hawlStart) : nextHijriYear(hawlStart, localHijriDate);
  const liveSource = typeof live === "object" ? quoteSource(live, currency) : null;
  // What is calculated. Exports and the Vault get `deal`, the same with money rounded.
  const dealInputs: ZakatInputs = {
    goldValue: entry.gold === "weight" ? weighedValue.gold : values.goldValue,
    silverValue: entry.silver === "weight" ? weighedValue.silver : values.silverValue,
    cashSavings: values.cashSavings,
    inventory: values.inventory,
    receivables: values.receivables,
    debtsOwed: values.debtsOwed,
    ...Object.fromEntries(
      OTHER_ASSETS.filter((asset) => values[asset] > 0 && !hidden.includes(asset)).map((asset) => [asset, values[asset]])
    ),
    ...(isBusiness ? { zakatMode: "business" } : {}),
    ...(values.goldPricePerGram > 0 ? { goldPricePerGram: values.goldPricePerGram } : {}),
    ...(values.silverPricePerGram > 0 ? { silverPricePerGram: values.silverPricePerGram } : {}),
    nisabStandard,
    nisabUnits,
    ...(entry.gold === "weight" ? { goldWeight: values.goldWeight, goldKarat: Number(goldKarat) } : {}),
    ...(entry.silver === "weight" ? { silverWeight: values.silverWeight } : {}),
    ...(byWeight.length ? { weightUnit } : {}),
    currency,
    ...(school !== "hanafi" ? { school } : {}),
    ...(school !== "hanafi" && values.jewellery > 0 ? { jewellery: values.jewellery } : {}),
    ...(values.bankDeduction > 0 ? { bankDeduction: values.bankDeduction } : {}),
    ...(hawlDue || yearType === "solar" ? { yearType } : {}),
    ...(hawlDue ? { hawlStartDate: hawlStart, hawlDueDate: hawlDue, localHijriDate } : {}),
  };
  if (liveSource) {
    dealInputs.metalRateSource = liveSource.source;
    dealInputs.metalRateDate = liveSource.date;
  }
  const symbol = CURRENCY_SYMBOLS[currency];
  const money = (label: string) => `${label} (${currency})`;
  const basis = nisabBasis(dealInputs);
  const rate = zakatRate(dealInputs);
  const results = calculateZakat(dealInputs);
  const { nisab, zakatableWealth, zakatPayable, eligible: isEligible, remainingZakatToPay } = results;
  const hasDeduction = remainingZakatToPay !== undefined;
  const leftToPay = remainingZakatToPay ?? zakatPayable;
  const isPending = isEligible && hawlDue !== null && today < hawlDue;
  const amount = (value: number) => `${symbol} ${amountFormat.format(value)}`;
  let banner: { look: string; eyebrow: string; title: ReactNode; detail?: string };
  if (!isEligible) {
    banner = { look: "zakat-not-due", eyebrow: "NO ZAKAT DUE", title: "No Zakat due - below Nisab" };
  } else if (isPending) {
    const left = hasDeduction ? ` Left to pay after your bank's deduction: ${amount(leftToPay)}.` : "";
    banner = {
      look: "zakat-pending",
      eyebrow: "ZAKAT NOT DUE YET",
      title: `Zakat will be due on ${hijriText(hawlDue, localHijriDate)} (${gregorianText(hawlDue)})`,
      detail: `Estimated Zakat: ${amount(zakatPayable)}, at ${rate.percent}% of zakatable wealth.${left}`,
    };
  } else if (leftToPay === 0) {
    banner = {
      look: "zakat-due",
      eyebrow: "ZAKAT ALREADY DEDUCTED",
      title: "Nothing left to pay",
      detail: `Your bank's deduction covers the estimated Zakat of ${amount(zakatPayable)}.`,
    };
  } else {
    banner = {
      look: "zakat-due",
      eyebrow: "ZAKAT IS DUE",
      title: <><em className="zakat-currency">{symbol}</em> {amountFormat.format(leftToPay)}</>,
      detail: hasDeduction
        ? `Estimated Zakat of ${amount(zakatPayable)} (${rate.percent}% of zakatable wealth), less your bank's deduction.`
        : `Estimated Zakat payable at ${rate.percent}% of zakatable wealth.`,
    };
  }
  const deal = roundedDeal(dealInputs, results);
  // Worked out from the rounded amounts, so the saved shares match the saved amounts.
  const breakdown = assetBreakdown(deal.inputs, BREAKDOWN_LABELS);
  if (breakdown.length) deal.inputs.assetBreakdown = breakdown;
  const wornError =
    school === "hanafi" ? null : jewelleryError(values.jewellery, dealInputs.goldValue, dealInputs.silverValue);
  const wealth = dealInputs.jewellery ? ZAKAT.fields.wealthWithoutJewellery : ZAKAT.fields.zakatableWealth;
  const pricesNeeded = METALS.filter((metal) => metal === nisabStandard || byWeight.includes(metal));
  const amountsValid =
    Object.entries(inputs).every(([key, value]) => hidden.includes(key) || amountError(value) === null) &&
    pricesNeeded.every((metal) => (metal === "gold" ? values.goldPricePerGram : values.silverPricePerGram) > 0);
  const valid = amountsValid && !hawlError && !wornError;

  function getReportData(): ReportData | null {
    if (!valid) return null;
    return zakatReport(deal.inputs, deal.results);
  }

  function exportCsv() {
    const data = getReportData();
    if (!data) throw new Error("Enter valid Zakat values before exporting a CSV.");
    downloadCsv(data, "zakat");
  }

  async function exportXlsx() {
    const data = getReportData();
    if (!data) throw new Error("Enter valid Zakat values before exporting an Excel file.");
    await downloadXlsx(data, xlsxFileName("zakat"));
  }

  async function exportReport() {
    const data = getReportData();
    if (!data) throw new Error("Enter valid Zakat values before exporting a PDF.");
    await downloadReport(data);
  }

  function stopLivePrices() {
    liveRequest.current += 1;
    setLive("off");
  }

  function showLivePrices(quote: MetalQuote | null, code: Currency) {
    const prices = quote && pricesPerGram(quote, code);
    setLive(prices ? quote : "failed");
    if (!prices) return false;
    setInputs((previous) => ({
      ...previous, goldPricePerGram: String(prices.gold), silverPricePerGram: String(prices.silver),
    }));
    setError(null);
    return true;
  }

  async function startLivePrices(code: Currency) {
    const request = (liveRequest.current += 1);
    setLive("loading");
    const quote = await loadMetalQuote(code);
    if (request === liveRequest.current) showLivePrices(quote, code);
  }

  function changeCurrency(code: Currency) {
    setCurrency(code);
    if (live === "loading") void startLivePrices(code);
    // A live price in the old currency must not stay under the new one.
    if (typeof live === "object" && !showLivePrices(live, code)) {
      setInputs((previous) => ({ ...previous, goldPricePerGram: "0", silverPricePerGram: "0" }));
    }
  }

  /** Typing a price by hand turns live prices off. */
  function typePrice(key: "goldPricePerGram" | "silverPricePerGram", value: string) {
    stopLivePrices();
    updateInput(key, value);
  }

  function updateInput(key: keyof Amounts, value: string) {
    setInputs((previous) => ({ ...previous, [key]: value }));
    setError(null);
  }

  function saveResult(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (!valid) {
      setError(hawlError ?? wornError ?? "Enter valid, non-negative amounts for all values.");
      return;
    }
    if (!consumeFreeCalculation()) {
      setError("The free plan includes one calculation. Upgrade to continue.");
      return;
    }
    setHasCalculated(true);
    try {
      saveCalculation({
        id: crypto.randomUUID(),
        date: new Date().toISOString(),
        instrument: "Zakat",
        face: zakatableWealth,
        coupon: rate.percent,
        yieldRate: 0,
        years: 1,
        frequency: 1,
        price: zakatPayable,
      });
    } catch (cause) {
      const reason = cause instanceof Error ? cause.message : "browser storage is unavailable";
      setError(`Calculation completed, but could not be saved to local history: ${reason}`);
    }
  }

  return (
    <div className="zakat-calculator">
      <form className="panel inputs zakat-inputs" onSubmit={saveResult}>
        <div className="zakat-fields">
          <ChoiceField
            label={formLabel(ZAKAT.fields.currency)}
            value={currency}
            options={Object.keys(CURRENCY_SYMBOLS).map((code) => [code, code])}
            disabled={freeLimitReached}
            onChange={(value) => changeCurrency(value as Currency)}
            help="Changing the currency does not convert the amounts you typed."
          />
          <ChoiceField
            label={formLabel(ZAKAT.fields.zakatMode)}
            value={isBusiness ? "business" : "personal"}
            options={[["personal", "Personal"], ["business", "Business"]]}
            disabled={freeLimitReached}
            onChange={(value) => setIsBusiness(value === "business")}
            help={
              isBusiness
                ? "Fixed assets such as shop fittings and buildings are not counted here. This is a common approach; a qualified scholar should confirm it for your case."
                : undefined
            }
          />
        </div>
        <div className="zakat-fields">
          <ChoiceField
            label={formLabel(ZAKAT.fields.nisabStandard)}
            value={nisabStandard}
            options={[["gold", "Gold"], ["silver", "Silver"]]}
            disabled={freeLimitReached}
            onChange={(value) => setNisabStandard(value as Metal)}
            help={
              <>
                <strong>Recommendation:</strong> Many scholars and the Hanafi school use the silver Nisab when wealth is
                mixed (cash, gold, silver, business goods). It is lower, so it is more cautious.
              </>
            }
          />
          <ChoiceField
            label={formLabel(ZAKAT.fields.nisabUnits)}
            value={nisabUnits}
            options={[["international", "International (85 g gold, 595 g silver)"], ["pakistan", "Pakistan / tola (7.5 tola gold, 52.5 tola silver)"]]}
            disabled={freeLimitReached}
            onChange={(value) => setNisabUnits(value as NisabUnits)}
          />
          <ChoiceField
            label={formLabel(ZAKAT.fields.livePrices)}
            value={live === "loading" || liveSource ? "on" : "off"}
            options={[["off", "Off"], ["on", "On"]]}
            disabled={freeLimitReached}
            onChange={(value) => (value === "on" ? void startLivePrices(currency) : stopLivePrices())}
            help="Fills in the gold and silver prices for you. If you type a price yourself, you are responsible for it."
          />
          <p className="zakat-help" role="status">
            {live === "loading" ? "Getting live prices..." : null}
            {live === "failed" ? "Live prices are not available now. Please type the price." : null}
            {liveSource ? (
              <>
                {typeof live === "object" && live.lastSaved
                  ? "Live prices are not available now. These are the last saved prices. "
                  : null}
                Source: {liveSource.source}, {liveSource.date}. World prices can differ from your local jeweller's price.
              </>
            ) : null}
          </p>
          <AmountField
            label={money(formLabel(ZAKAT.fields.goldPricePerGram))}
            value={inputs.goldPricePerGram}
            disabled={freeLimitReached}
            onChange={(value) => typePrice("goldPricePerGram", value)}
          />
          <AmountField
            label={money(formLabel(ZAKAT.fields.silverPricePerGram))}
            value={inputs.silverPricePerGram}
            disabled={freeLimitReached}
            onChange={(value) => typePrice("silverPricePerGram", value)}
          />
        </div>
        {METALS.map((metal) => (
          <div className="zakat-fields" key={metal}>
            <ChoiceField
              label={formLabel(ZAKAT.fields[`${metal}Entry`])}
              value={entry[metal]}
              options={[["value", "Enter value"], ["weight", "Enter weight"]]}
              disabled={freeLimitReached}
              onChange={(value) => setEntry((previous) => ({ ...previous, [metal]: value as Entry }))}
            />
            {entry[metal] === "value" ? (
              <AmountField
                label={money(formLabel(ZAKAT.fields[`${metal}Value`]))}
                value={inputs[`${metal}Value`]}
                disabled={freeLimitReached}
                onChange={(value) => updateInput(`${metal}Value`, value)}
              />
            ) : (
              <AmountField
                label={formLabel(ZAKAT.fields[`${metal}Weight`])}
                value={inputs[`${metal}Weight`]}
                disabled={freeLimitReached}
                onChange={(value) => updateInput(`${metal}Weight`, value)}
                help={Number.isFinite(weighedValue[metal]) ? `Worth ${symbol} ${amountFormat.format(weighedValue[metal])}` : undefined}
              />
            )}
            {metal === "gold" && entry.gold === "weight" ? (
              <ChoiceField
                label={formLabel(ZAKAT.fields.goldKarat)}
                value={goldKarat}
                options={["24", "22", "21", "18"].map((karat) => [karat, `${karat}k`])}
                disabled={freeLimitReached}
                onChange={setGoldKarat}
              />
            ) : null}
          </div>
        ))}
        {byWeight.length ? (
          <div className="zakat-fields">
            <ChoiceField
              label={formLabel(ZAKAT.fields.weightUnit)}
              value={weightUnit}
              options={[["gram", "Grams"], ["tola", "Tola (1 tola = 11.664 g)"]]}
              disabled={freeLimitReached}
              onChange={(value) => setWeightUnit(value as WeightUnit)}
            />
          </div>
        ) : null}
        <div className="zakat-fields">
          {assetFields.filter(({ key }) => !hidden.includes(key)).map(({ key, label, help }) => (
            <AmountField
              key={key}
              label={money(label)}
              help={help}
              value={inputs[key]}
              disabled={freeLimitReached}
              onChange={(value) => updateInput(key, value)}
            />
          ))}
        </div>
        <div className="zakat-fields">
          <ChoiceField
            label={formLabel(ZAKAT.fields.school)}
            value={school}
            options={Object.entries(SCHOOLS)}
            disabled={freeLimitReached}
            onChange={(value) => setSchool(value as School)}
            help="Hanafi counts all gold and silver jewellery. The other schools leave out personal jewellery you wear regularly. This choice changes nothing else. Follow your own scholar."
          />
          {school !== "hanafi" ? (
            <AmountField
              label={money(formLabel(ZAKAT.fields.jewellery))}
              value={inputs.jewellery}
              disabled={freeLimitReached}
              onChange={(value) => updateInput("jewellery", value)}
              help="How much of the gold and silver value above is jewellery you wear regularly?"
              problem={wornError}
            />
          ) : null}
        </div>
        <div className="zakat-fields">
          <AmountField
            label={money(formLabel(ZAKAT.fields.bankDeduction))}
            value={inputs.bankDeduction}
            disabled={freeLimitReached}
            onChange={(value) => updateInput("bankDeduction", value)}
            help={
              <>
                Enter your cash savings as they were before the bank took Zakat.
                <br />
                Pakistani banks deduct Zakat from savings accounts on 1 Ramadan. To pay it yourself, ask your bank whether
                an exemption applies.
              </>
            }
          />
        </div>
        <div className="zakat-fields">
          <ChoiceField
            label={formLabel(ZAKAT.fields.yearType)}
            value={yearType}
            options={[["lunar", "Lunar (2.5%)"], ["solar", "Solar (2.577%)"]]}
            disabled={freeLimitReached}
            onChange={(value) => setYearType(value as YearType)}
            help="Zakat follows the lunar year. Choose Solar only if you pay once every Gregorian year."
          />
          <div className="zakat-field">
            <label>
              {formLabel(ZAKAT.fields.hawlStartDate)} (optional)
              <input
                type="date"
                max={today}
                value={hawlStart}
                disabled={freeLimitReached}
                aria-invalid={hawlError ? true : undefined}
                aria-describedby={hawlHelpId}
                onChange={(event) => {
                  setHawlStart(event.target.value);
                  setError(null);
                }}
              />
            </label>
            <div id={hawlHelpId}>
              {hawlError ? <p className="zakat-field-error">{hawlError}</p> : null}
              {hawlDue ? (
                <>
                  <p className="zakat-help">Hijri date: {hijriText(hawlStart, localHijriDate)}</p>
                  <p className="zakat-help">
                    {ZAKAT.fields.hawlDueDate.label}: {gregorianText(hawlDue)} ({hijriText(hawlDue, localHijriDate)})
                  </p>
                </>
              ) : (
                <p className="zakat-help">The day your wealth reached Nisab, or the day your last Zakat was due.</p>
              )}
            </div>
          </div>
          {hawlDue ? (
            <ChoiceField
              label={formLabel(ZAKAT.fields.localHijriDate)}
              value={localHijriDate}
              options={Object.entries(LOCAL_HIJRI_DATES)}
              disabled={freeLimitReached}
              onChange={(value) => setLocalHijriDate(value as LocalHijriDate)}
              help="Hijri dates use the Umm al-Qura calendar. Local moon sighting can differ by a day."
            />
          ) : null}
        </div>
        <button className="go" type="submit" disabled={!valid}>Save Calculation</button>
        {error ? <p className="err" role="alert">{error}</p> : null}
      </form>

      {isFree && !hasCalculated ? (
        <p className="zakat-validation">Submit once to use your free calculation.</p>
      ) : !valid ? (
        <p className="zakat-validation" role="alert">
          {amountsValid
            ? hawlError ?? wornError
            : `Enter valid non-negative amounts and a ${pricesNeeded.join(" and ")} price per gram greater than zero.`}
        </p>
      ) : (
        <>
          <section className="zakat-metrics" aria-label="Zakat calculation summary">
            <article className="panel zakat-metric zakat-amount">
              <span>{ZAKAT.fields.nisab.label}</span>
              <strong>{amountFormat.format(nisab)}</strong>
              <em className="zakat-currency">{symbol}</em>
              <small>{basis.note}</small>
            </article>
            <article className="panel zakat-metric zakat-amount">
              <span>{ZAKAT.fields.zakatableWealth.label}</span>
              <strong>{amountFormat.format(zakatableWealth)}</strong>
              <em className="zakat-currency">{symbol}</em>
              <small>{wealth.note}</small>
            </article>
            <article className="panel zakat-metric zakat-amount">
              <span>{ZAKAT.fields.zakatPayable.label}</span>
              <strong>{amountFormat.format(zakatPayable)}</strong>
              <em className="zakat-currency">{symbol}</em>
              <small>{rate.note}</small>
            </article>
            {hasDeduction ? (
              <article className="panel zakat-metric zakat-amount">
                <span>{ZAKAT.fields.remainingZakatToPay.label}</span>
                <strong>{amountFormat.format(leftToPay)}</strong>
                <em className="zakat-currency">{symbol}</em>
                <small>{ZAKAT.fields.remainingZakatToPay.note}</small>
              </article>
            ) : null}
            <article className="panel zakat-metric">
              <span>{ZAKAT.fields.eligible.label}</span>
              <strong className={isEligible ? "eligible-label" : "not-eligible-label"}>
                {isEligible ? "Yes" : "No"}
              </strong>
              <small>{isEligible ? "Wealth meets nisab" : "Wealth is below nisab"}</small>
            </article>
          </section>

          <section className={`zakat-result ${banner.look}`} aria-live="polite">
            <span className="zakat-result-icon" aria-hidden="true">{banner.look === "zakat-due" ? "✓" : "–"}</span>
            <div>
              <p className="zakat-result-eyebrow">{banner.eyebrow}</p>
              <h2>{banner.title}</h2>
              {banner.detail ? <p>{banner.detail}</p> : null}
            </div>
          </section>

          {breakdown.length ? (
            <section className="panel zakat-breakdown" aria-label={ZAKAT.fields.assetBreakdown.label}>
              <h2>{ZAKAT.fields.assetBreakdown.label}</h2>
              <p className="zakat-help">Share of all assets entered, before jewellery and debts are taken off.</p>
              <ul>
                {breakdown.map(({ asset, percent }) => (
                  <li key={asset}>
                    <span className="zakat-bar-name">{asset}</span>
                    <span className="zakat-bar-percent">{percent.toFixed(1)}%</span>
                    <span className="zakat-bar" aria-hidden="true">
                      <span style={{ width: `${percent}%` }} />
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <p className="zakat-note">
            Nisab based on {basis.note}. Religious rulings (school of thought, jewellery, bank deduction)
            should be checked by a qualified scholar.
          </p>
        </>
      )}
      <SaveCalculationButton
        calculatorType="Zakat"
        onExportPdf={exportReport}
        onExportCsv={exportCsv}
        onExportXlsx={exportXlsx}
        disabled={!valid}
        inputs={deal.inputs}
        results={deal.results}
      />
      {valid && hasCalculated ? (
        <ActionBar
          dealType="Zakat"
          vaultDealCount={vaultDeals.length}
          inputs={deal.inputs}
          results={{ ...deal.results, totalProfit: deal.results.zakatPayable }}
        />
      ) : null}
      <ZakatHistory
        deals={vaultDeals}
        loading={vaultLoading}
        error={vaultError}
        canEdit={canEditDeal}
        updateDeal={updateDeal}
        mode={vaultMode}
      />
    </div>
  );
}
