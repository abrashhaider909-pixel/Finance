import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { calculatorReportFor } from "../../lib/calculatorReports";
import { buildReport, type ReportData } from "../../lib/pdfReport";

/**
 * Phase 145C: lib/pdfReport.ts gained an optional `charts` field. Without it the PDF must be
 * exactly what it was before. The hashes below were taken from the real PDF bytes BEFORE the
 * charts code was added (fixed generated date, creation date and file id), so any change to the
 * PDF of these reports, however small, fails this test.
 */

const GENERATED = new Date("2026-12-05T10:00:00Z");
const schedule = Array.from({ length: 14 }, (_, index) => ({ month: index + 1, payment: 1800, principal: 800, profit: 1000, balance: 240000 - 800 * (index + 1) }));

const REPORTS: Array<[string, ReportData]> = [
  ["Ijara", calculatorReportFor("Ijara", { propertyPrice: 300000, downPaymentPercent: 20, ijaraRate: 5, leaseTermYears: 25, residualValuePercent: 0, rentOnRemaining: true },
    { monthlyPayment: 1800, totalPaid: 450500, totalRent: 150500, downAmount: 60000, financed: 240000, residualValue: 0,
      amortizationSchedule: schedule.map((row) => ({ year: 1, month: row.month, monthlyPayment: 1800, rent: 1000, equity: 800, cumulativeEquity: 800 * row.month, remainingFinanced: row.balance })) })!],
  ["Murabaha", calculatorReportFor("Murabaha", { assetCost: 100000, profitRate: 5, tenureMonths: 12, downPayment: 10000 },
    { totalPayable: 94500, monthlyInstallment: 7875, profitAmount: 4500, profitRatio: 5, amortizationSchedule: schedule })!],
  ["Musharaka", calculatorReportFor("Musharaka", { totalProjectCost: 500000, bankContributionPercent: 70, customerContributionPercent: 30, expectedAnnualProfitPercent: 12,
    bankProfitSharePercent: 60, customerProfitSharePercent: 40, tenureYears: 5 },
  { bankInvestment: 350000, customerInvestment: 150000, annualProfit: 60000, bankProfit: 36000, customerProfit: 24000, monthlyBuyout: 5833.33, bankRoe: 10.29, customerRoe: 16,
    ownershipSchedule: [{ year: 1, buyoutThisYear: 70000, cumulativeBuyout: 70000, bankOwnership: 56, customerOwnership: 44 }] })!],
  ["Takaful", calculatorReportFor("Takaful", { coverage: 100000, age: 35, termYears: 10 }, { annualContribution: 1200, tabarru: 840, potentialSurplus: 120 })!],
  ["Zakat", calculatorReportFor("Zakat", { cash: 10000, gold: 2000, silver: 500, liabilities: 1000 }, { netWealth: 11500, nisab: 5000, zakatDue: 287.5 })!],
  ["Islamic Mortgage", calculatorReportFor("Islamic Mortgage",
    { propertyPrice: 300000, downPaymentPercent: 20, profitRatePercent: 5, tenureYears: 25, type: "Diminishing Musharakah" },
    { monthlyPayment: 1800, totalProfit: 150500, totalPaid: 450500, amortizationSchedule: schedule })!],
  ["Bond", {
    title: "Bond Pricing Report",
    subtitle: "Bond",
    inputs: [{ label: "Face value", value: 1000, format: "money" }, { label: "Coupon rate", value: 5, format: "percent" }],
    results: [{ label: "Clean price", value: 1077.95, format: "money" }, { label: "Macaulay duration", value: 7.7618, format: "number", decimals: 4, suffix: " y" }],
    tables: [{ title: "Cash flows", columns: [{ key: "period", label: "Period", format: "number", decimals: 0 }, { key: "cashFlow", label: "Cash flow", format: "money" }],
      rows: Array.from({ length: 20 }, (_, index) => ({ period: index + 1, cashFlow: 25 })), minRowsOnPage: 10 }],
    audit: { id: "audit-0001", qrDataUrl: null },
    fileName: "bond",
  }],
];

async function pdfHash(data: ReportData): Promise<string> {
  const pdf = await buildReport({ ...data, generatedAt: GENERATED });
  pdf.setCreationDate(GENERATED);
  pdf.setFileId("00000000000000000000000000000000");
  return createHash("sha256").update(pdf.output(), "latin1").digest("hex");
}

/** Taken from lib/pdfReport.ts as it was before Phase 145C. */
const BEFORE: Record<string, string> = {
  Ijara: "41a680a2a0d79690ee742e8a81a04e49473958dc7134d7a9862e116280277a41",
  Murabaha: "629a3ad75f5135babebbf72b41f6635c936ab3a87725f395ffab097c31488752",
  Musharaka: "eb390081ef7b6859216e37a92e48f4c6435e90d83a6535c28e48e70e0885d7ea",
  Takaful: "4ad05ed6cb0ac8a975b0a017be58a21e16cb0c058354658c18d82570c5b29fb1",
  Zakat: "dcd22a38cc37bcba7e9fc7eec0b5c114d1ac1e7e572128193042d85bb43cd15b",
  "Islamic Mortgage": "9f3fabf1cd9afde70f3b2d5f9a6136ba37960c3666601f45db39675672541223",
  Bond: "56de31825a992293980c1e3f89cd8d0cc5c4aba6a4e157dfc32243ab3a40fa94",
};

describe("the PDF of the other reports is unchanged (no charts field)", () => {
  it.each(REPORTS)("%s", async (name, data) => {
    expect(data.charts).toBeUndefined();
    const hash = await pdfHash(data);
    expect(hash).toBe(await pdfHash({ ...data }));
    expect(hash).toBe(BEFORE[name]);
  });
});
