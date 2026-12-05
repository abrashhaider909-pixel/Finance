import type { jsPDF } from "jspdf";
import { trackBusy } from "./idle";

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

export type ReportAudit = {
  id: string;
  /** PNG data URL. When omitted, buildReport generates one locally for the ID; null means no QR. */
  qrDataUrl?: string | null;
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
  audit?: ReportAudit | null;
  disclaimer?: string;
  fileName?: string;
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

  for (const table of [...(data.tables ?? []), ...(data.pdfOnlyTables ?? [])]) {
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
  const pdf = await buildReport(data);
  const name = data.fileName ?? `noorfinance-${slug(data.title) || "report"}`;
  pdf.save(name.endsWith(".pdf") ? name : `${name}.pdf`);
}
