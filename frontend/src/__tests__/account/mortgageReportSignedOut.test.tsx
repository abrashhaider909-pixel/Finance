/**
 * Phase 145C: signed out, Save comparison is a "Login to Save comparison" link (like "Login to
 * Save"), and Download PDF report still works. useAuth is mocked here only.
 */
import { act, fireEvent, render, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { captured } from "../helpers/capture";

vi.mock("../../context/AuthContext", () => ({
  AuthProvider: ({ children }: { children: unknown }) => children,
  useAuth: () => ({ user: null, session: null, loading: false, aalChecking: false, mfaRequired: false }),
}));

import IslamicMortgageCalculator from "../../calculators/IslamicMortgageCalculator";

const page = () => within(document.body);

describe("signed out, Islamic Mortgage page, Compare all", () => {
  it("Login to Save comparison goes to /login; nothing is saved; the report downloads", async () => {
    window.localStorage.clear();
    render(<MemoryRouter><IslamicMortgageCalculator /></MemoryRouter>);
    act(() => {
      fireEvent.click(page().getByRole("button", { name: "Compare all" }));
    });
    expect(page().queryByRole("button", { name: "Save comparison" })).toBeNull();
    expect(page().getByRole("link", { name: "Login to Save comparison" }).getAttribute("href")).toBe("/login");
    expect(page().getByRole("link", { name: "Login to Save" }).getAttribute("href")).toBe("/login");
    const before = captured.pdf.length;
    await act(async () => {
      fireEvent.click(page().getByRole("button", { name: "Download PDF report" }));
    });
    await waitFor(() => expect(captured.pdf.length).toBe(before + 1));
    expect(captured.savedDeals).toHaveLength(0);
    window.localStorage.clear();
  });
});
