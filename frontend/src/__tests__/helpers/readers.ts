import type { Workbook, Cell } from "exceljs";
import { buildReport, type ReportData } from "../../lib/pdfReport";
import { buildCsvZip } from "../../lib/csvExport";
import { buildWorkbook } from "../../lib/xlsxExport";

/**
 * Independent readers for the three export formats. Nothing here reuses the
 * production writers' internals: the ZIP reader has its own CRC-32, the CSV
 * parser follows RFC 4180, and PDF text is read back out of the PDF bytes.
 */

// ---------------- ZIP ----------------

const CRC_TABLE = (() => {
  const table: number[] = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
    table.push(c >>> 0);
  }
  return table;
})();

export function referenceCrc32(bytes: Uint8Array): number {
  let crc = ~0;
  for (const byte of bytes) crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ byte) & 0xff];
  return ~crc >>> 0;
}

export type ZipEntry = { name: string; data: Uint8Array; crc: number; method: number; flags: number };

/**
 * Read a ZIP via its central directory, cross-checking every local header.
 * Throws with a clear message on any structural problem.
 */
export function readZip(zip: Uint8Array): ZipEntry[] {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const eocd = zip.byteLength - 22;
  if (eocd < 0 || view.getUint32(eocd, true) !== 0x06054b50) throw new Error("ZIP: end-of-central-directory record not at end");
  const count = view.getUint16(eocd + 10, true);
  if (view.getUint16(eocd + 8, true) !== count) throw new Error("ZIP: entry counts disagree");
  const cdSize = view.getUint32(eocd + 12, true);
  const cdOffset = view.getUint32(eocd + 16, true);
  if (cdOffset + cdSize !== eocd) throw new Error("ZIP: central directory size/offset do not reach the end record");

  const entries: ZipEntry[] = [];
  let p = cdOffset;
  let expectedLocal = 0;
  for (let i = 0; i < count; i++) {
    if (view.getUint32(p, true) !== 0x02014b50) throw new Error(`ZIP: bad central header ${i}`);
    const flags = view.getUint16(p + 8, true);
    const method = view.getUint16(p + 10, true);
    const crc = view.getUint32(p + 16, true);
    const compSize = view.getUint32(p + 20, true);
    const size = view.getUint32(p + 24, true);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    const localOffset = view.getUint32(p + 42, true);
    const name = decoder.decode(zip.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;

    if (localOffset !== expectedLocal) throw new Error(`ZIP: ${name} local header offset ${localOffset}, expected ${expectedLocal}`);
    if (view.getUint32(localOffset, true) !== 0x04034b50) throw new Error(`ZIP: ${name} bad local header`);
    if (view.getUint16(localOffset + 8, true) !== method) throw new Error(`ZIP: ${name} method mismatch`);
    if (view.getUint32(localOffset + 14, true) !== crc) throw new Error(`ZIP: ${name} CRC mismatch between headers`);
    if (view.getUint32(localOffset + 18, true) !== compSize || view.getUint32(localOffset + 22, true) !== size) {
      throw new Error(`ZIP: ${name} size mismatch between headers`);
    }
    const lNameLen = view.getUint16(localOffset + 26, true);
    const lExtraLen = view.getUint16(localOffset + 28, true);
    if (decoder.decode(zip.subarray(localOffset + 30, localOffset + 30 + lNameLen)) !== name) throw new Error(`ZIP: ${name} name mismatch`);
    if (method !== 0) throw new Error(`ZIP: ${name} is compressed (method ${method}); expected stored`);
    if (compSize !== size) throw new Error(`ZIP: ${name} stored entry with different sizes`);
    const start = localOffset + 30 + lNameLen + lExtraLen;
    const data = zip.subarray(start, start + size);
    if (data.length !== size) throw new Error(`ZIP: ${name} data truncated`);
    if (referenceCrc32(data) !== crc) throw new Error(`ZIP: ${name} CRC-32 does not match its data`);
    expectedLocal = start + size;
    entries.push({ name, data, crc, method, flags });
  }
  if (expectedLocal !== cdOffset) throw new Error("ZIP: gap or overlap before central directory");
  return entries;
}

// ---------------- CSV ----------------

export type CsvFileRead = { name: string; raw: string; rows: string[][] };

/** RFC 4180 parser. Expects CRLF line ends; returns rows of raw cell text. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\r" && text[i + 1] === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
      i++;
    } else cell += ch;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

/** Exactly what downloadCsv produces: the ZIP, read back and parsed. */
export function readCsvExport(data: ReportData, calculator: string): CsvFileRead[] {
  const zip = buildCsvZip(data, calculator);
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  return readZip(zip).map((entry) => {
    const raw = decoder.decode(entry.data);
    return { name: entry.name, raw, rows: parseCsv(raw.replace(/^﻿/, "")) };
  });
}

/** Summary CSV: value cell for a field label in a section ("Inputs" / "Key results"). */
export function csvSummaryValue(files: CsvFileRead[], section: string, label: string): string | undefined {
  const summary = files.find((f) => f.name.endsWith("-summary.csv"));
  return summary?.rows.find((r) => r[0] === section && r[1] === label)?.[2];
}

// ---------------- PDF ----------------

/** pageCount: jsPDF's count. declaredPages: /Count in the file. pages: text of each page's content stream. */
export type PdfRead = { pageCount: number; declaredPages: number; pages: string[]; raw: string };

function unescapePdfString(s: string): string {
  return s.replace(/\\([nrtbf()\\]|[0-7]{1,3})/g, (_, esc: string) => {
    const map: Record<string, string> = { n: "\n", r: "\r", t: "\t", b: "\b", f: "\f", "(": "(", ")": ")", "\\": "\\" };
    return map[esc] ?? String.fromCharCode(parseInt(esc, 8));
  });
}

/**
 * Build the PDF with the real buildReport, then read the text back out of the
 * PDF bytes. jsPDF writes uncompressed content streams, one per page, in page
 * order, so each "(text) Tj" string can be read with a regex. No extra package.
 */
export async function readPdf(data: ReportData): Promise<PdfRead> {
  const pdf = await buildReport(data);
  const bytes = pdf.output();
  const pages: string[] = [];
  const streamRe = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  for (const match of bytes.matchAll(streamRe)) {
    const body = match[1];
    if (!/\bBT\b/.test(body)) continue; // not a page content stream (e.g. an image)
    const strings = [...body.matchAll(/\(((?:\\.|[^\\)])*)\)\s*Tj/g)].map((m) => unescapePdfString(m[1]));
    pages.push(strings.join("\n"));
  }
  const declaredPages = Number(/\/Count (\d+)/.exec(bytes)?.[1] ?? NaN);
  return { pageCount: pdf.getNumberOfPages(), declaredPages, pages, raw: bytes };
}

// ---------------- Excel ----------------

/** Exactly what downloadXlsx produces: the real workbook, written to .xlsx bytes and loaded back. */
export async function readXlsx(data: ReportData): Promise<Workbook> {
  const built = await buildWorkbook(data);
  const buffer = await built.xlsx.writeBuffer();
  const ExcelJS = ((await import("exceljs")) as unknown as { default?: typeof import("exceljs") }).default ?? (await import("exceljs"));
  const loaded = new ExcelJS.Workbook();
  await loaded.xlsx.load(buffer as ArrayBuffer);
  return loaded;
}

/** Decimals in an ExcelJS number format like "#,##0.00" or "#,##0.000%". */
function fmtDecimals(numFmt: string): number {
  return /\.(0+)/.exec(numFmt)?.[1].length ?? 0;
}

/**
 * The text Excel shows for a cell, from its stored value and number format.
 * Covers the formats this app writes: #,##0[.0..], #,##0[.0..]%, yyyy-mm-dd, yyyy-mm-dd hh:mm.
 */
export function excelDisplay(cell: Cell): string {
  const v = cell.value;
  if (v === null || v === undefined) return "";
  const numFmt = cell.numFmt ?? "";
  if (v instanceof Date) {
    const iso = v.toISOString();
    return numFmt.includes("hh") ? `${iso.slice(0, 10)} ${iso.slice(11, 16)}` : iso.slice(0, 10);
  }
  if (typeof v === "number") {
    if (!numFmt || numFmt === "General") return String(v);
    const d = fmtDecimals(numFmt);
    const f = new Intl.NumberFormat("en-US", { minimumFractionDigits: d, maximumFractionDigits: d, useGrouping: numFmt.includes(",") });
    return numFmt.endsWith("%") ? `${f.format(v * 100)}%` : f.format(v);
  }
  if (typeof v === "string") return v;
  if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
  if (typeof v === "object" && "richText" in v) return v.richText.map((r) => r.text).join("");
  return String(v);
}

/** Summary sheet value cell for a field label in a section ("Inputs" / "Key results"). */
export function xlsxSummaryCell(workbook: Workbook, section: string, label: string): Cell | undefined {
  const sheet = workbook.getWorksheet("Summary");
  if (!sheet) return undefined;
  let current = "";
  for (let r = 1; r <= sheet.rowCount; r++) {
    const a = sheet.getCell(r, 1).value;
    if (a === "Inputs" || a === "Key results") {
      current = a;
      continue;
    }
    if (current === section && a === label) return sheet.getCell(r, 2);
  }
  return undefined;
}

/** A schedule sheet's data: header row (located by its labels) and the cells below it. */
export function xlsxTable(workbook: Workbook, sheetIndex: number, labels: string[]): { headerRow: number; rows: Cell[][] } {
  const sheet = workbook.worksheets[sheetIndex];
  let headerRow = 0;
  for (let r = 1; r <= Math.min(sheet.rowCount, 10); r++) {
    if (labels.every((label, i) => sheet.getCell(r, i + 1).value === label)) {
      headerRow = r;
      break;
    }
  }
  if (!headerRow) throw new Error(`Excel: header row ${labels.join("|")} not found on ${sheet.name}`);
  const rows: Cell[][] = [];
  for (let r = headerRow + 1; r <= sheet.rowCount; r++) {
    rows.push(labels.map((_, i) => sheet.getCell(r, i + 1)));
  }
  return { headerRow, rows };
}

/** Strings that must never reach a user. */
export const BAD_TEXT = /NaN|undefined|\[object Object\]|Infinity/;
