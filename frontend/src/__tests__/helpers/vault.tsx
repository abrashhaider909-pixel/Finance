import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import VaultPage from "../../features/phase18/pages/VaultPage";
import type { VaultDeal } from "../../features/phase18/hooks/useVault";
import { captured } from "./capture";
import { page } from "./page";

/** Render the real Vault page listing exactly these deals (the mocked useVault returns them). */
export function renderVault(deals: VaultDeal[]) {
  cleanup();
  captured.vaultDeals.length = 0;
  captured.vaultDeals.push(...deals);
  render(
    <MemoryRouter>
      <VaultPage />
    </MemoryRouter>,
  );
}

/** The card for one deal on the Vault page. */
export function dealCard(title: string) {
  const heading = page().getByRole("heading", { name: title });
  return within(heading.closest("article") as HTMLElement);
}

/** Click a deal card's Export PDF, CSV and Excel buttons; returns what each handed to its builder. */
export async function clickVaultExports(title: string) {
  const card = dealCard(title);
  const before = { pdf: captured.pdf.length, csv: captured.csv.length, xlsx: captured.xlsx.length };
  await act(async () => {
    fireEvent.click(card.getByRole("button", { name: "Export PDF" }));
  });
  await act(async () => {
    fireEvent.click(card.getByRole("button", { name: "Export CSV" }));
  });
  await act(async () => {
    fireEvent.click(card.getByRole("button", { name: "Export Excel" }));
  });
  await waitFor(() => {
    if (captured.pdf.length <= before.pdf || captured.csv.length <= before.csv || captured.xlsx.length <= before.xlsx) {
      throw new Error("Vault exports not captured");
    }
  });
  return { pdf: captured.pdf.at(-1)!, csv: captured.csv.at(-1)!, xlsx: captured.xlsx.at(-1)! };
}

/** What a deal looks like after a trip through localStorage (JSON). */
export const persisted = (deal: VaultDeal): VaultDeal => JSON.parse(JSON.stringify(deal));
