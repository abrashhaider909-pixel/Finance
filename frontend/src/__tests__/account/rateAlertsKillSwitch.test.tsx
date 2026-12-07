/**
 * RATES-ALERTS: the kill switch. With RATE_ALERTS_ON false the Dashboard card renders nothing and
 * writes nothing; the Dashboard and the rates card on the calculator pages are unaffected. The
 * switch is mocked here only.
 */
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../../lib/rateAlertsSwitch", () => ({ RATE_ALERTS_ON: false }));

import PkRatesCard from "../../components/PkRatesCard";
import RateAlertsCard from "../../components/RateAlertsCard";
import { PK_RATES_TEXT } from "../../lib/pkRates";
import { RATES_SEEN_KEY, saveStartingPoint } from "../../lib/rateAlerts";
import Dashboard from "../../pages/Dashboard";
import { page } from "../helpers/page";
import { SAMPLE_PK_RATES } from "../pkRates/samplePkRates";

afterEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe("kill switch off", () => {
  it("the card renders nothing and writes nothing", () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const { container } = render(<RateAlertsCard deals={[]} data={SAMPLE_PK_RATES} today="2026-01-15" />);
    expect(container.innerHTML).toBe("");
    expect(saveStartingPoint(SAMPLE_PK_RATES)).toBe(false);
    expect(setItem.mock.calls.filter(([key]) => key === RATES_SEEN_KEY)).toEqual([]);
    expect(window.localStorage.getItem(RATES_SEEN_KEY)).toBeNull();
  });

  it("the Dashboard has no card and is otherwise there", () => {
    render(<MemoryRouter><Dashboard /></MemoryRouter>);
    expect(document.querySelector(".rate-alerts")).toBeNull();
    expect(document.body.textContent).toContain("Your Dashboard");
    expect(window.localStorage.getItem(RATES_SEEN_KEY)).toBeNull();
  });

  it("the rates card on the calculator pages still renders as before", () => {
    render(<PkRatesCard data={SAMPLE_PK_RATES} today="2026-01-15" onUse={() => undefined} />);
    expect(page().getByRole("region", { name: PK_RATES_TEXT.heading })).toBeTruthy();
    expect(page().getAllByRole("button", { name: PK_RATES_TEXT.use })).toHaveLength(3);
  });
});
