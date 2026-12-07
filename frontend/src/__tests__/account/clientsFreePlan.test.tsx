/**
 * CLIENTS-1: the Clients page is Pro only. Free and Basic see the existing paywall at /clients;
 * Pro sees the page. usePlan is mocked here only.
 */
import { render, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

const plan = vi.hoisted(() => ({
  current: { planId: "free", loading: false, calculatorsBasic: false, calculatorsPro: false, apiAccess: false, error: null as string | null },
}));
vi.mock("../../hooks/usePlan", () => ({ usePlan: () => plan.current }));

import { CLIENTS_TEXT as T } from "../../lib/clients";
import ClientsRoute from "../../pages/ClientsPage";
import { page } from "../helpers/page";

afterEach(() => window.localStorage.clear());

function open() {
  render(<MemoryRouter initialEntries={["/clients"]}><ClientsRoute /></MemoryRouter>);
}

describe("Clients is Pro only", () => {
  it.each([
    ["Free", { planId: "free", calculatorsBasic: false, calculatorsPro: false }],
    ["Basic", { planId: "basic", calculatorsBasic: true, calculatorsPro: false }],
  ])("%s: the paywall, not the page", async (_, switches) => {
    plan.current = { ...plan.current, ...switches };
    open();
    await waitFor(() => expect(page().getByRole("dialog")).toBeTruthy());
    expect(page().queryByRole("heading", { level: 1, name: T.title })).toBeNull();
  });

  it("Pro: the page", async () => {
    plan.current = { ...plan.current, planId: "pro", calculatorsBasic: true, calculatorsPro: true };
    open();
    await waitFor(() => expect(page().getByRole("heading", { level: 1, name: T.title })).toBeTruthy());
  });
});
