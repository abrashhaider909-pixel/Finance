import type { jsPDF } from "jspdf";
import { trackBusy } from "./idle";
import { reportForDownload } from "./branding";

/**
 * One PDF layout and one value formatter shared by the calculators.
 *
 * Layout on every page: header band (brand + generated date), content,
 * footer (disclaimer + "Page X of Y"). Content is: title, inputs, key results,
 * optional audit block (ID + QR), then schedule tables. Schedule tables repeat
 * their header row on every page and never split a row across pages.
 */

export type ReportFormat = "money" | "percent" | "number" | "date" | "text";

export type ReportField = {
  label: string;
  value: unknown;
  format?: ReportFormat;
  /** Decimal places for money / percent / number. */
  decimals?: number;
  /** Appended after a formatted value, e.g. " yrs". Not shown for "-". */
  suffix?: string;
};

export type ReportColumn = {
  key: string;
  label: string;
  format?: ReportFormat;
  decimals?: number;
};

export type ReportTable = {
  title: string;
  columns: ReportColumn[];
  rows: Record<string, unknown>[];
  note?: string;
  /** Start the table on a new page unless at least this many body rows fit on the current one. */
  minRowsOnPage?: number;
};

/**
 * Phase 145C: a chart drawn in the PDF only, with lines and boxes (CSV and Excel ignore it).
 * `afterTable` is the index in [...tables, ...pdfOnlyTables] after which it is drawn; without it
 * (or past the last table) it is drawn after every table.
 */
export type ReportLineChart = {
  kind: "line";
  title: string;
  note?: string;
  series: Array<{ label: string; values: number[]; dashed?: boolean }>;
  startLabel: string;
  endLabel: string;
  afterTable?: number;
};

export type ReportBarChart = {
  kind: "bar";
  title: string;
  note?: string;
  bars: Array<{ label: string; value: number; highlight?: boolean }>;
  afterTable?: number;
};

export type ReportChart = ReportLineChart | ReportBarChart;

export type ReportAudit = {
  id: string;
  /** PNG data URL. When omitted, buildReport generates one locally for the ID; null means no QR. */
  qrDataUrl?: string | null;
};

/** BR-1: who prepared the report (PDF branding, from this browser only). */
export type ReportBrand = {
  name: string;
  line?: string;
  logo?: { dataUrl: string; format: "PNG" | "JPEG"; width: number; height: number } | null;
};

export type ReportData = {
  title: string;
  subtitle?: string;
  generatedAt?: Date;
  inputs: ReportField[];
  results: ReportField[];
  tables?: ReportTable[];
  /** Printed after `tables` in the PDF only; CSV and Excel ignore them. Optional, used by Zakat. */
  pdfOnlyTables?: ReportTable[];
  /** Phase 145C: charts printed in the PDF only. Optional; without it the PDF is exactly as before. */
  charts?: ReportChart[];
  audit?: ReportAudit | null;
  disclaimer?: string;
  fileName?: string;
  /** BR-1: "Prepared by" (and logo) in the header of every page. Optional; without it the PDF is exactly as before. */
  brand?: ReportBrand;
  /** BR-1: a cover page first. Optional; without it the PDF is exactly as before. */
  cover?: boolean;
  /** BR-1: an "Assumptions and notes" page at the end. Optional; without it the PDF is exactly as before. */
  assumptions?: string[];
  /** CLIENTS-1: "Prepared for {client}" (set only by the Clients page). Optional; without it the PDF is exactly as before. */
  preparedFor?: string;
};

export const DEFAULT_DISCLAIMER =
  "Educational estimate only. Not financial, legal, tax, or Shariah advice. Actual terms and outcomes depend on the provider and contract; consult qualified professionals.";

const EMPTY = "-";

const BRAND: [number, number, number] = [26, 61, 46];
const INK: [number, number, number] = [48, 58, 51];
const MUTED: [number, number, number] = [100, 107, 101];
const RULE: [number, number, number] = [220, 227, 221];
const STRIPE: [number, number, number] = [245, 247, 244];

const MARGIN = 16;
const HEADER_H = 18; // header band height from top of page
const FOOTER_H = 22; // reserved space above bottom edge
const CONTENT_TOP = HEADER_H + 8;
// Schedule-table row height: 8pt text x 1.15 line height + 2 x 1.6mm padding, rounded up.
const TABLE_ROW_H = 6.6;
// Phase 145C: chart sizes (mm) and the series colours (brand green, gold, blue).
const CHART_LINE_H = 62;
const CHART_BAR_ROW_H = 8;
const CHART_COLORS: Array<[number, number, number]> = [[26, 61, 46], [176, 125, 32], [45, 95, 160]];

const numberFormatters = new Map<string, Intl.NumberFormat>();
function numberFormatter(decimals: number): Intl.NumberFormat {
  const key = String(decimals);
  let formatter = numberFormatters.get(key);
  if (!formatter) {
    formatter = new Intl.NumberFormat("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
    numberFormatters.set(key, formatter);
  }
  return formatter;
}

const dateFormatter = new Intl.DateTimeFormat("en-US", { year: "numeric", month: "short", day: "2-digit" });
const dateTimeFormatter = new Intl.DateTimeFormat("en-US", {
  year: "numeric",
  month: "short",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

export function toFiniteNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

export function toDate(value: unknown): Date | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value === "string" || typeof value === "number") {
    if (typeof value === "number" && !Number.isFinite(value)) return null;
    if (typeof value === "string" && value.trim() === "") return null;
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  return null;
}

/**
 * Format any value for the report. NaN, Infinity, null, undefined, empty
 * strings and unparseable dates all render as "-".
 *
 * percent expects percentage points: 5 -> "5.00%".
 */
export function formatValue(value: unknown, format: ReportFormat = "text", decimals?: number): string {
  if (value === null || value === undefined) return EMPTY;
  switch (format) {
    case "money": {
      const n = toFiniteNumber(value);
      return n === null ? EMPTY : numberFormatter(decimals ?? 2).format(n);
    }
    case "percent": {
      const n = toFiniteNumber(value);
      return n === null ? EMPTY : `${numberFormatter(decimals ?? 2).format(n)}%`;
    }
    case "number": {
      const n = toFiniteNumber(value);
      return n === null ? EMPTY : numberFormatter(decimals ?? 2).format(n);
    }
    case "date": {
      const d = toDate(value);
      return d === null ? EMPTY : dateFormatter.format(d);
    }
    case "text":
    default: {
      if (typeof value === "number") return Number.isFinite(value) ? String(value) : EMPTY;
      if (typeof value === "string") return value.trim() === "" ? EMPTY : value;
      if (typeof value === "boolean") return value ? "Yes" : "No";
      if (value instanceof Date) return formatValue(value, "date");
      try {
        return JSON.stringify(value) ?? EMPTY;
      } catch {
        return EMPTY;
      }
    }
  }
}

function formatField(field: ReportField): string {
  const text = formatValue(field.value, field.format, field.decimals);
  return text === EMPTY || !field.suffix ? text : `${text}${field.suffix}`;
}

/** Generate a QR code PNG data URL locally (no network request). Returns null on failure. */
export async function makeQrDataUrl(text: string): Promise<string | null> {
  try {
    const { toDataURL } = await import("qrcode");
    return await toDataURL(text, { width: 200, margin: 1, errorCorrectionLevel: "M" });
  } catch {
    return null;
  }
}

function lastTableY(pdf: jsPDF, fallback: number): number {
  const finalY = (pdf as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY;
  return typeof finalY === "number" ? finalY : fallback;
}

// ---------------------------------------------------------------------------
// BR-1: PDF branding. These helpers are only called when the report has `brand`, `cover` or
// `assumptions`; a report without them never reaches any of this code.
// ---------------------------------------------------------------------------

/** One name for the logo image, so the file holds it once however many pages show it. */
const BRAND_LOGO_ALIAS = "noorfinance-brand-logo";

/** Draw the logo inside a box, keeping its shape. Returns the size drawn, or null if it could not be drawn. */
function drawBrandLogo(pdf: jsPDF, brand: ReportBrand, x: number, y: number, maxW: number, maxH: number): { w: number; h: number } | null {
  const logo = brand.logo;
  if (!logo || !(logo.width > 0) || !(logo.height > 0)) return null;
  const scale = Math.min(maxW / logo.width, maxH / logo.height);
  const w = logo.width * scale;
  const h = logo.height * scale;
  try {
    pdf.addImage(logo.dataUrl, logo.format, x, y, w, h, BRAND_LOGO_ALIAS);
    return { w, h };
  } catch {
    return null;
  }
}

/** The text cut to fit one line of the given width (with "..." when cut). */
function fitOneLine(pdf: jsPDF, text: string, width: number): string {
  if (pdf.getTextWidth(text) <= width) return text;
  let cut = text;
  while (cut.length > 1 && pdf.getTextWidth(`${cut}...`) > width) cut = cut.slice(0, -1);
  return `${cut.trimEnd()}...`;
}

/** "Prepared by {name}" (after the logo) between "NoorFinance" and the generated date. */
function drawBrandHeader(pdf: jsPDF, brand: ReportBrand, pageWidth: number, stamp: string): void {
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(13);
  const left = MARGIN + pdf.getTextWidth("NoorFinance") + 6;
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(8.5);
  const right = pageWidth - MARGIN - pdf.getTextWidth(stamp) - 6;
  let x = left;
  const logo = drawBrandLogo(pdf, brand, x, 4.5, 24, 8);
  if (logo) x += logo.w + 3;
  const room = right - x;
  if (room < 12) return;
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(8.5);
  pdf.setTextColor(...INK);
  pdf.text(fitOneLine(pdf, `Prepared by ${brand.name}`, room), x, 11);
}

/** The cover page (page 1): logo, title, subtitle, who prepared it, the date and the disclaimer. */
function drawCover(pdf: jsPDF, data: ReportData, contentWidth: number, contentBottom: number, generatedAt: Date): void {
  const brand = data.brand;
  let y = CONTENT_TOP + 18;
  if (brand) {
    const logo = drawBrandLogo(pdf, brand, MARGIN, y, 40, 20);
    if (logo) y += logo.h + 12;
  }
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(22);
  pdf.setTextColor(...BRAND);
  const titleLines = pdf.splitTextToSize(data.title, contentWidth) as string[];
  pdf.text(titleLines, MARGIN, y);
  y += titleLines.length * 9;
  if (data.subtitle) {
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(11);
    pdf.setTextColor(...MUTED);
    const subLines = pdf.splitTextToSize(data.subtitle, contentWidth) as string[];
    pdf.text(subLines, MARGIN, y);
    y += subLines.length * 5.5;
  }
  y += 14;
  if (brand) {
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(12);
    pdf.setTextColor(...INK);
    const byLines = pdf.splitTextToSize(`Prepared by ${brand.name}`, contentWidth) as string[];
    pdf.text(byLines, MARGIN, y);
    y += byLines.length * 6;
    if (brand.line) {
      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(10);
      pdf.setTextColor(...MUTED);
      const lineLines = pdf.splitTextToSize(brand.line, contentWidth) as string[];
      pdf.text(lineLines, MARGIN, y);
      y += lineLines.length * 5;
    }
    y += 4;
  }
  // CLIENTS-1: "Prepared for {client}" on the cover. Without `preparedFor` nothing here runs.
  if (data.preparedFor) {
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(12);
    pdf.setTextColor(...INK);
    const forLines = pdf.splitTextToSize(`Prepared for ${data.preparedFor}`, contentWidth) as string[];
    pdf.text(forLines, MARGIN, y);
    y += forLines.length * 6 + 4;
  }
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(10);
  pdf.setTextColor(...INK);
  pdf.text(`Date: ${dateFormatter.format(generatedAt)}`, MARGIN, y);
  pdf.setFont("helvetica", "italic");
  pdf.setFontSize(9);
  pdf.setTextColor(...MUTED);
  const disclaimerLines = pdf.splitTextToSize(data.disclaimer ?? DEFAULT_DISCLAIMER, contentWidth) as string[];
  pdf.text(disclaimerLines, MARGIN, contentBottom - 6 - disclaimerLines.length * 4.5);
}

/** The "Assumptions and notes" page(s), at the end. */
function drawAssumptions(pdf: jsPDF, lines: string[], brand: ReportBrand | undefined, contentWidth: number, contentBottom: number): void {
  let y = CONTENT_TOP;
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(12);
  pdf.setTextColor(...BRAND);
  pdf.text("Assumptions and notes", MARGIN, y);
  y += 9;
  const write = (text: string, style: "normal" | "italic", indent: number, bullet: boolean) => {
    pdf.setFont("helvetica", style);
    pdf.setFontSize(10);
    pdf.setTextColor(...(style === "italic" ? MUTED : INK));
    const wrapped = pdf.splitTextToSize(text, contentWidth - indent) as string[];
    if (y + wrapped.length * 5 > contentBottom) {
      pdf.addPage();
      y = CONTENT_TOP;
    }
    if (bullet) pdf.text("-", MARGIN, y);
    pdf.text(wrapped, MARGIN + indent, y);
    y += wrapped.length * 5 + 2;
  };
  for (const line of lines) write(line, "normal", 5, true);
  y += 4;
  write(
    brand
      ? `These notes were added by ${brand.name}, who prepared this report. They are not checked by NoorFinance.`
      : "These notes were added by the person who prepared this report. They are not checked by NoorFinance.",
    "italic",
    0,
    false,
  );
}

/** Build the report PDF document. Call .save() on the result, or use downloadReport. */
export async function buildReport(data: ReportData): Promise<jsPDF> {
  const [{ jsPDF: JsPDF }, { autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
  const pdf = new JsPDF({ unit: "mm", format: "a4" });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const contentWidth = pageWidth - MARGIN * 2;
  const contentBottom = pageHeight - FOOTER_H;
  const generatedAt = data.generatedAt ?? new Date();
  const tableMargin = { top: CONTENT_TOP, bottom: FOOTER_H + 2, left: MARGIN, right: MARGIN };

  let y = CONTENT_TOP;

  const ensureSpace = (needed: number) => {
    if (y + needed > contentBottom) {
      pdf.addPage();
      y = CONTENT_TOP;
    }
  };

  const sectionHeading = (text: string) => {
    // Keep a heading together with at least a couple of rows.
    ensureSpace(24);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(12);
    pdf.setTextColor(...BRAND);
    pdf.text(text, MARGIN, y);
    y += 3;
  };

  // BR-1: optional cover page. Without `cover` nothing here runs and the PDF is exactly as before.
  if (data.cover) {
    drawCover(pdf, data, contentWidth, contentBottom, generatedAt);
    pdf.addPage();
    y = CONTENT_TOP;
  }

  // Title block (first page only).
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(16);
  pdf.setTextColor(...BRAND);
  const titleLines = pdf.splitTextToSize(data.title, contentWidth) as string[];
  pdf.text(titleLines, MARGIN, y + 2);
  y += 2 + titleLines.length * 7;
  if (data.subtitle) {
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(10);
    pdf.setTextColor(...MUTED);
    const subLines = pdf.splitTextToSize(data.subtitle, contentWidth) as string[];
    pdf.text(subLines, MARGIN, y);
    y += subLines.length * 5;
  }
  // CLIENTS-1: "Prepared for {client}" under the title when there is no cover. Without `preparedFor` nothing here runs.
  if (data.preparedFor && !data.cover) {
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(10);
    pdf.setTextColor(...INK);
    const forLines = pdf.splitTextToSize(`Prepared for ${data.preparedFor}`, contentWidth) as string[];
    pdf.text(forLines, MARGIN, y);
    y += forLines.length * 5;
  }
  y += 4;

  const keyValueTable = (heading: string, fields: ReportField[]) => {
    if (!fields.length) return;
    sectionHeading(heading);
    autoTable(pdf, {
      startY: y,
      margin: tableMargin,
      theme: "grid",
      showHead: "never",
      rowPageBreak: "avoid",
      body: fields.map((field) => [field.label, formatField(field)]),
      // Fixed widths + top alignment: a long label wraps inside its own column
      // while the value stays right-aligned on the row's first line.
      styles: { font: "helvetica", fontSize: 9, textColor: INK, lineColor: RULE, lineWidth: 0.2, cellPadding: 2, valign: "top", overflow: "linebreak" },
      columnStyles: {
        0: { fontStyle: "bold", cellWidth: contentWidth * 0.62 },
        1: { halign: "right", cellWidth: contentWidth * 0.38 },
      },
      alternateRowStyles: { fillColor: STRIPE },
    });
    y = lastTableY(pdf, y) + 8;
  };

  keyValueTable("Inputs", data.inputs);
  keyValueTable("Key results", data.results);

  if (data.audit?.id) {
    const qrSize = 30;
    sectionHeading("Audit record");
    y += 3;
    ensureSpace(qrSize + 4);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(10);
    pdf.setTextColor(...INK);
    pdf.text(`Audit ID: ${data.audit.id}`, MARGIN, y + 2);
    const qr = data.audit.qrDataUrl === undefined ? await makeQrDataUrl(data.audit.id) : data.audit.qrDataUrl;
    if (qr) {
      try {
        pdf.addImage(qr, "PNG", MARGIN, y + 5, qrSize, qrSize);
        pdf.setFontSize(9);
        pdf.setTextColor(...MUTED);
        pdf.text("Scan to verify the audit record.", MARGIN + qrSize + 4, y + 5 + qrSize / 2);
        y += 5 + qrSize + 8;
      } catch {
        pdf.text("QR code unavailable; use the audit ID above to verify.", MARGIN, y + 8);
        y += 16;
      }
    } else {
      pdf.setFontSize(9);
      pdf.setTextColor(...MUTED);
      pdf.text("QR code unavailable; use the audit ID above to verify.", MARGIN, y + 8);
      y += 16;
    }
  }

  // Phase 145C: the charts, each after its table (none when data.charts is absent).
  const allTables = [...(data.tables ?? []), ...(data.pdfOnlyTables ?? [])];
  const charts = data.charts ?? [];
  const chartNote = (note: string | undefined) => {
    if (!note) return;
    pdf.setFont("helvetica", "italic");
    pdf.setFontSize(8);
    pdf.setTextColor(...MUTED);
    const lines = pdf.splitTextToSize(note, contentWidth) as string[];
    pdf.text(lines, MARGIN, y + 2);
    y += 1 + lines.length * 3.6;
  };
  const drawChart = (chart: ReportChart) => {
    const rowCount = chart.kind === "bar" ? chart.bars.length : 0;
    const height = chart.kind === "line" ? CHART_LINE_H + 6 + 5 * Math.ceil(chart.series.length / 3) : rowCount * CHART_BAR_ROW_H + 4;
    ensureSpace(14 + height);
    sectionHeading(chart.title);
    y += 2;
    chartNote(chart.note);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(8);
    if (chart.kind === "line") {
      const values = chart.series.flatMap((series) => series.values).filter(Number.isFinite);
      const max = Math.max(0, ...values);
      const left = MARGIN + 22;
      const width = contentWidth - 22;
      const top = y + 3;
      const bottom = top + CHART_LINE_H - 8;
      const points = Math.max(0, ...chart.series.map((series) => series.values.length));
      pdf.setDrawColor(...RULE);
      pdf.setLineWidth(0.2);
      pdf.line(left, top, left + width, top);
      pdf.line(left, (top + bottom) / 2, left + width, (top + bottom) / 2);
      pdf.setDrawColor(...MUTED);
      pdf.line(left, bottom, left + width, bottom);
      pdf.setTextColor(...MUTED);
      pdf.text(formatValue(max, "money"), left - 2, top + 1, { align: "right" });
      pdf.text(formatValue(0, "money"), left - 2, bottom + 1, { align: "right" });
      pdf.text(chart.startLabel, left, bottom + 4.5);
      pdf.text(chart.endLabel, left + width, bottom + 4.5, { align: "right" });
      if (max > 0 && points > 0) {
        const x = (index: number) => (points > 1 ? left + (index / (points - 1)) * width : left + width / 2);
        const yAt = (value: number) => bottom - (Math.min(max, Math.max(0, Number.isFinite(value) ? value : 0)) / max) * (bottom - top);
        chart.series.forEach((series, seriesIndex) => {
          pdf.setDrawColor(...CHART_COLORS[seriesIndex % CHART_COLORS.length]);
          pdf.setLineWidth(0.6);
          if (series.dashed) pdf.setLineDashPattern([1.6, 1.2], 0);
          if (series.values.length === 1) pdf.line(x(0) - 1.5, yAt(series.values[0]), x(0) + 1.5, yAt(series.values[0]));
          for (let index = 1; index < series.values.length; index += 1) {
            pdf.line(x(index - 1), yAt(series.values[index - 1]), x(index), yAt(series.values[index]));
          }
          if (series.dashed) pdf.setLineDashPattern([], 0);
        });
      }
      // Legend, three to a line.
      let legendY = bottom + 9;
      chart.series.forEach((series, seriesIndex) => {
        const column = seriesIndex % 3;
        if (seriesIndex > 0 && column === 0) legendY += 5;
        const legendX = MARGIN + column * (contentWidth / 3);
        pdf.setFillColor(...CHART_COLORS[seriesIndex % CHART_COLORS.length]);
        pdf.rect(legendX, legendY - 2.4, 3, 3, "F");
        pdf.setTextColor(...INK);
        pdf.text(`${series.label}${series.dashed ? " (dashed)" : ""}`, legendX + 4.5, legendY);
      });
      y = legendY + 8;
      return;
    }
    const max = Math.max(0, ...chart.bars.map((bar) => bar.value).filter(Number.isFinite));
    const labelWidth = 52;
    const valueWidth = 32;
    const track = contentWidth - labelWidth - valueWidth;
    chart.bars.forEach((bar, index) => {
      const rowY = y + 2 + index * CHART_BAR_ROW_H;
      const share = max > 0 && Number.isFinite(bar.value) ? Math.min(1, Math.max(0, bar.value / max)) : 0;
      pdf.setFont("helvetica", bar.highlight ? "bold" : "normal");
      pdf.setTextColor(...INK);
      pdf.text(bar.label, MARGIN, rowY + 3.6);
      pdf.setFillColor(...STRIPE);
      pdf.rect(MARGIN + labelWidth, rowY, track, 5, "F");
      pdf.setFillColor(...CHART_COLORS[index % CHART_COLORS.length]);
      if (share > 0) pdf.rect(MARGIN + labelWidth, rowY, track * share, 5, "F");
      pdf.text(formatValue(bar.value, "money"), MARGIN + contentWidth, rowY + 3.6, { align: "right" });
    });
    pdf.setFont("helvetica", "normal");
    y += 2 + chart.bars.length * CHART_BAR_ROW_H + 6;
  };
  const drawChartsAfter = (index: number) => {
    for (const chart of charts) {
      const at = chart.afterTable !== undefined && chart.afterTable < allTables.length ? chart.afterTable : allTables.length - 1;
      if (at === index) drawChart(chart);
    }
  };
  if (charts.length && !allTables.length) drawChartsAfter(-1);
  let tableIndex = -1;

  for (const table of [...(data.tables ?? []), ...(data.pdfOnlyTables ?? [])]) {
    tableIndex += 1;
    if (charts.length && tableIndex > 0) drawChartsAfter(tableIndex - 1);
    if (table.minRowsOnPage && table.rows.length) {
      pdf.setFont("helvetica", "italic");
      pdf.setFontSize(8);
      const noteH = table.note
        ? 1 + (pdf.splitTextToSize(table.note, contentWidth) as string[]).length * 3.6
        : 0;
      const keepRows = Math.min(table.minRowsOnPage, table.rows.length);
      // Heading + note + header row + the rows that must share the page.
      ensureSpace(3 + noteH + TABLE_ROW_H * (1 + keepRows));
    }
    sectionHeading(table.title);
    if (table.note) {
      pdf.setFont("helvetica", "italic");
      pdf.setFontSize(8);
      pdf.setTextColor(...MUTED);
      const noteLines = pdf.splitTextToSize(table.note, contentWidth) as string[];
      pdf.text(noteLines, MARGIN, y + 2);
      y += 1 + noteLines.length * 3.6;
    }
    if (!table.rows.length) {
      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(9);
      pdf.setTextColor(...MUTED);
      pdf.text("No schedule rows.", MARGIN, y + 4);
      y += 12;
      continue;
    }
    const columnStyles: Record<number, { halign: "left" | "right" }> = {};
    table.columns.forEach((column, index) => {
      columnStyles[index] = { halign: column.format && column.format !== "text" && column.format !== "date" ? "right" : "left" };
    });
    autoTable(pdf, {
      startY: y,
      margin: tableMargin,
      theme: "striped",
      showHead: "everyPage",
      rowPageBreak: "avoid",
      head: [table.columns.map((column) => column.label)],
      body: table.rows.map((row) =>
        table.columns.map((column) => formatValue(row[column.key], column.format, column.decimals)),
      ),
      styles: { font: "helvetica", fontSize: 8, textColor: INK, lineColor: RULE, lineWidth: 0.1, cellPadding: 1.6 },
      headStyles: { fillColor: BRAND, textColor: [255, 255, 255], fontStyle: "bold" },
      alternateRowStyles: { fillColor: STRIPE },
      columnStyles,
    });
    y = lastTableY(pdf, y) + 8;
  }
  if (charts.length && allTables.length) drawChartsAfter(allTables.length - 1);

  // BR-1: optional assumptions page at the end. Without `assumptions` nothing here runs.
  if (data.assumptions && data.assumptions.length) {
    pdf.addPage();
    drawAssumptions(pdf, data.assumptions, data.brand, contentWidth, contentBottom);
  }

  // Header and footer on every page, now that the page count is known.
  const disclaimer = data.disclaimer ?? DEFAULT_DISCLAIMER;
  const pageCount = pdf.getNumberOfPages();
  const stamp = `Generated ${dateTimeFormatter.format(generatedAt)}`;
  for (let page = 1; page <= pageCount; page += 1) {
    pdf.setPage(page);

    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(13);
    pdf.setTextColor(...BRAND);
    pdf.text("NoorFinance", MARGIN, 11);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(8.5);
    pdf.setTextColor(...MUTED);
    pdf.text(stamp, pageWidth - MARGIN, 11, { align: "right" });
    pdf.setDrawColor(...BRAND);
    pdf.setLineWidth(0.5);
    pdf.line(MARGIN, HEADER_H - 4, pageWidth - MARGIN, HEADER_H - 4);
    // BR-1: "Prepared by" in the header. Without `brand` nothing here runs.
    if (data.brand) drawBrandHeader(pdf, data.brand, pageWidth, stamp);

    const footerTop = pageHeight - FOOTER_H + 4;
    pdf.setDrawColor(...RULE);
    pdf.setLineWidth(0.2);
    pdf.line(MARGIN, footerTop, pageWidth - MARGIN, footerTop);
    const pageLabel = `Page ${page} of ${pageCount}`;
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(8);
    const labelWidth = pdf.getTextWidth(pageLabel) + 6;
    pdf.setFont("helvetica", "italic");
    pdf.setFontSize(7);
    pdf.setTextColor(...MUTED);
    const disclaimerLines = pdf.splitTextToSize(disclaimer, contentWidth - labelWidth) as string[];
    pdf.text(disclaimerLines, MARGIN, footerTop + 4.5);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(8);
    pdf.text(pageLabel, pageWidth - MARGIN, footerTop + 4.5, { align: "right" });
  }

  return pdf;
}

function slug(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

/** Build the report and trigger a browser download. Counts as busy for the idle sign-out. */
export function downloadReport(data: ReportData): Promise<void> {
  return trackBusy(saveReport(data));
}

async function saveReport(data: ReportData): Promise<void> {
  const pdf = await buildReport(reportForDownload(data));
  const name = data.fileName ?? `noorfinance-${slug(data.title) || "report"}`;
  pdf.save(name.endsWith(".pdf") ? name : `${name}.pdf`);
}
