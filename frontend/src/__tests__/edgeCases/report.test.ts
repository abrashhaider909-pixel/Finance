import { describe, expect, it } from "vitest";
import { calculatorReportFor } from "../../lib/calculatorReports";
import type { ReportData } from "../../lib/pdfReport";
import { expectAllMissing } from "../helpers/missing";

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
