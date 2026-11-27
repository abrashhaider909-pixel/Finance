import { toDate, toFiniteNumber, type ReportData, type ReportField, type ReportFormat, type ReportTable } from "./pdfReport";

/**
 * CSV export built from the same ReportData as the PDF, so the two never disagree.
 *
 * One export = one ZIP (stored, no compression) holding flat, machine-friendly CSV files:
 * - DATA file(s): header on row 1, then data rows only (no title, notes or blank rows).
 *   One schedule table  -> "<calc>-<YYYY-MM-DD>.csv"
 *   Several tables      -> "<calc>-<table>-<YYYY-MM-DD>.csv" (one per table)
 *   No table            -> "<calc>-<YYYY-MM-DD>-data.csv" with Field,Value,Unit
 * - SUMMARY file: "<calc>-<YYYY-MM-DD>-summary.csv" with Section,Field,Value,Unit
 *   (Report: Title, Generated, Audit ID; then Inputs; then Key results).
 *   Generated is "YYYY-MM-DD HH:mm UTC±hh:mm" (local time + offset) so it stays text.
 *
 * Values: money / percent / number are plain numbers (no grouping, no currency)
 * rounded to the same decimals the PDF shows; percent is in percentage points.
 * Dates are YYYY-MM-DD on the local calendar day (as the PDF). Missing, NaN and
 * Infinity values become empty cells. Text starting with = + - @ (or tab / CR) gets
 * a leading apostrophe; real numbers never do. Every file: UTF-8 BOM, CRLF.
 */

const CRLF = "\r\n";
const BOM = "﻿";

/** A cell is either text (formula-guarded, quoted if needed) or an already-formatted number. */
type Cell = { text: string } | { num: string } | null;

export type CsvFile = { name: string; text: string };

const numberFormatters = new Map<number, Intl.NumberFormat>();
function plainNumber(n: number, decimals: number): string {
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

/**
 * Local date-time with its UTC offset, e.g. "2026-11-27 10:00 UTC+05:00". The " UTC±hh:mm"
 * suffix keeps spreadsheet programs from turning the cell into a date (no apostrophe needed).
 */
function localDateTimeWithOffset(d: Date): string {
  const offset = -d.getTimezoneOffset();
  const sign = offset < 0 ? "-" : "+";
  const abs = Math.abs(offset);
  return `${isoDay(d)} ${pad(d.getHours())}:${pad(d.getMinutes())} UTC${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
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

function toCsv(rows: Cell[][]): string {
  return rows.map((cells) => cells.map(encodeCell).join(",")).join(CRLF) + CRLF;
}

function fieldRow(field: ReportField): Cell[] {
  return [text(field.label), valueCell(field.value, field.format, field.decimals), text(fieldUnit(field))];
}

function tableHeader(table: ReportTable): Cell[] {
  return table.columns.map((column) =>
    text(column.format === "percent" && !column.label.includes("%") ? `${column.label} (%)` : column.label),
  );
}

function tableCsv(table: ReportTable): string {
  const rows: Cell[][] = [tableHeader(table)];
  for (const source of table.rows) {
    rows.push(table.columns.map((column) => valueCell(source[column.key], column.format, column.decimals)));
  }
  return toCsv(rows);
}

function slugify(value: string, fallback: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || fallback;
}

/**
 * Build every CSV file for a report (text without BOM). File names are lowercase,
 * no spaces, no folders. The date comes from data.generatedAt (or now).
 */
export function buildCsvFiles(data: ReportData, calculator: string): CsvFile[] {
  const generated = data.generatedAt ?? new Date();
  const calc = slugify(calculator, "report");
  const day = isoDay(generated);
  const files: CsvFile[] = [];
  const tables = data.tables ?? [];

  if (tables.length === 1) {
    files.push({ name: `${calc}-${day}.csv`, text: tableCsv(tables[0]) });
  } else if (tables.length > 1) {
    const used = new Set<string>();
    tables.forEach((table, index) => {
      let slug = slugify(table.title, `table-${index + 1}`);
      if (used.has(slug)) slug = `${slug}-${index + 1}`;
      used.add(slug);
      files.push({ name: `${calc}-${slug}-${day}.csv`, text: tableCsv(table) });
    });
  } else {
    const rows: Cell[][] = [[text("Field"), text("Value"), text("Unit")]];
    for (const field of [...data.inputs, ...data.results]) rows.push(fieldRow(field));
    files.push({ name: `${calc}-${day}-data.csv`, text: toCsv(rows) });
  }

  const summary: Cell[][] = [[text("Section"), text("Field"), text("Value"), text("Unit")]];
  summary.push([text("Report"), text("Title"), text(data.title), null]);
  summary.push([text("Report"), text("Generated"), text(localDateTimeWithOffset(generated)), null]);
  if (data.audit?.id) summary.push([text("Report"), text("Audit ID"), text(data.audit.id), null]);
  for (const field of data.inputs) summary.push([text("Inputs"), ...fieldRow(field)]);
  for (const field of data.results) summary.push([text("Key results"), ...fieldRow(field)]);
  files.push({ name: `${calc}-${day}-summary.csv`, text: toCsv(summary) });

  return files;
}

/** "<calculator-slug>-<YYYY-MM-DD>.csv", lowercase, no spaces. (Also used for the Excel file name.) */
export function csvFileName(calculator: string, date: Date = new Date()): string {
  return `${slugify(calculator, "report")}-${isoDay(date)}.csv`;
}

/** "<calculator-slug>-<YYYY-MM-DD>.zip" */
export function csvZipFileName(calculator: string, date: Date = new Date()): string {
  return csvFileName(calculator, date).replace(/\.csv$/, ".zip");
}

// ---------- Minimal ZIP writer (stored, no compression) ----------

let crcTable: Uint32Array | null = null;
function crc32(bytes: Uint8Array): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) crc = crcTable[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** Build a ZIP archive (stored entries, UTF-8 names flag set, local time stamps). */
export function buildZip(entries: { name: string; data: Uint8Array }[], date: Date = new Date()): Uint8Array {
  const encoder = new TextEncoder();
  const year = Math.min(2107, Math.max(1980, date.getFullYear()));
  const dosTime = (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2);
  const dosDate = ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  const UTF8_FLAG = 0x0800;

  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const name = encoder.encode(entry.name);
    const crc = crc32(entry.data);
    const size = entry.data.length;

    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true); // version needed
    lv.setUint16(6, UTF8_FLAG, true);
    lv.setUint16(8, 0, true); // method: stored
    lv.setUint16(10, dosTime, true);
    lv.setUint16(12, dosDate, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, name.length, true);
    lv.setUint16(28, 0, true);
    local.set(name, 30);
    locals.push(local, entry.data);

    const central = new Uint8Array(46 + name.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true); // version made by (MS-DOS, 2.0)
    cv.setUint16(6, 20, true);
    cv.setUint16(8, UTF8_FLAG, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, dosTime, true);
    cv.setUint16(14, dosDate, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, name.length, true);
    // extra len, comment len, disk no., internal attrs = 0
    cv.setUint32(38, 0x20, true); // external attrs: archive
    cv.setUint32(42, offset, true);
    central.set(name, 46);
    centrals.push(central);

    offset += local.length + size;
  }

  const centralSize = centrals.reduce((n, c) => n + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);

  const parts = [...locals, ...centrals, end];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

/** All CSV files (each with UTF-8 BOM) packed into one ZIP. */
export function buildCsvZip(data: ReportData, calculator: string): Uint8Array {
  const encoder = new TextEncoder();
  const generated = data.generatedAt ?? new Date();
  const files = buildCsvFiles({ ...data, generatedAt: generated }, calculator);
  return buildZip(files.map((file) => ({ name: file.name, data: encoder.encode(BOM + file.text) })), generated);
}

/** Build the CSV files, zip them and trigger one browser download: "<calc>-<YYYY-MM-DD>.zip". */
export function downloadCsv(data: ReportData, calculator: string): void {
  const generated = data.generatedAt ?? new Date();
  const zip = buildCsvZip({ ...data, generatedAt: generated }, calculator);
  // buildZip allocates a fresh, exact-size ArrayBuffer, so the whole buffer is the archive.
  const blob = new Blob([zip.buffer as ArrayBuffer], { type: "application/zip" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = csvZipFileName(calculator, generated);
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
