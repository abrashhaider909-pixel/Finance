import { expect } from "vitest";
import type { Workbook } from "exceljs";
import { formatValue, type ReportData } from "../../lib/pdfReport";
import {
  csvSummaryValue,
  excelDisplay,
  readCsvExport,
  readPdf,
  readXlsx,
  xlsxSummaryCell,
  xlsxTable,
  type CsvFileRead,
  type PdfRead,
} from "./readers";

/** Display rounding allows up to 0.005; 1e-9 absorbs binary floating-point noise at exact half-cents. */
export const TOLERANCE = 0.005 + 1e-9;

/** First number in a display string ("1,077.95", "16.00%", "7.7618 y" -> "1,077.95" / "16.00" / "7.7618"), else the trimmed text. */
export function numToken(text: string): string {
  const m = /-?\d[\d,]*(?:\.\d+)?/.exec(text);
  return m ? m[0] : text.trim();
}

/** Display number -> plain CSV number ("1,077.95" -> "1077.95"). */
export const plain = (text: string) => numToken(text).replace(/,/g, "");

export const isNumeric = (text: string) => /^-?\d[\d,]*(?:\.\d+)?$/.test(numToken(text));

export type Rendered = { pdf: PdfRead; csv: CsvFileRead[]; xlsx: Workbook };

/** Build all three real outputs from the ReportData the buttons captured. */
export async function renderAll(pdfData: ReportData, csvData: ReportData, calculator: string, xlsxData: ReportData): Promise<Rendered> {
  const [pdf, xlsx] = await Promise.all([readPdf(pdfData), readXlsx(xlsxData)]);
  return { pdf, csv: readCsvExport(csvData, calculator), xlsx };
}

export function pdfLines(pdf: PdfRead): string[] {
  return pdf.pages.join("\n").split("\n");
}

/** The PDF text printed right after a key/value label (label may wrap onto several lines). */
export function pdfValueAfterLabel(pdf: PdfRead, label: string): string {
  const lines = pdfLines(pdf);
  for (let i = 0; i < lines.length; i++) {
    let joined = "";
    for (let k = i; k < Math.min(lines.length, i + 4); k++) {
      joined = joined ? `${joined} ${lines[k]}` : lines[k];
      if (joined === label) return lines[k + 1];
      if (!label.startsWith(joined)) break;
    }
  }
  throw new Error(`PDF: label "${label}" not found`);
}

/**
 * One key result, checked in all four places:
 * screen text == PDF text (number part), CSV value == plain number, Excel display == screen,
 * Excel stored value within 0.005 of the screen number (percent stored as value/100).
 */
export function checkResult(out: Rendered, data: ReportData, screenText: string, reportLabel: string) {
  const field = data.results.find((f) => f.label === reportLabel);
  expect(field, `report field ${reportLabel}`).toBeDefined();
  const ctx = `${data.title} / ${reportLabel}`;

  const pdfText = pdfValueAfterLabel(out.pdf, reportLabel);
  expect(numToken(pdfText), `${ctx}: PDF vs screen`).toBe(numToken(screenText));

  const csvText = csvSummaryValue(out.csv, "Key results", reportLabel);
  const cell = xlsxSummaryCell(out.xlsx, "Key results", reportLabel);
  expect(cell, `${ctx}: Excel row`).toBeDefined();

  if (isNumeric(screenText)) {
    expect(csvText, `${ctx}: CSV vs screen`).toBe(plain(screenText));
    expect(numToken(excelDisplay(cell!)), `${ctx}: Excel display vs screen`).toBe(numToken(screenText));
    const stored = cell!.value as number;
    expect(typeof stored, `${ctx}: Excel stores a number`).toBe("number");
    const shown = Number(plain(screenText));
    const asShown = field!.format === "percent" ? stored * 100 : stored;
    expect(Math.abs(asShown - shown), `${ctx}: Excel stored ${asShown} vs screen ${shown}`).toBeLessThanOrEqual(TOLERANCE);
  } else {
    expect(csvText, `${ctx}: CSV vs screen`).toBe(screenText);
    expect(excelDisplay(cell!), `${ctx}: Excel vs screen`).toBe(screenText);
  }
}

/**
 * One schedule table, checked in all four places. `expectedRows` are the screen rows
 * (or, for a table not shown on screen, the PDF-formatted report rows).
 */
export function checkTable(out: Rendered, data: ReportData, tableIndex: number, expectedRows: string[][]) {
  const table = data.tables![tableIndex];
  const ctx = `${data.title} / ${table.title}`;
  expect(table.rows.length, `${ctx}: report rows vs screen rows`).toBe(expectedRows.length);

  // PDF: each row's cells appear, in order, as consecutive text lines (header rows may repeat between pages).
  const lines = pdfLines(out.pdf);
  let at = 0;
  const pdfRows = table.rows.map((row) => table.columns.map((c) => formatValue(row[c.key], c.format, c.decimals)));
  expectedRows.forEach((cells, r) => {
    expect(pdfRows[r].map(numToken), `${ctx}: PDF row ${r + 1} vs screen`).toEqual(cells.map(numToken));
    let found = -1;
    for (let i = at; i <= lines.length - cells.length; i++) {
      if (pdfRows[r].every((text, j) => lines[i + j] === text)) {
        found = i;
        break;
      }
    }
    expect(found, `${ctx}: PDF text row ${r + 1} (${pdfRows[r].join(" | ")})`).toBeGreaterThanOrEqual(0);
    at = found + cells.length;
  });

  // CSV data file for this table.
  const dataFiles = out.csv.filter((f) => !f.name.endsWith("-summary.csv"));
  const csvFile = data.tables!.length === 1 ? dataFiles[0] : dataFiles[tableIndex];
  const csvRows = csvFile.rows.slice(1);
  expect(csvRows.length, `${ctx}: CSV rows`).toBe(expectedRows.length);

  // Excel sheet for this table (sheet 0 is Summary).
  const { rows: xRows } = xlsxTable(out.xlsx, tableIndex + 1, table.columns.map((c) => c.label));
  expect(xRows.length, `${ctx}: Excel rows`).toBe(expectedRows.length);

  expectedRows.forEach((cells, r) => {
    cells.forEach((text, c) => {
      const column = table.columns[c];
      const where = `${ctx}: row ${r + 1}, ${column.label}`;
      const cell = xRows[r][c];
      if (column.format === "date") {
        expect(csvRows[r][c], `${where} CSV`).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(excelDisplay(cell), `${where} Excel`).toBe(csvRows[r][c]);
        return;
      }
      expect(csvRows[r][c], `${where} CSV`).toBe(plain(text));
      expect(numToken(excelDisplay(cell)), `${where} Excel display`).toBe(numToken(text));
      const stored = column.format === "percent" ? (cell.value as number) * 100 : (cell.value as number);
      expect(Math.abs(stored - Number(plain(text))), `${where} Excel stored`).toBeLessThanOrEqual(TOLERANCE);
    });
  });
}

/** Rows of a report table formatted exactly as the PDF prints them. */
export function pdfFormattedRows(data: ReportData, tableIndex: number): string[][] {
  const table = data.tables![tableIndex];
  return table.rows.map((row) => table.columns.map((c) => formatValue(row[c.key], c.format, c.decimals)));
}
