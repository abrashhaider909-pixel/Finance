import { expect } from "vitest";
import { formatValue, type ReportData } from "../../lib/pdfReport";
import { pdfLines, pdfValueAfterLabel } from "./check";
import { BAD_TEXT, excelDisplay, readCsvExport, readPdf, readXlsx, xlsxSummaryCell, xlsxTable } from "./readers";

/**
 * Every input, result and schedule cell of this report is missing: the PDF prints "-",
 * CSV and Excel cells are empty, and no bad text appears in any output.
 */
export async function expectAllMissing(data: ReportData, calculator: string) {
  const fields = [...data.inputs, ...data.results];

  // PDF: every key/value field prints "-"; no bad text anywhere in the file.
  const pdf = await readPdf(data);
  for (const field of fields) expect(pdfValueAfterLabel(pdf, field.label), `PDF ${field.label}`).toBe("-");
  for (const table of data.tables ?? []) {
    for (const row of table.rows) for (const c of table.columns) expect(formatValue(row[c.key], c.format, c.decimals)).toBe("-");
  }
  expect(pdf.pages.join("\n")).not.toMatch(BAD_TEXT);
  const lines = pdfLines(pdf);
  const tableRowCount = (data.tables ?? []).reduce((n, t) => n + t.rows.length * t.columns.length, 0);
  // At least one "-" per field and per schedule cell is printed.
  expect(lines.filter((l) => l === "-").length).toBeGreaterThanOrEqual(fields.length + tableRowCount);

  // CSV: Value cells are empty; schedule data cells are empty.
  const csv = readCsvExport(data, calculator);
  for (const file of csv) expect(file.raw, file.name).not.toMatch(BAD_TEXT);
  const summary = csv.find((f) => f.name.endsWith("-summary.csv"))!;
  for (const row of summary.rows.filter((r) => r[0] === "Inputs" || r[0] === "Key results")) {
    expect(row[2], `CSV ${row[1]}`).toBe("");
  }
  for (const file of csv.filter((f) => !f.name.endsWith("-summary.csv"))) {
    for (const row of file.rows.slice(1)) {
      if (data.tables?.length) row.forEach((cell) => expect(cell).toBe(""));
      else expect(row[1], `CSV data ${row[0]}`).toBe("");
    }
  }

  // Excel: value cells are empty (null); schedule cells are empty.
  const wb = await readXlsx(data);
  for (const field of data.inputs) expect(xlsxSummaryCell(wb, "Inputs", field.label)?.value ?? null, `Excel ${field.label}`).toBeNull();
  for (const field of data.results) expect(xlsxSummaryCell(wb, "Key results", field.label)?.value ?? null, `Excel ${field.label}`).toBeNull();
  (data.tables ?? []).forEach((table, i) => {
    const { rows } = xlsxTable(wb, i + 1, table.columns.map((c) => c.label));
    expect(rows).toHaveLength(table.rows.length);
    rows.forEach((cells) => cells.forEach((cell) => expect(cell.value ?? null).toBeNull()));
  });
  wb.eachSheet((sheet) =>
    sheet.eachRow((row) => row.eachCell((cell) => expect(excelDisplay(cell)).not.toMatch(BAD_TEXT))),
  );
}
