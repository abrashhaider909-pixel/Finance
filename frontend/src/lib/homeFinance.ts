/**
 * Home finance maths (Phase 141A), shared by the Islamic Mortgage page and the Ijara page.
 * Pure functions, no UI code.
 *
 * - Murabaha: flat profit on the financed amount, spread equally over the months.
 * - Ijara and Diminishing Musharakah: each month the customer buys an equal unit of the
 *   bank's share and pays rent on the bank's remaining share (remaining share x rate / 12).
 *
 * The steps match the mortgage page's maths before Phase 141A exactly, so Murabaha and
 * Diminishing Musharakah give the same numbers as before. Before Phase 141A, Ijara charged
 * rent on the original financed amount every month.
 */

export type HomeFinanceType = "Murabaha" | "Diminishing Musharakah" | "Ijara";

export type HomeFinanceRow = {
  month: number;
  /** Unit purchase (or cost portion for Murabaha) plus rent (or profit). */
  payment: number;
  /** Unit purchase this month (cost portion for Murabaha). */
  unit: number;
  /** Rent this month (profit portion for Murabaha). */
  rent: number;
  /** The bank's remaining share after this month's payment. */
  balance: number;
};

/** The monthly schedule for an amount financed at an annual rate (percent) over whole years. */
export function homeFinanceSchedule(
  financed: number,
  annualRatePercent: number,
  years: number,
  type: HomeFinanceType,
): HomeFinanceRow[] {
  const months = years * 12;
  const unitPerMonth = financed / months;
  let balance = financed;
  return Array.from({ length: months }, (_, index) => {
    const month = index + 1;
    const rent = type === "Murabaha"
      ? financed * annualRatePercent / 100 * years / months
      : balance * annualRatePercent / 100 / 12;
    const unit = Math.min(unitPerMonth, balance);
    balance = Math.max(0, balance - unit);
    return { month, payment: unit + rent, unit, rent, balance };
  });
}

/** Total rent (or profit) of a schedule. */
export function totalRent(rows: HomeFinanceRow[]): number {
  return rows.reduce((sum, row) => sum + row.rent, 0);
}
