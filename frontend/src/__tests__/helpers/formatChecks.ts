import { expect } from "vitest";
import type { Workbook } from "exceljs";
import type { ReportData } from "../../lib/pdfReport";
import { buildCsvFiles, buildCsvZip } from "../../lib/csvExport";
import { excelDisplay, parseCsv, readZip } from "./readers";

const FORMULA = 6; // ExcelJS ValueType.Formula
const BOM = [0xef, 0xbb, 0xbf];

/**
 * CSV/ZIP structure: valid ZIP (CRC-32, sizes, offsets via readZip), stored entries with
 * UTF-8 names, lowercase file names, UTF-8 BOM, CRLF only, equal column counts, and every
 * file in the ZIP reads back identical to what was built.
 */
export function checkCsvFormat(data: ReportData, calculator: string) {
  const generatedAt = data.generatedAt ?? new Date();
  const fixed = { ...data, generatedAt };
  const entries = readZip(buildCsvZip(fixed, calculator));
  const built = buildCsvFiles(fixed, calculator);
  expect(entries.map((e) => e.name)).toEqual(built.map((f) => f.name));
  expect(entries.filter((e) => e.name.endsWith("-summary.csv"))).toHaveLength(1);
  expect(entries.length).toBe(Math.max(1, data.tables?.length ?? 0) + 1);

  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  entries.forEach((entry, i) => {
    expect(entry.name).toMatch(/^[a-z0-9-]+\.csv$/);
    expect(entry.flags & 0x0800, `${entry.name}: UTF-8 name flag`).toBe(0x0800);
    expect([...entry.data.subarray(0, 3)], `${entry.name}: BOM`).toEqual(BOM);
    const text = decoder.decode(entry.data.subarray(3));
    expect(text, `${entry.name}: reads back`).toBe(built[i].text);
    expect(text.endsWith("\r\n"), `${entry.name}: ends with CRLF`).toBe(true);
    // Line ends outside quoted cells (a quoted cell may legally contain CR or LF).
    const unquoted = text.replace(/"(?:[^"]|"")*"/g, '""');
    expect(/(?<!\r)\n|\r(?!\n)/.test(unquoted), `${entry.name}: only CRLF line ends`).toBe(false);
    const rows = parseCsv(text);
    expect(rows.length).toBeGreaterThan(1);
    const width = rows[0].length;
    rows.forEach((row, r) => expect(row.length, `${entry.name}: row ${r + 1} column count`).toBe(width));
  });
}

const SHEET_BAD = /[:\\/?*[\]]/;

/**
 * Excel structure: no formulas anywhere, valid unique sheet names, and every number/date
 * column wide enough for its widest displayed value (so Excel never shows ####).
 */
export function checkXlsxFormat(workbook: Workbook) {
  const names = workbook.worksheets.map((s) => s.name);
  expect(new Set(names.map((n) => n.toLowerCase())).size, "unique sheet names").toBe(names.length);
  for (const name of names) {
    expect(name.length, `sheet "${name}" length`).toBeGreaterThan(0);
    expect(name.length, `sheet "${name}" length`).toBeLessThanOrEqual(31);
    expect(SHEET_BAD.test(name), `sheet "${name}" characters`).toBe(false);
    expect(/^'|'$/.test(name), `sheet "${name}" apostrophes`).toBe(false);
  }

  workbook.eachSheet((sheet) => {
    sheet.eachRow((row) =>
      row.eachCell((cell) => {
        const where = `${sheet.name}!${cell.address}`;
        expect(cell.type, `${where} is a formula`).not.toBe(FORMULA);
        expect(cell.formula, `${where} formula`).toBeUndefined();
        const value = cell.value;
        if (cell.isMerged || !(typeof value === "number" || value instanceof Date)) return;
        const width = sheet.getColumn(cell.col).width ?? 8.43;
        const shown = excelDisplay(cell);
        expect(width, `${where} width ${width} for "${shown}" (would show ####)`).toBeGreaterThanOrEqual(shown.length + 1);
      }),
    );
  });
}
