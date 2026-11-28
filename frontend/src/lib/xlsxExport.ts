import type { Borders, Cell, Fill, Workbook, Worksheet } from "exceljs";
import { csvFileName } from "./csvExport";
import { trackBusy } from "./idle";
import {
  DEFAULT_DISCLAIMER,
  formatValue,
  toDate,
  toFiniteNumber,
  type ReportColumn,
  type ReportData,
  type ReportField,
  type ReportFormat,
} from "./pdfReport";

/**
 * Formatted Excel (.xlsx) export built from the same ReportData as the PDF and CSV.
 *
 * ExcelJS is loaded with a dynamic import() only when an export runs, so it
 * never lands in the main bundle.
 *
 * Values are stored at full precision as real numbers (percent as value/100),
 * with number formats that use the PDF's decimals, so each cell displays what
 * the PDF shows. Dates are real Excel dates on the same local calendar day as
 * the PDF. Text is always written as a plain string, never as a formula.
 */

type ExcelJSModule = typeof import("exceljs");

// Site palette (site.css --site-green and the PDF colours).
const GREEN = "FF1A3D2E";
const WHITE = "FFFFFFFF";
const MUTED = "FF646B65";
const RULE = "FFDCE3DD";
const STRIPE = "FFF5F7F4";
const SUBHEAD = "FFE6ECE7";

const MIN_WIDTH = 10;
const MAX_WIDTH = 50;
const PADDING = 2;
/** "yyyy-mm-dd hh:mm" is 16 characters; 18 leaves room so it never shows ####. */
const DATETIME_WIDTH = 18;
const SUMMARY = "Summary";

const solid = (argb: string): Fill => ({ type: "pattern", pattern: "solid", fgColor: { argb } });
const thin = { style: "thin" as const, color: { argb: RULE } };
const BORDER: Partial<Borders> = { top: thin, left: thin, bottom: thin, right: thin };

async function loadExcelJS(): Promise<ExcelJSModule> {
  const mod = (await import("exceljs")) as ExcelJSModule & { default?: ExcelJSModule };
  return mod.default ?? mod;
}

/** Local calendar parts as a UTC Date, because ExcelJS converts Dates to serials in UTC. */
function excelDate(d: Date, withTime = false): Date {
  return new Date(
    Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), withTime ? d.getHours() : 0, withTime ? d.getMinutes() : 0),
  );
}

function decimalsPart(decimals: number): string {
  return decimals > 0 ? `.${"0".repeat(decimals)}` : "";
}

function numFmtFor(format: ReportFormat | undefined, decimals: number | undefined): string | undefined {
  const d = decimals ?? 2;
  switch (format) {
    case "money":
    case "number":
      return `#,##0${decimalsPart(d)}`;
    case "percent":
      // Grouped like the PDF, so e.g. 1,250.00% displays identically.
      return `#,##0${decimalsPart(d)}%`;
    case "date":
      return "yyyy-mm-dd";
    default:
      return undefined;
  }
}

type XlsxValue = number | string | Date | null;

/** The stored cell value. Missing, NaN, Infinity and objects become null (empty). */
function cellValue(value: unknown, format: ReportFormat = "text"): XlsxValue {
  if (value === null || value === undefined) return null;
  switch (format) {
    case "money":
    case "number":
    case "percent": {
      const n = toFiniteNumber(value);
      if (n === null) return null;
      // Full precision; the number format rounds the display to the PDF's decimals.
      return format === "percent" ? n / 100 : n;
    }
    case "date": {
      const d = toDate(value);
      return d === null ? null : excelDate(d);
    }
    case "text":
    default: {
      if (typeof value === "number") return Number.isFinite(value) ? value : null;
      if (typeof value === "string") return value.trim() === "" ? null : value;
      if (typeof value === "boolean") return value ? "Yes" : "No";
      if (value instanceof Date) return cellValue(value, "date");
      return null;
    }
  }
}

/** Length of the text Excel displays for a value (numbers display exactly as the PDF text). */
function displayLength(value: unknown, format?: ReportFormat, decimals?: number): number {
  if (format === "date") return toDate(value) === null ? 0 : "yyyy-mm-dd".length;
  const text = formatValue(value, format, decimals);
  return text === "-" ? 0 : text.length;
}

/** Column width: longest displayed text plus padding, within [min, max]. */
const clampWidth = (chars: number, min = MIN_WIDTH, max = MAX_WIDTH) =>
  Math.min(max, Math.max(min, Math.ceil(chars) + PADDING));

function setValue(cell: Cell, value: XlsxValue, numFmt?: string) {
  // Plain assignment only: a string is always stored as text, never parsed as a formula.
  cell.value = value;
  if (numFmt && value !== null && typeof value !== "string") cell.numFmt = numFmt;
}

const SHEET_MAX = 31;

/** Shorten to at most `max` characters on a word boundary; null when the first word alone is too long. */
function wordCut(text: string, max: number): string | null {
  if (text.length <= max) return text;
  let out = "";
  for (const word of text.split(" ")) {
    const next = out ? `${out} ${word}` : word;
    if (next.length > max) break;
    out = next;
  }
  return out.replace(/[\s(,;-]+$/, "") || null;
}

/** Short, clear sheet name for a schedule title. */
function shortSheetTitle(title: string): string {
  if (/sensitivity/i.test(title)) return "Sensitivity";
  if (/ownership/i.test(title)) return "Ownership";
  if (/cash[- ]?flow/i.test(title) && /schedule/i.test(title)) return "Cash flows";
  if (/schedule/i.test(title)) return "Schedule";
  return title;
}

/**
 * Valid, unique sheet name: no : \ / ? * [ ], no leading/trailing apostrophe,
 * at most 31 characters, never cut in the middle of a word.
 */
export function sheetName(title: string, used: Set<string>): string {
  const cleaned = shortSheetTitle(title)
    .replace(/[:\\/?*[\]]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^'+|'+$/g, "")
    .trim();
  const base = (cleaned && wordCut(cleaned, SHEET_MAX)) || "Schedule";
  let name = base;
  for (let n = 2; used.has(name.toLowerCase()); n += 1) {
    const suffix = ` (${n})`;
    name = `${wordCut(base, SHEET_MAX - suffix.length) ?? "Sheet"}${suffix}`;
  }
  used.add(name.toLowerCase());
  return name;
}

/** Escape "&" so the header/footer engine does not read it as a code. */
const footerText = (text: string) => text.replace(/&/g, "&&");

function printSetup(sheet: Worksheet, title: string, headerRow?: number) {
  sheet.pageSetup = {
    ...sheet.pageSetup,
    orientation: "landscape",
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    paperSize: 9, // A4
    ...(headerRow ? { printTitlesRow: `${headerRow}:${headerRow}` } : {}),
  };
  sheet.headerFooter = { oddFooter: `&L${footerText(title)}&RPage &P of &N` };
}

const isCentred = (column: ReportColumn) => /^(period|month|year)$/i.test(column.key);

function fieldUnit(field: ReportField): string | null {
  if (field.format === "percent") return "%";
  return field.suffix?.trim() || null;
}

function buildSummary(workbook: Workbook, data: ReportData, generatedAt: Date) {
  const sheet = workbook.addWorksheet(SUMMARY);
  const fields = [...data.inputs, ...data.results];
  // A: labels (wrap when longer than 50), B: values incl. the Generated date-time and
  // Audit ID (the Subtitle wraps, so it does not size the column), C: units.
  const labelChars = Math.max("Generated".length, ...fields.map((f) => f.label.length));
  const valueChars = Math.max(
    DATETIME_WIDTH - PADDING,
    data.audit?.id ? data.audit.id.length : 0,
    "Value".length,
    ...fields.map((f) => displayLength(f.value, f.format, f.decimals)),
  );
  const unitChars = Math.max("Unit".length, ...fields.map((f) => fieldUnit(f)?.length ?? 0));
  sheet.columns = [
    { width: clampWidth(labelChars, 28, 50) },
    { width: clampWidth(valueChars, 20) },
    { width: clampWidth(unitChars, 10) },
  ];

  // Title banner.
  sheet.mergeCells("A1:C1");
  const title = sheet.getCell("A1");
  title.value = data.title;
  title.font = { bold: true, size: 14, color: { argb: WHITE } };
  title.fill = solid(GREEN);
  title.alignment = { vertical: "middle", horizontal: "left", indent: 1, wrapText: true };
  sheet.getRow(1).height = 28;

  let r = 2;
  const meta = (label: string, value: XlsxValue, numFmt?: string) => {
    const row = sheet.getRow(r++);
    row.getCell(1).value = label;
    row.getCell(1).font = { bold: true };
    setValue(row.getCell(2), value, numFmt);
    // Left-aligned; only text wraps (a wrapped date could show ####).
    row.getCell(2).alignment = { horizontal: "left", vertical: "top", wrapText: typeof value === "string" };
  };
  meta("Generated", excelDate(generatedAt, true), "yyyy-mm-dd hh:mm");
  if (data.subtitle) meta("Subtitle", data.subtitle);
  if (data.audit?.id) meta("Audit ID", data.audit.id);

  sheet.mergeCells(r, 1, r, 3);
  const disclaimer = sheet.getCell(r, 1);
  disclaimer.value = data.disclaimer ?? DEFAULT_DISCLAIMER;
  disclaimer.font = { italic: true, size: 9, color: { argb: MUTED } };
  disclaimer.alignment = { wrapText: true, vertical: "top" };
  sheet.getRow(r).height = 42;
  r += 1;

  const section = (heading: string, items: ReportField[]) => {
    if (!items.length) return;
    r += 1;
    const head = sheet.getCell(r++, 1);
    head.value = heading;
    head.font = { bold: true, size: 12, color: { argb: GREEN } };
    const header = sheet.getRow(r++);
    ["Field", "Value", "Unit"].forEach((label, i) => {
      const cell = header.getCell(i + 1);
      cell.value = label;
      cell.font = { bold: true };
      cell.fill = solid(SUBHEAD);
      cell.border = BORDER;
      cell.alignment = { horizontal: i === 1 ? "right" : "left" };
    });
    for (const field of items) {
      const row = sheet.getRow(r++);
      const label = row.getCell(1);
      label.value = field.label;
      label.alignment = { wrapText: true, vertical: "top" };
      const value = row.getCell(2);
      setValue(value, cellValue(field.value, field.format), numFmtFor(field.format, field.decimals));
      value.alignment = { horizontal: "right", vertical: "top" };
      row.getCell(3).value = fieldUnit(field);
      for (let c = 1; c <= 3; c += 1) row.getCell(c).border = BORDER;
    }
  };
  section("Inputs", data.inputs);
  section("Key results", data.results);

  printSetup(sheet, data.title);
}

function buildScheduleSheet(workbook: Workbook, data: ReportData, table: NonNullable<ReportData["tables"]>[number], name: string) {
  const sheet = workbook.addWorksheet(name);
  const { columns, rows } = table;

  // Widths from the header label and the widest displayed value (scans every row once).
  const widths = columns.map((c) => c.label.length);
  for (const source of rows) {
    columns.forEach((c, i) => {
      const len = displayLength(source[c.key], c.format, c.decimals);
      if (len > widths[i]) widths[i] = len;
    });
  }
  sheet.columns = widths.map((w) => ({ width: clampWidth(w) }));

  const title = sheet.getCell(1, 1);
  title.value = table.title;
  title.font = { bold: true, size: 13, color: { argb: GREEN } };
  let r = 2;
  if (table.note) {
    const note = sheet.getCell(r++, 1);
    note.value = table.note;
    note.font = { italic: true, size: 9, color: { argb: MUTED } };
  }

  const headerRow = r++;
  const header = sheet.getRow(headerRow);
  columns.forEach((c, i) => {
    const cell = header.getCell(i + 1);
    cell.value = c.label;
    cell.font = { bold: true, color: { argb: WHITE } };
    cell.fill = solid(GREEN);
    cell.border = BORDER;
    const numeric = c.format && c.format !== "text" && c.format !== "date";
    cell.alignment = { wrapText: true, vertical: "middle", horizontal: isCentred(c) ? "center" : numeric ? "right" : "left" };
  });

  const formats = columns.map((c) => numFmtFor(c.format, c.decimals));
  const aligns = columns.map((c) =>
    isCentred(c) ? "center" : c.format && c.format !== "text" && c.format !== "date" ? "right" : "left",
  ) as ("center" | "right" | "left")[];
  rows.forEach((source, k) => {
    const row = sheet.getRow(r++);
    columns.forEach((c, i) => {
      const cell = row.getCell(i + 1);
      setValue(cell, cellValue(source[c.key], c.format), formats[i]);
      cell.alignment = { horizontal: aligns[i] };
      cell.border = BORDER;
      if (k % 2 === 1) cell.fill = solid(STRIPE);
    });
  });

  sheet.views = [{ state: "frozen", xSplit: 0, ySplit: headerRow, topLeftCell: `A${headerRow + 1}`, activeCell: `A${headerRow + 1}` }];
  sheet.autoFilter = { from: { row: headerRow, column: 1 }, to: { row: headerRow, column: Math.max(1, columns.length) } };
  printSetup(sheet, data.title, headerRow);
}

/** Build the workbook (loads ExcelJS on first use). */
export async function buildWorkbook(data: ReportData): Promise<Workbook> {
  const ExcelJS = await loadExcelJS();
  const workbook = new ExcelJS.Workbook();
  const generatedAt = data.generatedAt ?? new Date();
  workbook.title = data.title;
  workbook.creator = "NoorFinance";
  workbook.lastModifiedBy = "NoorFinance";
  workbook.created = generatedAt;
  workbook.modified = generatedAt;

  buildSummary(workbook, data, generatedAt);
  const used = new Set<string>([SUMMARY.toLowerCase()]);
  for (const table of data.tables ?? []) {
    buildScheduleSheet(workbook, data, table, sheetName(table.title, used));
  }
  return workbook;
}

/** "<calculator-slug>-<YYYY-MM-DD>.xlsx", same naming as the CSV. */
export function xlsxFileName(calculator: string, date: Date = new Date()): string {
  return csvFileName(calculator, date).replace(/\.csv$/, ".xlsx");
}

/** Build the workbook and trigger a browser download. Counts as busy for the idle sign-out. */
export function downloadXlsx(data: ReportData, filename: string): Promise<void> {
  return trackBusy(saveXlsx(data, filename));
}

async function saveXlsx(data: ReportData, filename: string): Promise<void> {
  const workbook = await buildWorkbook(data);
  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename.endsWith(".xlsx") ? filename : `${filename}.xlsx`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
