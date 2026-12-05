import type { ReportData } from "../../lib/pdfReport";
import type { VaultDeal } from "../../features/phase18/hooks/useVault";

/**
 * Shared, test-only store. The mocks in setup.ts write here instead of
 * triggering browser downloads, so tests can read the exact ReportData each
 * export button handed to the real PDF / CSV / Excel builders.
 */
export const captured = {
  pdf: [] as ReportData[],
  csv: [] as { data: ReportData; calculator: string }[],
  xlsx: [] as { data: ReportData; filename: string }[],
  /** Deals saved with "Save to Vault" (ActionBar -> useVault().saveDeal). */
  savedDeals: [] as VaultDeal[],
  /** Deals the mocked useVault() returns (what the Vault page lists). */
  vaultDeals: [] as VaultDeal[],
  /** Calls to the mocked useVault().updateDeal, in order (Phase 140C). */
  updatedDeals: [] as { id: string; changes: Record<string, unknown> }[],
  /** Deal ids the mocked useVault().canEdit refuses, like an organization viewer (Phase 140C). */
  readOnlyDeals: [] as string[],
  /** Calls to the old key/value deal PDF (generateDealPDF). */
  genericPdf: 0,
};

export function resetCaptured(): void {
  captured.pdf.length = 0;
  captured.csv.length = 0;
  captured.xlsx.length = 0;
  captured.savedDeals.length = 0;
  captured.vaultDeals.length = 0;
  captured.updatedDeals.length = 0;
  captured.readOnlyDeals.length = 0;
  captured.genericPdf = 0;
}

