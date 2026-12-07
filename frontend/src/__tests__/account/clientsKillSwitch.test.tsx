/**
 * CLIENTS-1: the kill switch. With CLIENTS_ON false the Dashboard card is hidden, /clients goes to
 * /dashboard, and a direct render of the page never sets preparedFor. Client tags stay ordinary
 * Vault tags. The switch is mocked here only.
 */
import { act, fireEvent, render, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../lib/clientsSwitch", () => ({ CLIENTS_ON: false, CLIENTS_PATH: "/clients" }));

import ClientsCard from "../../components/ClientsCard";
import type { VaultDeal } from "../../features/phase18/hooks/useVault";
import { CLIENTS_TEXT as T } from "../../lib/clients";
import ClientsRoute, { ClientsPage } from "../../pages/ClientsPage";
import Dashboard from "../../pages/Dashboard";
import { captured } from "../helpers/capture";
import { page } from "../helpers/page";

describe("kill switch off", () => {
  it("the Dashboard card is hidden", () => {
    const { container } = render(<MemoryRouter><ClientsCard /></MemoryRouter>);
    expect(container.innerHTML).toBe("");
    render(<MemoryRouter><Dashboard /></MemoryRouter>);
    expect(page().queryByRole("link", { name: T.card.link })).toBeNull();
  });

  it("/clients goes to /dashboard", async () => {
    render(
      <MemoryRouter initialEntries={["/clients"]}>
        <Routes>
          <Route path="/clients" element={<ClientsRoute />} />
          <Route path="/dashboard" element={<p>DASHBOARD MARKER</p>} />
        </Routes>
      </MemoryRouter>,
    );
    await waitFor(() => expect(document.body.textContent).toContain("DASHBOARD MARKER"));
  });

  it("a PDF from the page gets no preparedFor", async () => {
    captured.vaultDeals.push({
      id: "d1", calculator_type: "Murabaha", title: "SAMPLE one", tags: ["Client: SAMPLE Client"],
      inputs: { assetCost: 1000 }, results: { totalPayable: 1000 }, created_at: "2026-01-15T10:00:00.000Z",
    } as unknown as VaultDeal);
    render(<MemoryRouter><ClientsPage /></MemoryRouter>);
    const client = within(page().getByRole("region", { name: "SAMPLE Client" }));
    await act(async () => {
      fireEvent.click(client.getByRole("button", { name: T.buttons.download("SAMPLE Client") }));
    });
    expect(captured.pdf).toHaveLength(1);
    expect("preparedFor" in captured.pdf[0]).toBe(false);
  });
});
