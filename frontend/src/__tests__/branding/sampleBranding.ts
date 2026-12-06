import { deflateSync } from "node:zlib";
import { calculatorReportFor } from "../../lib/calculatorReports";
import { BRANDING_LOGO_KEY, BRANDING_SETTINGS_KEY, type BrandingLogo, type BrandingSettings } from "../../lib/branding";
import type { ReportData } from "../../lib/pdfReport";

/**
 * BR-1: SAMPLE VALUES FOR TESTS ONLY. None of this is ever shown in the app.
 */
export const SAMPLE_NAME = "SAMPLE ADVISOR - TEST ONLY";
export const SAMPLE_LINE = "Licence SAMPLE-000";
export const SAMPLE_ASSUMPTIONS = "Rates are the SAMPLE rates.\n\n  Fees are not included.  \nTEST ONLY note.";

export const SAMPLE_SETTINGS: BrandingSettings = {
  version: 1,
  enabled: true,
  name: SAMPLE_NAME,
  line: SAMPLE_LINE,
  cover: true,
  assumptions: SAMPLE_ASSUMPTIONS,
};

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let index = 0; index < 4; index += 1) out[4 + index] = type.charCodeAt(index);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

/** A real, valid RGB PNG of the given size (one green colour). */
export function makePng(width: number, height: number): Uint8Array {
  const ihdr = new Uint8Array(13);
  const view = new DataView(ihdr.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  ihdr.set([8, 2, 0, 0, 0], 8);
  const raw = new Uint8Array(height * (1 + width * 3));
  for (let row = 0; row < height; row += 1) {
    const start = row * (1 + width * 3);
    raw[start] = 0;
    for (let col = 0; col < width; col += 1) raw.set([26, 61, 46], start + 1 + col * 3);
  }
  const parts = [
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", new Uint8Array(deflateSync(raw))),
    chunk("IEND", new Uint8Array(0)),
  ];
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

/** A minimal 16 x 16 JPEG stream (start, JFIF, frame, scan, end): enough for the format and size checks. */
export const SAMPLE_JPEG_16 = new Uint8Array([
  0xff, 0xd8,
  0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00,
  0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x10, 0x00, 0x10, 0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01,
  0xff, 0xda, 0x00, 0x0c, 0x03, 0x01, 0x00, 0x02, 0x11, 0x03, 0x11, 0x00, 0x3f, 0x00,
  0x00, 0x00,
  0xff, 0xd9,
]);

export function base64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64");
}

export const SAMPLE_PNG_16 = makePng(16, 16);

export const SAMPLE_LOGO: BrandingLogo = {
  dataUrl: `data:image/png;base64,${base64(SAMPLE_PNG_16)}`,
  format: "PNG",
  width: 16,
  height: 16,
};

/** Put sample branding in this browser's storage. */
export function storeSample(settings: Partial<BrandingSettings> = {}, logo: BrandingLogo | null = SAMPLE_LOGO): void {
  window.localStorage.setItem(BRANDING_SETTINGS_KEY, JSON.stringify({ ...SAMPLE_SETTINGS, ...settings }));
  if (logo) window.localStorage.setItem(BRANDING_LOGO_KEY, JSON.stringify(logo));
}

export const GENERATED = new Date("2026-12-05T10:00:00Z");

/**
 * The seven reports of pdfReportUnchanged.test.ts (copied, not imported, so that file is never
 * touched) and the hashes it pins, taken before PDF branding existed.
 */
const schedule = Array.from({ length: 14 }, (_, index) => ({ month: index + 1, payment: 1800, principal: 800, profit: 1000, balance: 240000 - 800 * (index + 1) }));

export const PLAIN_REPORTS: Array<[string, ReportData]> = [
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

export const PLAIN_HASHES: Record<string, string> = {
  Ijara: "41a680a2a0d79690ee742e8a81a04e49473958dc7134d7a9862e116280277a41",
  Murabaha: "629a3ad75f5135babebbf72b41f6635c936ab3a87725f395ffab097c31488752",
  Musharaka: "eb390081ef7b6859216e37a92e48f4c6435e90d83a6535c28e48e70e0885d7ea",
  Takaful: "4ad05ed6cb0ac8a975b0a017be58a21e16cb0c058354658c18d82570c5b29fb1",
  Zakat: "dcd22a38cc37bcba7e9fc7eec0b5c114d1ac1e7e572128193042d85bb43cd15b",
  "Islamic Mortgage": "9f3fabf1cd9afde70f3b2d5f9a6136ba37960c3666601f45db39675672541223",
  Bond: "56de31825a992293980c1e3f89cd8d0cc5c4aba6a4e157dfc32243ab3a40fa94",
};

/** Words that must never be in branded text: a named standard. */
export const NO_STANDARD = /AAOIFI|IFSB|IFRS|\bstandard\b/i;

/** The text of each page from raw PDF bytes (same reading as helpers/readers.ts readPdf). */
export function pageTexts(raw: string): string[] {
  const pages: string[] = [];
  for (const match of raw.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
    const body = match[1];
    if (!/\bBT\b/.test(body)) continue;
    pages.push([...body.matchAll(/\(((?:\\.|[^\\)])*)\)\s*Tj/g)].map((m) => m[1].replace(/\\([()\\])/g, "$1")).join("\n"));
  }
  return pages;
}

/** How many image objects the PDF holds. */
export function imageCount(raw: string): number {
  return (raw.match(/\/Subtype \/Image/g) ?? []).length;
}
