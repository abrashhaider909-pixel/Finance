import { DEFAULT_DISCLAIMER, toDate, toFiniteNumber, type ReportData, type ReportField, type ReportFormat } from "./pdfReport";

/**
 * CSV export built from the same ReportData as the PDF, so the two never disagree.
 *
 * Layout: title / Generated / Subtitle / Audit ID / Disclaimer, blank row,
 * "Inputs" and "Key results" sections (Field, Value, Unit), then one section per
 * schedule table (title row, optional note row, header row, data rows).
 *
 * Values: money / percent / number are plain numbers (no grouping, no currency)
 * rounded to the same decimals the PDF shows; percent is in percentage points.
 * Dates are YYYY-MM-DD on the local calendar day (as the PDF). Missing, NaN and
 * Infinity values become empty cells.
 */

const CRLF = "\r\n";
const BOM = "﻿";

/** A cell is either text (formula-guarded, quoted if needed) or an already-formatted number. */
type Cell = { text: string } | { num: string } | null;

const numberFormatters = new Map<number, Intl.NumberFormat>();
export function plainNumber(n: number, decimals: number): string {
  let formatter = numberFormatters.get(decimals);
  if (!formatter) {
    // Same rounding as the PDF formatter (Intl, en-US), but without thousands separators.
    formatter = new Intl.NumberFormat("en-US", {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
      useGrouping: false,
    });
    numberFormatters.set(decimals, formatter);
  }
  return formatter.format(n);
}

function pad(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function isoDay(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function isoDateTime(d: Date): string {
  return `${isoDay(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function valueCell(value: unknown, format: ReportFormat = "text", decimals?: number): Cell {
  if (value === null || value === undefined) return null;
  switch (format) {
    case "money":
    case "percent":
    case "number": {
      const n = toFiniteNumber(value);
      return n === null ? null : { num: plainNumber(n, decimals ?? 2) };
    }
    case "date": {
      const d = toDate(value);
      return d === null ? null : { text: isoDay(d) };
    }
    case "text":
    default: {
      if (typeof value === "number") return Number.isFinite(value) ? { num: String(value) } : null;
      if (typeof value === "string") return value.trim() === "" ? null : { text: value };
      if (typeof value === "boolean") return { text: value ? "Yes" : "No" };
      if (value instanceof Date) return valueCell(value, "date");
      // Objects / arrays never become JSON text in the CSV.
      return null;
    }
  }
}

function text(value: string | undefined | null): Cell {
  return value === undefined || value === null || value === "" ? null : { text: value };
}

const FORMULA_START = /^[=+\-@\t\r]/;
const NEEDS_QUOTES = /[",\r\n]/;

function encodeCell(cell: Cell): string {
  if (cell === null) return "";
  if ("num" in cell) return cell.num;
  const guarded = FORMULA_START.test(cell.text) ? `'${cell.text}` : cell.text;
  return NEEDS_QUOTES.test(guarded) ? `"${guarded.replace(/"/g, '""')}"` : guarded;
}

function fieldUnit(field: ReportField): string | undefined {
  if (field.format === "percent") return "%";
  return field.suffix?.trim() || undefined;
}

/** Build the CSV text (no BOM) for a report. Synchronous, one pass. */
export function buildCsv(data: ReportData): string {
  const lines: string[] = [];
  const row = (...cells: Cell[]) => {
    lines.push(cells.map(encodeCell).join(","));
  };

  row(text(data.title));
  row(text("Generated"), text(isoDateTime(data.generatedAt ?? new Date())));
  if (data.subtitle) row(text("Subtitle"), text(data.subtitle));
  if (data.audit?.id) row(text("Audit ID"), text(data.audit.id));
  row(text("Disclaimer"), text(data.disclaimer ?? DEFAULT_DISCLAIMER));

  const fieldSection = (title: string, fields: ReportField[]) => {
    if (!fields.length) return;
    lines.push("");
    row(text(title));
    row(text("Field"), text("Value"), text("Unit"));
    for (const field of fields) {
      row(text(field.label), valueCell(field.value, field.format, field.decimals), text(fieldUnit(field)));
    }
  };
  fieldSection("Inputs", data.inputs);
  fieldSection("Key results", data.results);

  for (const table of data.tables ?? []) {
    lines.push("");
    row(text(table.title));
    if (table.note) row(text(table.note));
    row(...table.columns.map((column) => text(column.format === "percent" && !column.label.includes("%") ? `${column.label} (%)` : column.label)));
    for (const source of table.rows) {
      row(...table.columns.map((column) => valueCell(source[column.key], column.format, column.decimals)));
    }
  }

  return lines.join(CRLF) + CRLF;
}

/** "<calculator-slug>-<YYYY-MM-DD>.csv", lowercase, no spaces. */
export function csvFileName(calculator: string, date: Date = new Date()): string {
  const slug = calculator.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "report";
  return `${slug}-${isoDay(date)}.csv`;
}

/** Build the CSV (with UTF-8 BOM) and trigger a browser download. */
export function downloadCsv(data: ReportData, filename: string): void {
  const blob = new Blob([BOM + buildCsv(data)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename.endsWith(".csv") ? filename : `${filename}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
