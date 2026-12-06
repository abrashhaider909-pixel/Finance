/**
 * One glossary of display labels, shared by the screen and the PDF / CSV / Excel exports.
 *
 * Each calculator has one entry per field, keyed by the name the calculator saves to the
 * Vault (inputs / results), plus its schedule tables (title and column labels by row key).
 *
 * - `label` is the one display name.
 * - `note` qualifies a result. Exports print "label (note)"; the screen prints the label
 *   with the note as small text under the value.
 * - `unit` is shown only on form fields: "label (unit)". Exports show units in the value
 *   (e.g. "%", " yrs") or the CSV/Excel Unit column instead.
 *
 * Labels only: no values, formats or math live here.
 */

export type Term = {
  readonly label: string;
  readonly note?: string;
  readonly unit?: string;
};

export type TableTerms = {
  readonly title: string;
  readonly columns: Readonly<Record<string, string>>;
};

/** Export label: "label (note)" when there is a note. */
export function exportLabel(term: Term): string {
  return term.note ? `${term.label} (${term.note})` : term.label;
}

/**
 * Fallback for raw saved keys with no glossary entry (Vault, Compare, Dashboard):
 * "totalPaid" -> "total Paid", "pv_face" -> "pv face".
 */
export function keyToLabel(key: string): string {
  return key.replace(/([A-Z])/g, " $1").replace(/_/g, " ");
}

/** Form field label: "label (unit)" when there is a unit. */
export function formLabel(term: Term): string {
  return term.unit ? `${term.label} (${term.unit})` : term.label;
}

export const BOND_SUKUK = {
  fields: {
    instrument: { label: "Instrument" },
    face: { label: "Face value" },
    couponRate: { label: "Coupon rate p.a.", unit: "%" },
    rentalRate: { label: "Rental rate p.a.", unit: "%" },
    yield: { label: "Yield p.a.", unit: "%" },
    years: { label: "Term", unit: "years" },
    frequency: { label: "Payment frequency" },
    price: { label: "Price" },
    premiumDiscount: { label: "Premium / discount vs par" },
    quoteVsPar: { label: "Quote vs par" },
    macaulayDuration: { label: "Macaulay duration" },
    modifiedDuration: { label: "Modified duration" },
    convexity: { label: "Convexity" },
    dv01: { label: "DV01" },
    pvCoupons: { label: "PV of coupons" },
    pvRentals: { label: "PV of rentals" },
    pvFace: { label: "PV of face" },
    annuityFactor: { label: "Annuity factor" },
    accumulationFactor: { label: "Accumulation factor" },
    discountFactorAtMaturity: { label: "Discount factor at maturity" },
    bondPrice: { label: "Bond price (same terms)" },
    sukukPrice: { label: "Ijara Sukuk price (same terms)" },
    bondTotalPaid: { label: "Bond total paid" },
    sukukTotalPaid: { label: "Sukuk total paid" },
    /** Screen only (Bond vs Sukuk comparison). */
    totalCoupons: { label: "Total coupons" },
    totalRentals: { label: "Total rentals" },
  },
  tables: {
    cashflows: {
      title: "Cash-flow schedule",
      columns: {
        period: "Period",
        time_years: "Time (yrs)",
        coupon: "Coupon",
        rental: "Rental",
        principal: "Principal",
        cashflow: "Cash flow",
        df: "Discount factor",
        pv: "Present value",
      },
    },
    monthly: {
      title: "12-month cash flows",
      columns: { date: "Date", rental: "Rental", principal: "Principal", total: "Total", balance: "Balance" },
    },
    sensitivity: {
      title: "Yield sensitivity (parallel shocks)",
      columns: { bump_bps: "Shock (bp)", yieldPct: "Yield", price: "Price", change: "Change", change_pct: "Change %" },
    },
  },
} as const satisfies { fields: Record<string, Term>; tables: Record<string, TableTerms> };

export const MURABAHA = {
  fields: {
    assetCost: { label: "Asset cost" },
    profitRate: { label: "Profit rate p.a.", unit: "%" },
    tenureMonths: { label: "Tenure", unit: "months" },
    downPayment: { label: "Down payment" },
    totalPayable: { label: "Total payable", note: "cost + profit, incl. down payment" },
    monthlyInstallment: { label: "Monthly installment" },
    profitAmount: { label: "Profit amount" },
    profitRatio: { label: "Profit as % of asset cost" },
  },
  tables: {
    schedule: {
      title: "Installment schedule",
      columns: { month: "Month", payment: "Installment", profit: "Profit portion", principal: "Cost portion", balance: "Balance" },
    },
  },
} as const satisfies { fields: Record<string, Term>; tables: Record<string, TableTerms> };

export const IJARA = {
  fields: {
    propertyPrice: { label: "Property price" },
    downPaymentPercent: { label: "Down payment" },
    ijaraRate: { label: "Ijara rate p.a.", unit: "%" },
    leaseTermYears: { label: "Lease term", unit: "years" },
    residualValuePercent: { label: "Residual value" },
    monthlyPayment: { label: "First monthly payment", note: "rent + equity" },
    totalPaid: { label: "Total paid", note: "incl. down payment" },
    totalRent: { label: "Total rent" },
    downAmount: { label: "Down payment amount" },
    financed: { label: "Financed amount" },
    residualValue: { label: "Residual value", note: "informational, not in total paid" },
  },
  tables: {
    schedule: {
      title: "Monthly rent and equity schedule",
      columns: {
        year: "Year",
        month: "Month",
        monthlyPayment: "Monthly payment",
        rent: "Rent",
        equity: "Unit purchase",
        cumulativeEquity: "Cumulative equity",
        remainingFinanced: "Remaining financed",
      },
    },
  },
} as const satisfies { fields: Record<string, Term>; tables: Record<string, TableTerms> };

export const ISLAMIC_MORTGAGE = {
  fields: {
    propertyPrice: { label: "Property price" },
    downPaymentPercent: { label: "Down payment", unit: "%" },
    profitRatePercent: { label: "Profit rate p.a.", unit: "%" },
    tenureYears: { label: "Tenure", unit: "years" },
    type: { label: "Finance type" },
    monthlyPayment: { label: "First monthly payment" },
    totalPaid: { label: "Total paid", note: "incl. down payment" },
  },
  tables: {
    schedule: {
      title: "Payment schedule",
      columns: { month: "Month", payment: "Payment", principal: "Principal / Equity", profit: "Profit / Rent", balance: "Balance" },
    },
  },
} as const satisfies { fields: Record<string, Term>; tables: Record<string, TableTerms> };

/**
 * Phase 141A: shown in the exports of Ijara deals saved before rent was charged on the
 * remaining share (no rentOnRemaining marker, rate above 0). Their numbers stay as saved.
 */
export const OLD_IJARA_METHOD_NOTE =
  "Saved with the earlier Ijara method (rent on the original amount). These totals are as saved and are higher than the calculator now gives for the same inputs.";

/** Murabaha earns profit; Ijara and Diminishing Musharakah charge rent. Unknown type (old deals): both. */
export function mortgageTotalProfit(type: string | null): Term {
  return { label: type === "Murabaha" ? "Total profit" : type ? "Total rent" : "Total profit / rent" };
}

/**
 * Phase 141B: schedule column headings for the selected type (screen and exports alike).
 * Unknown type (old deals): the general headings.
 */
export function mortgageScheduleColumns(type: string | null): Record<"month" | "payment" | "principal" | "profit" | "balance", string> {
  const columns = ISLAMIC_MORTGAGE.tables.schedule.columns;
  if (type === "Murabaha") return { ...columns, principal: "Cost portion", profit: "Profit portion" };
  if (type === "Ijara") return { ...columns, principal: "Unit purchase", profit: "Rent" };
  if (type === "Diminishing Musharakah") return { ...columns, principal: "Unit purchase", profit: "Rent on bank's share" };
  return columns;
}

/** Phase 141B: screen-only words for the home finance pages (never saved or exported). */
export const HOME_FINANCE_SCREEN = {
  lastMonthlyPayment: { label: "Last monthly payment" },
  /** For example "390,500.00 in monthly payments + 60,000.00 down payment". */
  paidSplit: (monthly: string, down: string) => `${monthly} in monthly payments + ${down} down payment`,
  notes: {
    Murabaha:
      "Murabaha: a fixed profit amount is agreed at the start and split across equal monthly payments, so every payment is the same.",
    Ijara:
      "Ijara: each month you pay a little to own more of the home (the unit purchase), plus rent on the bank's remaining share, the part it still owns. The rent falls as you own more.",
    "Diminishing Musharakah":
      "Diminishing Musharakah: the same idea as a partnership. You and the bank own the home together; each month you buy a little more of the bank's share and pay rent on the bank's remaining share, which shrinks each month.",
  } as Record<string, string>,
  ijaraIllustration:
    "In this illustration the bank charges rent on the share of the property it still owns, so the payment falls as you buy more of the home. This is an educational illustration, not a financing offer.",
} as const;

/** Phase 142A: screen-only words for the rate cards and the ownership section (never saved or exported). */
export const MORTGAGE_RATES_SCREEN = {
  annualMonthly: { label: "Annual rate (monthly compounding)", note: "monthly rate x 12" },
  trueEffective: { label: "True effective annual rate", note: "with monthly compounding" },
  rateNote:
    "A flat rate and a rate on the falling balance are not the same. Compare using the true effective annual rate.",
  ownership: {
    eyebrow: "OWNERSHIP",
    title: "Your ownership",
    intro: "Your share of the home starts with your down payment and grows with each monthly unit purchase.",
    columns: { when: "When", amount: "You own", percent: "Your share" },
    start: "Start (down payment)",
    month1: "Month 1",
    year1: "Year 1 (month 12)",
    year5: "Year 5 (month 60)",
    half: (month: number) => `Half-term (month ${month})`,
    end: (month: number) => `End (month ${month})`,
  },
} as const;

/** Phase 142B: screen-only words for the Compare all view (never saved or exported). */
export const MORTGAGE_COMPARE_SCREEN = {
  toggle: { label: "Mortgage view", single: "Single type", compare: "Compare all" },
  eyebrow: "COMPARE",
  title: "All three finance types",
  intro: "The same price, down payment, rate and term, worked out for each finance type.",
  exportNote: "Save and Export use the selected finance type.",
  corner: "Finance type",
  rows: {
    first: "First monthly payment",
    last: "Last monthly payment",
    totalRent: "Total profit or rent",
    totalPaid: "Total paid",
    annualMonthly: "Annual rate (monthly compounding)",
    trueEffective: "True effective annual rate",
    ownership: "Ownership",
  },
  lowest: "Lowest total cost",
  ownership: {
    Murabaha: "You own the home from the start and pay the bank an agreed price in instalments.",
    Ijara: "The bank owns the home and leases it to you; you buy it in units and own it at the end.",
    "Diminishing Musharakah": "You and the bank own the home together; your share grows each month.",
  } as Record<string, string>,
  paymentChart: { title: "Monthly payment", matchNote: "Ijara and Diminishing Musharakah match here" },
  costChart: { title: "Total paid", note: "Down payment + financed amount + total profit or rent." },
} as const;

/**
 * Phase 143A: screen-only words for the Islamic Mortgage page's input checks and its two new
 * cards (never saved or exported).
 */
export const MORTGAGE_LIVE_SCREEN = {
  errors: {
    propertyPrice: "Enter a property price above 0.",
    downPaymentBlank: "Enter a down payment (0 for none).",
    downPaymentRange: "The down payment must be between 0% and 100%.",
    profitRateBlank: "Enter a profit rate (0 for none).",
    profitRateRange: "The profit rate must be 0% or more.",
    tenureYears: "The tenure must be a whole number of years, from 1 to 40.",
  },
  financed: { label: "Financed amount", note: "property price - down payment" },
  ownershipYears: {
    label: "Ownership after 5 / 10 / 15 years",
    note: "your share of the home",
    termEnded: "term ended",
  },
} as const;

/**
 * Phase 143B: words for the payment method (Ijara and Diminishing Musharakah on the Islamic
 * Mortgage page). Only the export row is ever exported, and only for Level deals.
 */
export const MORTGAGE_LEVEL_SCREEN = {
  toggle: { label: "Payment method", equal: "Equal unit purchase", level: "Level monthly payment" },
  note:
    "Level monthly payment: you pay the same amount every month (the last payment takes the rounding). Early payments are mostly rent, so you buy the bank's share more slowly and pay more rent in total than with Equal unit purchase at the same rate.",
  compareNote: "Ijara and Diminishing Musharakah use the Level monthly payment here. Murabaha is unchanged.",
  exportRow: { label: "Payment method", value: "Level monthly payment" },
} as const;

/**
 * Phase 144A: words for floating rent (KIBOR + margin) on the Islamic Mortgage page, Ijara and
 * Diminishing Musharakah only. The export rows are used only for deals saved with floating rent.
 */
export const MORTGAGE_FLOATING_SCREEN = {
  toggle: { label: "Rent basis", fixed: "Fixed rate", floating: "Floating (KIBOR + margin)" },
  fields: {
    startingKibor: "Starting KIBOR (%)",
    margin: "Margin over KIBOR (%)",
    cap: "Cap (%, optional)",
    floor: "Floor (%, optional)",
    year: (year: number) => `KIBOR year ${year} (%)`,
  },
  yearsTitle: "KIBOR by year",
  yearsHint: "Year 1 is the starting KIBOR. Leave a year blank to use the year before.",
  yearOne: "Starting KIBOR",
  errors: {
    startingKiborBlank: "Enter the starting KIBOR (0 or more).",
    startingKiborRange: "The starting KIBOR must be 0% or more.",
    marginBlank: "Enter a margin (0 for none).",
    marginRange: "The margin must be 0% or more.",
    capRange: "The cap must be 0% or more.",
    floorRange: "The floor must be 0% or more.",
    floorAboveCap: "The floor must not be above the cap.",
    yearsRange: (years: number[]) => `KIBOR must be 0% or more in year ${years.join(", ")}.`,
  },
  profitRateNote: "With floating rent this shows the year-1 rate (KIBOR + margin).",
  range: { label: "Rent rate range", note: "lowest to highest yearly rate" },
  rateNote:
    "With floating rent these two rates are an average over the whole term, worked out from the KIBOR values you typed. The rate used each year is in the Rent rate by year table.",
  note:
    "Floating rent: the rate for each year is KIBOR plus the margin, kept within the cap and floor if you set them. A new rate starts in month 13, 25 and so on, on the bank's remaining share.",
  table: {
    eyebrow: "FLOATING RENT",
    title: "Rent rate by year",
    columns: { year: "Year", kibor: "KIBOR", margin: "Margin", rate: "Rate used", limit: "Limit", payment: "First payment that year" },
    cap: "cap",
    floor: "floor",
  },
  compareNote: (yearOne: string) =>
    `Ijara and Diminishing Musharakah use the floating rent here. Murabaha's price is fixed at the start, so it uses the year-1 rate (${yearOne}).`,
  exportRows: {
    basis: { label: "Rent basis", value: "Floating (KIBOR + margin)" },
    margin: "Margin over KIBOR",
    cap: "Cap",
    floor: "Floor",
    kibor: "KIBOR by year",
  },
} as const;

/**
 * Phase 144B: words for early payoff on the Islamic Mortgage page (all three finance types). The
 * export rows are used only for deals saved with an early payoff.
 */
export const MORTGAGE_PAYOFF_SCREEN = {
  toggle: "Early payoff",
  field: "Early payoff month",
  errors: {
    blank: (last: number) => `Enter the month you would pay off (1 to ${last}).`,
    range: (last: number) => `The payoff month must be a whole number from 1 to ${last}.`,
  },
  eyebrow: "PAYING OFF EARLY",
  title: "Early payoff",
  intro: (month: number) =>
    `Paying off at the end of month ${month}, after that month's payment, compared with keeping the same deal to the end.`,
  payoffAmount: (month: number) => `Payoff amount at month ${month}`,
  rentSaved: "Rent saved",
  paidTo: (month: number) => `Paid up to month ${month}`,
  totalWithPayoff: { label: "Total paid with payoff", note: "incl. down payment" },
  remaining: (month: number) => `Remaining amount at month ${month}`,
  costPortion: "Cost portion",
  profitPortion: "Profit portion",
  murabahaNote:
    "In Murabaha the sale price is fixed. Any discount (ibra) for paying early is at the bank's choice and is not included here.",
  nothingFinanced: "Nothing is financed.",
  ended: (month: number) => `The home is already fully yours by month ${month}.`,
  ownership: (month: number) => `With early payoff at month ${month} you own 100% of the home from month ${month}.`,
  compareNote: "Early payoff and extra payments are not included here.",
  exportRows: {
    month: "Early payoff after month",
    payoffAmount: (month: number) => `Payoff amount at month ${month}`,
    rentSaved: "Rent saved by paying off early",
    remaining: (month: number) => `Remaining amount at month ${month}`,
    note: "Note",
  },
} as const;

/**
 * Phase 144C: extra payments on the Islamic Mortgage page (Ijara and Diminishing Musharakah). An
 * extra payment buys more of the bank's share at the end of its month, after that month's payment.
 */
export const MORTGAGE_EXTRA_SCREEN = {
  toggle: "Extra payments",
  fields: {
    once: "One-time extra payment",
    onceMonth: "Month of one-time extra payment",
    yearly: "Yearly extra payment",
  },
  yearlyHint: "Paid at the end of months 12, 24 and so on, never in the last month.",
  mode: { label: "After an extra payment", term: "Reduce term", payment: "Reduce payment" },
  errors: {
    none: "Enter a one-time or yearly extra payment.",
    positive: "An extra payment must be above 0.",
    month: "Enter the month of the one-time extra payment.",
    monthRange: (last: number) => `The month of the one-time extra payment must be from 1 to ${last}.`,
  },
  eyebrow: "EXTRA PAYMENTS",
  title: "Extra payments",
  intro: "Each extra payment buys more of the bank's share, so later rent is lower. Compared with the same deal without extra payments.",
  made: "Extra payments made",
  rentSaved: "Rent saved by extra payments",
  term: { label: "Term", value: (months: number, fewer: number) => `${months} months${fewer > 0 ? ` (${fewer} fewer)` : ""}` },
  paymentAfter: "Monthly payment after the extra payment",
  cut: (month: number, amount: string) =>
    `The extra payment in month ${month} was cut to ${amount}, the whole remaining share; the home is fully yours at month ${month}.`,
  column: "Extra payment",
  note: "Extra payments are included in that month's payment and unit purchase. The first and last monthly payments shown are the regular payments, without extras.",
  exportRows: {
    once: "One-time extra payment",
    onceValue: (amount: string, month: number) => `${amount} in month ${month}`,
    yearly: "Yearly extra payment",
    mode: "After an extra payment",
    rentSaved: "Rent saved by extra payments",
  },
} as const;

/**
 * Phase 145A: "Takaful" for Murabaha (and deals with no type); "Takaful (as entered)" for Ijara and
 * Diminishing Musharakah, where who bears the Takaful depends on the contract.
 */
export function takafulName(type: string | null): string {
  return type === "Ijara" || type === "Diminishing Musharakah" ? "Takaful (as entered)" : "Takaful";
}

/**
 * Phase 145A: costs and total cost of ownership on the Islamic Mortgage page (all three finance
 * types). The export rows are used only for deals saved with costs.
 */
export const MORTGAGE_COSTS_SCREEN = {
  toggle: "Costs",
  fields: {
    takaful: (type: string | null) => `${takafulName(type)} per year (% of property price)`,
    processingFee: "Processing fee",
    registrationFee: "Registration and stamp duty",
    otherUpfrontCosts: "Other upfront costs",
  },
  hint: "All optional. Takaful is charged monthly for the months the finance runs.",
  errors: {
    none: "Enter at least one cost, or turn Costs off.",
    takaful: "Takaful must be from 0% to 100% of the property price a year.",
    money: (name: string) => `${name} must be from 0 to 1,000,000,000,000.`,
  },
  eyebrow: "COSTS",
  title: "Total cost of ownership",
  intro: "Total paid plus the costs you entered.",
  upfront: { label: "Upfront costs", note: "processing fee + registration and stamp duty + other upfront costs" },
  takafulTotal: (type: string | null) => `${takafulName(type)} over the term`,
  takafulNote: (yearly: string, months: number) => (months > 0 ? `${yearly} a year for ${months} months` : "nothing is financed"),
  totalCost: { label: "Total cost of ownership", note: "total paid + upfront costs + Takaful" },
  totalCostWithPayoff: {
    label: "Total cost of ownership with payoff",
    note: (month: number) => `total paid with payoff + upfront costs + Takaful for ${month} months`,
  },
  note: "For illustration only, not financial advice. Check all costs and terms with your bank.",
  /** Replaces the page's last line when costs are used (it otherwise says fees are excluded). */
  assumption:
    "Illustrative estimate, not a bank quote. Only the costs you entered are included; taxes, other fees, residual value, and contract-specific terms are excluded.",
  exportRows: {
    takaful: (type: string | null) => `${takafulName(type)} per year (% of property price)`,
    processingFee: "Processing fee",
    registrationFee: "Registration and stamp duty",
    otherUpfrontCosts: "Other upfront costs",
    upfront: "Upfront costs",
    takafulTotal: (type: string | null) => `${takafulName(type)} over the term`,
    totalCost: "Total cost of ownership",
    totalCostWithPayoff: (month: number) => `Total cost of ownership with payoff at month ${month}`,
  },
} as const;

/**
 * Phase 145B: monthly income on the Islamic Mortgage page and the cost and income rows of Compare
 * all. The export rows are used only for deals saved with an income.
 */
export const MORTGAGE_INCOME_SCREEN = {
  field: "Monthly income (optional)",
  errors: {
    positive: "The monthly income must be above 0, or leave it blank.",
    max: "The monthly income must be at most 1,000,000,000,000.",
  },
  card: {
    label: "Payment as % of income",
    note: (payment: string, income: string) => `highest monthly payment ${payment} of ${income} income`,
  },
  warning: "Your monthly payment is above 40% of your income. Check affordability with your bank.",
  note: "For illustration only, not financial advice. Check all costs and terms with your bank.",
  compare: {
    upfront: "Upfront costs",
    takaful: "Takaful over the term",
    asEntered: "(as entered)",
    totalCost: "Total cost of ownership",
    income: "Payment as % of income",
    above: "Above 40%",
    note: "Costs and income here use each type's full term, so Takaful runs every month and the highest monthly payment is used.",
  },
  exportRows: {
    income: "Monthly income",
    percent: "Payment as % of income",
    note: "Note",
  },
} as const;

/**
 * Phase 145C: the PDF comparison report (Download PDF report) and Save comparison, in the
 * Compare all view of the Islamic Mortgage page; the comparison sections of a saved deal's PDF.
 */
export const MORTGAGE_REPORT_SCREEN = {
  download: "Download PDF report",
  preparing: "Preparing report…",
  downloadError: "Unable to download the PDF report.",
  save: "Save comparison",
  saving: "Saving comparison…",
  login: "Login to Save comparison",
  saved: "Comparison saved.",
  savedCloud: (scope: string) => `Comparison saved to your vault (${scope}).`,
  saveError: "Unable to save this comparison.",
  note:
    "Download PDF report prints all three finance types, two charts, and the first 12 months and a yearly summary of the selected type. Save comparison saves this deal together with the comparison.",
  title: "Islamic Mortgage Comparison Report",
  subtitle: (type: string) => `Selected finance type: ${type}. All three finance types are worked out with the same inputs.`,
  table: { title: "All three finance types", corner: "Finance type", lowest: "lowest total cost", above: "above 40%" },
  paymentChart: { title: "Monthly payment by year", note: "The first monthly payment of each year.", start: "Year 1", end: (years: number) => `Year ${years}` },
  costChart: { title: "Total paid", note: "Down payment + financed amount + total profit or rent." },
  firstMonths: (title: string) => `${title}: first 12 months`,
  yearly: { title: (type: string) => `Yearly summary: ${type}`, year: "Year", paid: "Paid", balance: "Balance at year end" },
  advice: "For illustration only, not financial advice. Check all costs and terms with your bank.",
} as const;

/** "<type> payment schedule", or "Payment schedule" when the type is unknown. */
export function mortgageScheduleTitle(type: string | null): string {
  return type ? `${type} payment schedule` : ISLAMIC_MORTGAGE.tables.schedule.title;
}

export const MUDARABA = {
  fields: {
    capital: { label: "Invested capital" },
    netProfit: { label: "Net profit" },
    investorSharePercent: { label: "Investor's agreed profit share", unit: "%" },
    investorProfit: { label: "Investor profit" },
    entrepreneurProfit: { label: "Entrepreneur profit" },
    totalProfit: { label: "Total net profit" },
  },
  tables: {},
} as const satisfies { fields: Record<string, Term>; tables: Record<string, TableTerms> };

export const MUSHARAKA = {
  fields: {
    totalProjectCost: { label: "Total project cost" },
    bankContributionPercent: { label: "Bank contribution", unit: "%" },
    customerContributionPercent: { label: "Customer contribution", unit: "%" },
    expectedAnnualProfitPercent: { label: "Expected annual profit", unit: "%" },
    bankProfitSharePercent: { label: "Profit sharing ratio, bank", unit: "%" },
    customerProfitSharePercent: { label: "Profit sharing ratio, customer", unit: "%" },
    tenureYears: { label: "Tenure", unit: "years" },
    bankInvestment: { label: "Bank investment" },
    customerInvestment: { label: "Customer investment" },
    annualProfit: { label: "Expected annual profit (total)" },
    bankProfit: { label: "Bank's annual profit" },
    customerProfit: { label: "Customer's annual profit" },
    monthlyBuyout: { label: "Monthly equity buyout" },
    bankRoe: { label: "Bank ROE p.a." },
    customerRoe: { label: "Customer ROE p.a." },
  },
  tables: {
    ownership: {
      title: "Year-by-year ownership schedule",
      columns: {
        year: "Year",
        buyoutThisYear: "Buyout this year",
        cumulativeBuyout: "Cumulative buyout",
        bankOwnership: "Bank ownership",
        customerOwnership: "Customer ownership",
      },
    },
  },
} as const satisfies { fields: Record<string, Term>; tables: Record<string, TableTerms> };

export const TAKAFUL = {
  fields: {
    age: { label: "Age" },
    coverageAmount: { label: "Coverage amount" },
    termYears: { label: "Term", unit: "years" },
    model: { label: "Model" },
    tabarruPercent: { label: "Tabarru allocation", unit: "%" },
    monthlyContribution: { label: "Monthly contribution" },
    total: { label: "Total contributions" },
    surplus: { label: "Illustrative surplus to participants" },
    tabarruPool: { label: "Tabarru pool" },
    annualRiskRatePercent: { label: "Assumed annual contribution rate (% of coverage)" },
  },
  tables: {},
} as const satisfies { fields: Record<string, Term>; tables: Record<string, TableTerms> };

export const ZAKAT = {
  fields: {
    currency: { label: "Currency" },
    nisabStandard: { label: "Nisab standard" },
    nisabUnits: { label: "Nisab weights" },
    goldPricePerGram: { label: "Gold price per gram" },
    silverPricePerGram: { label: "Silver price per gram" },
    livePrices: { label: "Use live prices" },
    metalRateSource: { label: "Live gold and silver prices from" },
    goldEntry: { label: "How to enter gold" },
    goldValue: { label: "Gold value" },
    goldWeight: { label: "Gold weight" },
    goldKarat: { label: "Gold karat" },
    silverEntry: { label: "How to enter silver" },
    silverValue: { label: "Silver value" },
    silverWeight: { label: "Silver weight" },
    weightUnit: { label: "Weight unit" },
    cashSavings: { label: "Cash savings" },
    inventory: { label: "Business inventory" },
    receivables: { label: "Debts owed to you" },
    zakatMode: { label: "Zakat mode" },
    businessReceivables: { label: "Business receivables" },
    shares: { label: "Shares and investments" },
    foreignCurrency: { label: "Foreign currency" },
    crypto: { label: "Crypto" },
    rentalIncome: { label: "Saved rental income" },
    /** Deals saved before Phase 137 were entered under this label. */
    debtsOwed: { label: "Debts you owe" },
    debtsDueSoon: { label: "Debts due within the next 12 months" },
    /** The note (for example "85 g gold") comes from nisabBasis in lib/zakat.ts. */
    nisab: { label: "Nisab threshold" },
    zakatableWealth: { label: "Total zakatable wealth", note: "assets less debts you owe" },
    /** Used only when jewellery was left out. */
    wealthWithoutJewellery: { label: "Total zakatable wealth", note: "assets less jewellery you wear and debts you owe" },
    school: { label: "School of thought" },
    jewellery: { label: "Personal jewellery worn regularly" },
    eligible: { label: "Wealth meets nisab?" },
    assetBreakdown: { label: "Your assets", note: "share of all assets entered, before jewellery and debts are taken off" },
    /** The note (for example "2.5% when eligible") comes from zakatRate in lib/zakat.ts. */
    zakatPayable: { label: "Zakat payable" },
    bankDeduction: { label: "Zakat already deducted by your bank this year" },
    remainingZakatToPay: { label: "Remaining zakat to pay", note: "after your bank's deduction" },
    zakatPaid: { label: "Paid so far", note: "payments you recorded for this saved calculation" },
    remainingAfterPayments: { label: "Remaining after payments", note: "never below 0" },
    zakatPayments: { label: "Payments", note: "your own record; nothing was sent or paid by NoorFinance" },
    yearType: { label: "Year type" },
    hawlStartDate: { label: "Hawl start date" },
    hawlDueDate: { label: "Hawl due date" },
    localHijriDate: { label: "Local Hijri date" },
  },
  tables: {},
} as const satisfies { fields: Record<string, Term>; tables: Record<string, TableTerms> };

/**
 * QUANT-1A: the Risk Lab page (/calculators/risk-lab) and its Sukuk rate risk tab (screen only).
 */
export const RISK_LAB_SCREEN = {
  tabs: { label: "Risk Lab tools", sukuk: "Sukuk rate risk" },
  sukuk: {
    intro:
      "Simulate how the value of a fixed-rental Sukuk could change over a horizon if rates move as in the Vasicek short-rate model. The value at the horizon includes rentals received by then.",
    fields: {
      face: "Face value",
      rentalRate: "Rental rate (% a year)",
      currentYield: "Current yield (% a year)",
      years: "Years to maturity",
      frequency: "Payment frequency",
      meanReversion: "Mean reversion speed (a)",
      longRunRate: "Long-run rate (b, % a year)",
      volatility: "Rate volatility (sigma, % a year)",
      horizon: "Horizon",
      confidence: "Confidence level",
      paths: "Paths",
      seed: "Seed",
    },
    frequencies: { 1: "Annual", 2: "Semiannual", 4: "Quarterly", 12: "Monthly" } as Readonly<Record<number, string>>,
    horizons: { 1: "1 month", 3: "3 months", 12: "1 year" } as Readonly<Record<number, string>>,
    advanced: "Advanced",
    longRunHelp: "Starts equal to the current yield until you change it.",
    seedHelp: "The same seed and inputs give the same results.",
    run: "Run",
    running: "Running…",
    freeFirst: "Run once to use your free calculation.",
    freeUsed: "The free plan includes one calculation. Upgrade to continue.",
    stale: "The inputs have changed since this run. Press Run to update.",
    cards: {
      base: "Base value today",
      mean: "Mean value at the horizon",
      valueAtRisk: (confidence: number) => `Value at Risk (${confidence}%)`,
      expectedShortfall: (confidence: number) => `Expected shortfall (${confidence}%)`,
      p5: "5th percentile value (P5)",
      p50: "Median value (P50)",
      p95: "95th percentile value (P95)",
    },
    noLoss: (confidence: number) => `No loss at ${confidence}%`,
    lossNote: "Largest loss from today's value in all but the worst outcomes.",
    shortfallNote: "Average loss in the worst outcomes.",
    runSummary: (paths: string, seed: string, horizon: string) => `${paths} paths, seed ${seed}, horizon ${horizon}.`,
    fanChart: { title: "Short rate paths: 5th, 50th and 95th percentiles", x: "Months from today", y: "Short rate (%)", p5: "5th percentile", p50: "Median", p95: "95th percentile" },
    histogramChart: { title: "Value at the horizon", x: "Value at the horizon", y: "Number of paths", base: "Base value today" },
    advice:
      "Simulation for education only. Not financial, investment or Shariah advice. Results depend entirely on the assumptions you enter, and real rates and prices can move outside every simulated range.",
  },
} as const;

/**
 * QUANT-1B: saving, sharing and the PDF / CSV / Excel report of a Sukuk rate risk run
 * (deal type "Sukuk Rate Risk"), plus the base value note on the page.
 */
export const SUKUK_RISK_REPORT = {
  dealType: "Sukuk Rate Risk",
  title: "Sukuk Rate Risk Report",
  subtitle:
    "Vasicek short-rate model, simulated with a fixed seed. The value at the horizon includes rentals received by then (not reinvested). Base value uses the model's rate curve, so it can differ slightly from the Bond & Sukuk page unless volatility is 0.",
  baseNote: "Base value uses the model's rate curve, so it can differ slightly from the Bond & Sukuk page unless volatility is 0.",
  saveNote: "Save, Share and the exports use the run shown above.",
  staleSave: "Run again to save, share or export these inputs.",
  tailCount: "Results beyond the VaR level",
  noLossUnknown: "No loss at this level",
  valueAtRisk: "Value at Risk",
  expectedShortfall: "Expected shortfall",
  fanTable: { title: "Short rate percentiles (% a year)", month: "Months from today", p5: "5th percentile", p50: "Median", p95: "95th percentile" },
  histogramTable: { title: "Value at the horizon: histogram", from: "From", to: "To", count: "Paths" },
  fanChart: {
    title: "Short rate paths: 5th, 50th and 95th percentiles",
    note: "Short rate in % a year. The scale starts at 0%; a rate below 0% is drawn at 0%.",
    start: "Today",
  },
  histogramChart: {
    title: "Value at the horizon",
    note: "Share of paths (%) in each range of value at the horizon (pairs of the saved histogram bars).",
  },
} as const;

/**
 * QUANT-1C: the Floating rent risk tab of the Risk Lab (Ijara and Diminishing Musharakah), its
 * saved deal ("Floating Rent Risk") and report.
 */
export const RISK_LAB_FLOATING = {
  tab: "Floating rent risk",
  dealType: "Floating Rent Risk",
  intro:
    "Simulate how KIBOR could move each year and what that means for floating rent on Ijara or Diminishing Musharakah home finance. Rent resets each year at KIBOR + margin, within any cap and floor, and never below 0%.",
  assumption: "Simulated KIBOR is an assumption, not a forecast.",
  baseCase: "Base case: KIBOR is the starting KIBOR in year 1 and the long-run rate in every later year.",
  typeHelp: "Ijara and Diminishing Musharakah use the same rent rule here (rent on the bank's remaining share), so their numbers are the same.",
  fields: {
    propertyPrice: "Property price",
    downPaymentPercent: "Down payment (%)",
    tenureYears: "Tenure (years)",
    financeType: "Finance type",
    paymentMethod: "Payment method",
    startingKibor: "Starting KIBOR (% a year)",
    longRunKibor: "Long-run KIBOR (b, % a year)",
    margin: "Margin over KIBOR (% a year)",
    cap: "Cap (% a year, optional)",
    floor: "Floor (% a year, optional)",
    meanReversion: "Mean reversion speed (a)",
    volatility: "KIBOR volatility (sigma, % a year)",
    confidence: "Confidence level",
    income: "Monthly income (optional)",
    paths: "Paths",
    seed: "Seed",
  },
  methods: { equal: "Equal unit purchase", level: "Level monthly payment" } as Readonly<Record<string, string>>,
  longRunHelp: "Starts equal to the starting KIBOR until you change it.",
  baseHeading: "Base case",
  simulatedHeading: "Simulated paths",
  cards: {
    baseTotalRent: "Total rent (base case)",
    baseTotalPaid: "Total paid (base case)",
    baseHighestPayment: "Highest monthly payment (base case)",
    basePaymentToIncome: "Payment as % of income (base case)",
    meanTotalRent: "Mean total rent",
    p5TotalRent: "Total rent, 5th percentile (P5)",
    p50TotalRent: "Total rent, median (P50)",
    p95TotalRent: "Total rent, 95th percentile (P95)",
    meanTotalPaid: "Mean total paid",
    valueAtRisk: (confidence: number) => `Extra rent at risk, VaR (${confidence}%)`,
    expectedShortfall: (confidence: number) => `Expected shortfall of extra rent (${confidence}%)`,
    highestP5: "Highest monthly payment, P5",
    highestP50: "Highest monthly payment, P50",
    highestP95: "Highest monthly payment, P95",
    incomeP5: "Payment as % of income, P5",
    incomeP50: "Payment as % of income, P50",
    incomeP95: "Payment as % of income, P95",
    shareAbove: "Paths with payment above 40% of income",
  },
  noLoss: (confidence: number) => `No extra rent at ${confidence}%`,
  noLossUnknown: "No extra rent at this level",
  valueAtRisk: "Extra rent at risk, VaR",
  expectedShortfall: "Expected shortfall of extra rent",
  lossNote: (confidence: number) => `Extra total rent compared with the base case, exceeded in only ${100 - confidence}% of paths.`,
  shortfallNote: (confidence: number) => `Average extra rent in the worst ${100 - confidence}% of paths.`,
  tailCount: "Results beyond the VaR level",
  runSummary: (paths: string, seed: string, years: number) => `${paths} paths, seed ${seed}, ${years} years.`,
  fanChart: { title: "KIBOR by year: 5th, 50th and 95th percentiles", x: "Year", y: "KIBOR (%)", p5: "5th percentile", p50: "Median", p95: "95th percentile" },
  histogramChart: { title: "Total rent over the term", x: "Total rent", y: "Number of paths", base: "Base case" },
  report: {
    title: "Floating Rent Risk Report",
    kiborTable: { title: "KIBOR percentiles by year (% a year)", year: "Year", p5: "5th percentile", p50: "Median", p95: "95th percentile" },
    histogramTable: { title: "Total rent: histogram", from: "From", to: "To", count: "Paths" },
    fanNote: "KIBOR in % a year. The scale starts at 0%; a rate below 0% is drawn at 0%.",
    histogramNote: "Share of paths (%) in each range of total rent (pairs of the saved histogram bars).",
    start: "Year 1",
    end: (years: string) => `Year ${years}`,
  },
} as const;

/**
 * QUANT-NAV: the Risk Lab as its own item in the top navigation (/risk-lab), and its page heading.
 * The description is the same sentence the page had under /calculators/risk-lab.
 */
export const RISK_LAB_PAGE = {
  nav: "Risk Lab",
  path: "/risk-lab",
  oldPath: "/calculators/risk-lab",
  back: "← Home",
  eyebrow: "NOORFINANCE RISK LAB",
  title: "Risk Lab",
  // QUANT-1F: the description now covers all three tabs (it named only the Sukuk tab before).
  description:
    "Simulate how rates and property values could move, and what that means for a Sukuk's value, floating rent and your home ownership share, with Value at Risk and expected shortfall.",
} as const;

/**
 * QUANT-1D: the rate model choice (Vasicek or CIR) on both Risk Lab tabs, the CIR wording, the
 * Vasicek versus CIR comparison (screen only) and the CIR rows of the reports.
 */
export const RISK_LAB_MODELS = {
  label: "Rate model",
  vasicek: "Vasicek",
  cir: "CIR",
  names: { vasicek: "Vasicek", cir: "CIR" } as Readonly<Record<string, string>>,
  cirLine: "The CIR model keeps rates from going below zero in this simulation.",
  cirVolatility: "CIR volatility (sigma, %)",
  cirVolatilityHelp: "In CIR, rate moves grow with the square root of the rate: sigma x square root of the rate, a year.",
  vasicekForComparison: "Used for the Vasicek side of the comparison.",
  feller:
    "With these inputs 2ab is below sigma squared (the Feller condition fails), so the CIR rate can reach 0% in this simulation. It still runs.",
  fellerHolds: "Holds (2ab is at least sigma squared)",
  fellerFails: "Fails: the rate can reach 0%",
  sukukIntro:
    "Simulate how the value of a fixed-rental Sukuk could change over a horizon if rates move as in the CIR short-rate model (monthly steps). The value at the horizon includes rentals received by then.",
  sukukSubtitle:
    "CIR short-rate model, simulated with a fixed seed and monthly steps. The value at the horizon includes rentals received by then (not reinvested). Base value uses the model's rate curve, so it can differ slightly from the Bond & Sukuk page unless volatility is 0.",
  runModel: (name: string) => `Rate model: ${name}.`,
  report: {
    model: "Rate model",
    feller: "Feller condition (2ab at least sigma squared)",
    modelNote: "Model note",
  },
  compare: {
    heading: "Vasicek and CIR compared",
    note: "The same inputs and seed, run with each model. Vasicek uses the rate volatility above; CIR uses the CIR volatility. Shown on screen only, not saved or exported.",
    measure: "Measure",
    vasicek: "Vasicek",
    cir: "CIR",
    unavailable: "The Vasicek run for the comparison could not be shown with these inputs.",
    chartTitle: (what: string) => `${what}: Vasicek and CIR, 5th, 50th and 95th percentiles`,
    sukukRate: "Short rate",
    kibor: "KIBOR",
    rateAtEnd: (what: string, where: string, p: string) => `${what} at ${where}, ${p}`,
  },
} as const;

/**
 * QUANT-1E: the Asset value tab of the Risk Lab: the Asset value simulation (geometric Brownian
 * motion on a property's market value and the customer's ownership share; saved as "Asset Value
 * Simulation") and the Black-Scholes reference pricing (screen only, never saved or exported).
 */
export const RISK_LAB_ASSET = {
  tab: "Asset value",
  dealType: "Asset Value Simulation",
  heading: "Asset value simulation",
  intro:
    "Simulate how a property's market value could move over a horizon with geometric Brownian motion, and what that means for the value of your ownership share in Diminishing Musharakah home finance.",
  assumption: "Simulated property values are an assumption, not a forecast.",
  shareNote: "Your share's value is your ownership share times the simulated market value. It does not change the buyout price agreed in your contract.",
  fields: {
    propertyValue: "Property market value today",
    ownershipPercent: "Your ownership share (%)",
    drift: "Expected growth (drift, mu, % a year)",
    volatility: "Volatility (sigma, % a year)",
    horizonYears: "Horizon (years)",
    confidence: "Confidence level",
    paths: "Paths",
    seed: "Seed",
    antithetic: "Antithetic draws",
  },
  antitheticHelp: "Pairs each random draw with its opposite, which usually makes the mean steadier.",
  run: "Run simulation",
  todayHeading: "Today",
  simulatedHeading: "At the horizon",
  cards: {
    propertyToday: "Property market value today",
    shareToday: "Your share's value today",
    meanValue: "Mean property value",
    p5Value: "Property value, 5th percentile (P5)",
    p50Value: "Property value, median (P50)",
    p95Value: "Property value, 95th percentile (P95)",
    meanShare: "Mean value of your share",
    p5Share: "Your share, 5th percentile (P5)",
    p50Share: "Your share, median (P50)",
    p95Share: "Your share, 95th percentile (P95)",
    valueAtRisk: (confidence: number) => `Value at Risk of your share (${confidence}%)`,
    expectedShortfall: (confidence: number) => `Expected shortfall of your share (${confidence}%)`,
  },
  noLoss: (confidence: number) => `No loss at ${confidence}%`,
  noLossUnknown: "No loss at this level",
  valueAtRisk: "Value at Risk of your share",
  expectedShortfall: "Expected shortfall of your share",
  lossNote: (confidence: number) => `Loss in your share's value from today, exceeded in only ${100 - confidence}% of paths.`,
  shortfallNote: (confidence: number) => `Average loss in your share's value in the worst ${100 - confidence}% of paths.`,
  tailCount: "Results beyond the VaR level",
  runSummary: (paths: string, seed: string, horizon: string, antithetic: boolean) =>
    `${paths} paths, seed ${seed}, horizon ${horizon} years${antithetic ? ", antithetic draws" : ""}.`,
  fanChart: { title: "Property value: 5th, 50th and 95th percentiles", x: "Years from today", y: "Property value", p5: "5th percentile", p50: "Median", p95: "95th percentile" },
  histogramChart: { title: "Property value at the horizon", x: "Property value at the horizon", y: "Number of paths", base: "Value today" },
  report: {
    title: "Asset Value Simulation Report",
    subtitle:
      "Geometric Brownian motion, sampled exactly with a fixed seed: value at the horizon = value today x exp((mu - sigma squared / 2) x T + sigma x square root of T x Z). Value at Risk and expected shortfall are of your share's value, measured from today.",
    yes: "Yes",
    no: "No",
    bandsTable: { title: "Property value percentiles", years: "Years from today", p5: "5th percentile", p50: "Median", p95: "95th percentile" },
    histogramTable: { title: "Property value at the horizon: histogram", from: "From", to: "To", count: "Paths" },
    fanNote: "Property value in money. The scale starts at 0.",
    histogramNote: "Share of paths (%) in each range of property value at the horizon (pairs of the saved histogram bars).",
    start: "Today",
    end: (years: string) => `Year ${years}`,
  },
  blackScholes: {
    heading: "Black-Scholes reference pricing",
    note:
      "Reference tool only. Black-Scholes prices conventional options, which are not Islamic instruments and which many scholars do not permit. It is shown to explain market reference prices and the maths of risk, not as a product or a recommendation.",
    intro: "European call and put prices from the Black-Scholes formula, with a Monte Carlo price from the same model as the number of draws grows. Shown on screen only, not saved or exported.",
    fields: {
      spot: "Spot price",
      strike: "Strike price",
      rate: "Rate (% a year)",
      dividend: "Dividend yield (% a year)",
      volatility: "Volatility (sigma, % a year)",
      maturity: "Maturity (years)",
      seed: "Seed",
    },
    run: "Run pricing",
    cards: {
      call: "Call price",
      put: "Put price",
      callMinusPut: "Call minus put",
      forwardGap: "Spot x e^(-qT) minus strike x e^(-rT)",
      parity: "Put-call parity",
      monteCarloCall: (draws: string) => `Call price, Monte Carlo (${draws} draws)`,
      monteCarloPut: (draws: string) => `Put price, Monte Carlo (${draws} draws)`,
    },
    parityHolds: "Holds",
    parityFails: "Does not hold",
    parityNote: "Call minus put equals spot x e^(-qT) minus strike x e^(-rT).",
    edges: {
      strikeZero: "Strike 0: the call is worth the spot price discounted at the dividend yield, and the put is worth 0.",
      maturityZero: "Maturity 0: the prices are the values if exercised today.",
      volatilityZero: "Volatility 0: the price is the discounted gain on the certain forward price.",
    } as Readonly<Record<string, string>>,
    runSummary: (draws: string, seed: string) => `${draws} draws, seed ${seed}.`,
    convergence: {
      heading: "Monte Carlo against the exact price",
      note: "One stream of draws with the seed below; each point uses the first n draws. The band is the Monte Carlo price plus or minus 1.96 standard errors.",
      chartTitle: "Call price: Monte Carlo against the exact price",
      x: "Number of draws",
      y: "Call price",
      monteCarlo: "Monte Carlo",
      exact: "Exact (Black-Scholes)",
      band: "95% band",
      draws: "Draws",
      mcCall: "Monte Carlo call",
      exactCall: "Exact call",
      difference: "Difference",
      error: "Standard error",
      unavailable: "The Monte Carlo check cannot be shown with these inputs, because its numbers are too large.",
    },
  },
} as const;
