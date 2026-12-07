/**
 * BR-1A: PDF branding is a Pro feature. Free and Basic see the existing paywall at
 * /account/branding; Pro sees the page. usePlan is mocked here only.
 */
import { render, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

const plan = vi.hoisted(() => ({
  current: { planId: "free", loading: false, calculatorsBasic: false, calculatorsPro: false, apiAccess: false, error: null as string | null },
}));

vi.mock("../../hooks/usePlan", () => ({ usePlan: () => plan.current }));

import { BRANDING_PATH, BRANDING_TEXT as T } from "../../lib/branding";
import BrandingSettingsRoute from "../../pages/BrandingSettings";
import { page } from "../helpers/page";

function open() {
  render(<MemoryRouter initialEntries={[BRANDING_PATH]}><BrandingSettingsRoute /></MemoryRouter>);
}

afterEach(() => window.localStorage.clear());

describe("PDF branding is Pro only", () => {
  it.each([
    ["Free", { planId: "free", calculatorsBasic: false, calculatorsPro: false }],
    ["Basic", { planId: "basic", calculatorsBasic: true, calculatorsPro: false }],
  ])("%s: the paywall, not the page; nothing is stored", async (_, switches) => {
    plan.current = { ...plan.current, ...switches };
    open();
    await waitFor(() => expect(page().getByRole("dialog")).toBeTruthy());
    expect(page().getByRole("heading", { name: "Pro unlocks this calculator" })).toBeTruthy();
    expect(page().queryByRole("heading", { level: 1, name: T.title })).toBeNull();
    expect(page().queryByLabelText(T.fields.name, { exact: false })).toBeNull();
    expect(window.localStorage.getItem("noorfinance-branding")).toBeNull();
  });

  it("Pro: the page", async () => {
    plan.current = { ...plan.current, planId: "pro", calculatorsBasic: true, calculatorsPro: true };
    open();
    await waitFor(() => expect(page().getByRole("heading", { level: 1, name: T.title })).toBeTruthy());
  });
});
