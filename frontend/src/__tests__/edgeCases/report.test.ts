import { describe, expect, it } from "vitest";
import { calculatorReportFor } from "../../lib/calculatorReports";
import { formatValue, type ReportData } from "../../lib/pdfReport";
import { pdfValueAfterLabel, pdfLines } from "../helpers/check";
import { BAD_TEXT, excelDisplay, readCsvExport, readPdf, readXlsx, xlsxSummaryCell, xlsxTable } from "../helpers/readers";

/**
 * Missing / broken values: NaN, Infinity, -Infinity, null, undefined and "".
 * Every value a real report builder reads is replaced with the bad value
 * (a Proxy answers every property read), including every schedule cell.
 * Expected: "-" in the PDF, empty cells in CSV and Excel, and never "NaN",
 * "undefined", "Infinity" or "[object Object]" anywhere.
 */

const BAD_VALUES: [string, unknown][] = [
  ["NaN", NaN],
  ["Infinity", Infinity],
  ["-Infinity", -Infinity],
  ["null", null],
  ["undefined", undefined],
  ["empty string", ""],
];

const TYPES = ["Murabaha", "Ijara", "Islamic Mortgage", "Mudaraba", "Musharaka", "Takaful", "Zakat"];

function everything(value: unknown, withRows: boolean): Record<string, unknown> {
  const row = new Proxy({}, { get: () => value });
  return new Proxy(
    {},
    { get: (_, key) => (withRows && typeof key === "string" && /schedule/i.test(key) ? [row, row, row] : value) },
  );
}

async function expectAllMissing(data: ReportData, calculator: string) {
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

describe.each(TYPES)("%s report with missing values", (type) => {
  it.each(BAD_VALUES)("every field = %s", async (_, bad) => {
    const data = calculatorReportFor(type, everything(bad, true), everything(bad, true))!;
    expect(data).not.toBeNull();
    await expectAllMissing(data, type);
  });
});

describe("Shared formatter, every format x every bad value", () => {
  it("PDF '-', CSV empty, Excel empty for money, percent, number, date and text", async () => {
    const formats = ["money", "percent", "number", "date", "text"] as const;
    const fields = formats.flatMap((format) =>
      // Labels say "case N" so the bad-text check only sees what the formatter printed.
      BAD_VALUES.map(([, value], i) => ({ label: `${format} case ${i + 1}`, value, format, decimals: 4, suffix: " yrs" })),
    );
    const data: ReportData = {
      title: "Edge formats",
      inputs: fields,
      results: fields.map((f) => ({ ...f, label: `${f.label} result` })),
      tables: [
        {
          title: "Edge schedule",
          columns: formats.map((format) => ({ key: format, label: format, format })),
          rows: BAD_VALUES.map(([, value]) => Object.fromEntries(formats.map((f) => [f, value]))),
        },
      ],
    };
    await expectAllMissing(data, "edge");
  });
});
