/**
 * QUANT-1B: Save to Dashboard, Save to Vault, Share, and the live PDF / CSV / Excel exports of a
 * Sukuk rate risk run, then the same deal in the Vault (Pro plan and a signed-in user from setup.ts).
 */
import { act, fireEvent, render, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import RiskLab from "../../calculators/RiskLab";
import { calculatorReportFor } from "../../lib/calculatorReports";
import { RISK_LAB_SCREEN, SUKUK_RISK_REPORT } from "../../lib/glossary";
import type { ReportData } from "../../lib/pdfReport";
import { SHARE_SIGN_IN } from "../../features/phase18/hooks/shareAccess";
import { captured } from "../helpers/capture";
import { page } from "../helpers/page";
import { BAD_TEXT } from "../helpers/readers";
import { clickVaultExports, dealCard, persisted, renderVault } from "../helpers/vault";

const S = RISK_LAB_SCREEN.sukuk;
const text = () => document.body.textContent ?? "";
const input = (label: string) => page().getByLabelText(label, { exact: false, selector: "input" }) as HTMLInputElement;
const select = (label: string) => page().getByLabelText(label, { exact: false, selector: "select" }) as HTMLSelectElement;
const button = (name: string) => page().getByRole("button", { name }) as HTMLButtonElement;

const EXPECTED_INPUTS = {
  face: 1000, rentalRatePercent: 6, currentYieldPercent: 5, years: 10, frequency: 2, meanReversion: 0.1,
  longRunRatePercent: 5, volatilityPercent: 1, horizonMonths: 12, paths: 5000, seed: 12345, confidence: 95,
};
const EXPECTED_SCALARS = {
  baseValue: 1084.16, meanValue: 1138.19, valueAtRisk: 26.57, expectedShortfall: 45.76,
  p5: 1057.59, p50: 1137.11, p95: 1222.38, tailCount: 250,
};

function renderPage() {
  return render(<MemoryRouter><RiskLab /></MemoryRouter>);
}

async function run() {
  await act(async () => {
    fireEvent.click(button("Run"));
  });
  await waitFor(() => expect(document.querySelector(".risk-cards")).toBeTruthy());
  await waitFor(() => expect(button("Run").textContent).toBe("Run"));
}

/** The report without the parts that depend on the clock. */
const stable = (data: ReportData) => ({ ...data, generatedAt: undefined, fileName: undefined });

describe("before a Run", () => {
  it("no Save, Share or export buttons", () => {
    renderPage();
    for (const name of [/save/i, /share/i, /export/i, /compare/i]) {
      expect(page().queryByRole("button", { name })).toBeNull();
    }
  });
});

describe("after a Run", () => {
  it("Save to Dashboard, the exports and the Vault bar appear, with the base value note", async () => {
    renderPage();
    await run();
    for (const name of ["Save to Dashboard", "Export PDF", "Export CSV", "Export Excel", "Save to Vault", "Compare"]) {
      expect(button(name).disabled).toBe(false);
    }
    // Share Link is the existing ActionBar button; in the browser-only Vault (as in these tests)
    // ActionBar itself asks people to sign in to share, so it is present but disabled.
    expect(button("Share Link").disabled).toBe(true);
    expect(text()).toContain(SHARE_SIGN_IN);
    expect(text()).toContain(SUKUK_RISK_REPORT.saveNote);
    const base = [...document.querySelectorAll(".risk-card")].find((node) => node.querySelector("span")?.textContent === S.cards.base)!;
    expect(base.querySelector(".risk-base-note")?.textContent).toBe(
      "Base value uses the model's rate curve, so it can differ slightly from the Bond & Sukuk page unless volatility is 0.",
    );
  });

  it("Save to Vault saves exactly the run shown: deal type, inputs and summary results", async () => {
    renderPage();
    await run();
    await act(async () => {
      fireEvent.click(button("Save to Vault"));
    });
    await waitFor(() => expect(captured.savedDeals).toHaveLength(1));
    const deal = captured.savedDeals[0];
    expect(deal.calculator_type).toBe("Sukuk Rate Risk");
    expect(deal.inputs).toEqual(EXPECTED_INPUTS);
    expect(deal.results).toMatchObject(EXPECTED_SCALARS);
    expect(deal.results.histogram).toHaveLength(30);
    expect(deal.results.fanBands).toHaveLength(5);
    expect(Object.keys(deal.results)).not.toContain("paths");
  });

  it("Save to Dashboard saves the same deal", async () => {
    renderPage();
    await run();
    await act(async () => {
      fireEvent.click(button("Save to Dashboard"));
    });
    await waitFor(() => expect(captured.savedDeals).toHaveLength(1));
    expect(captured.savedDeals[0].calculator_type).toBe("Sukuk Rate Risk");
    expect(captured.savedDeals[0].inputs).toEqual(EXPECTED_INPUTS);
    expect(captured.savedDeals[0].results).toMatchObject(EXPECTED_SCALARS);
  });

  it("the live PDF, CSV and Excel go through the registered builder with the saved deal", async () => {
    renderPage();
    await run();
    await act(async () => {
      fireEvent.click(button("Save to Vault"));
    });
    await waitFor(() => expect(captured.savedDeals).toHaveLength(1));
    await act(async () => {
      fireEvent.click(button("Export PDF"));
    });
    await act(async () => {
      fireEvent.click(button("Export CSV"));
    });
    await act(async () => {
      fireEvent.click(button("Export Excel"));
    });
    await waitFor(() => expect(captured.xlsx).toHaveLength(1));
    const deal = persisted(captured.savedDeals[0]);
    const expected = stable(calculatorReportFor("Sukuk Rate Risk", deal.inputs, deal.results)!);
    expect(stable(captured.pdf[0])).toEqual(expected);
    expect(stable(captured.csv[0].data)).toEqual(expected);
    expect(captured.csv[0].calculator).toBe("sukuk-rate-risk");
    expect(stable(captured.xlsx[0].data)).toEqual(expected);
    expect(captured.xlsx[0].filename).toMatch(/sukuk-rate-risk/);
  });

  it("editing an input disables Save, Share and the exports; the note says to run again; nothing is saved", async () => {
    renderPage();
    await run();
    fireEvent.change(input(S.fields.face), { target: { value: "2000" } });
    for (const name of ["Save to Dashboard", "Export PDF", "Export CSV", "Export Excel"]) {
      expect(button(name).disabled).toBe(true);
    }
    const fieldset = document.querySelector("fieldset.risk-save-actions") as HTMLFieldSetElement;
    expect(fieldset.disabled).toBe(true);
    for (const name of ["Save to Vault", "Share Link", "Compare"]) {
      expect(button(name).matches(":disabled")).toBe(true);
    }
    expect(text()).toContain(SUKUK_RISK_REPORT.staleSave);
    expect(text()).toContain(S.stale);
    // Changing it back makes the run current again.
    fireEvent.change(input(S.fields.face), { target: { value: "1000" } });
    expect(fieldset.disabled).toBe(false);
    expect(button("Save to Dashboard").disabled).toBe(false);
    expect(captured.savedDeals).toHaveLength(0);
  });

  it("a second run with new inputs saves the new run, never the earlier one", async () => {
    renderPage();
    await run();
    await act(async () => {
      fireEvent.click(button("Save to Vault"));
    });
    await waitFor(() => expect(captured.savedDeals).toHaveLength(1));
    fireEvent.change(select(S.fields.confidence), { target: { value: "99" } });
    await run();
    await act(async () => {
      fireEvent.click(button("Save to Vault"));
    });
    await waitFor(() => expect(captured.savedDeals).toHaveLength(2));
    expect(captured.savedDeals[1].inputs.confidence).toBe(99);
    expect(captured.savedDeals[1].results).toMatchObject({ valueAtRisk: 62.16, expectedShortfall: 73.73 });
    expect(captured.savedDeals[0].results).toMatchObject({ valueAtRisk: 26.57 });
  });

  it("sigma 0 saves a gain as a negative VaR and the page still says No loss", async () => {
    renderPage();
    fireEvent.change(input(S.fields.volatility), { target: { value: "0" } });
    await run();
    await act(async () => {
      fireEvent.click(button("Save to Vault"));
    });
    await waitFor(() => expect(captured.savedDeals).toHaveLength(1));
    expect(captured.savedDeals[0].results).toMatchObject({ baseValue: 1077.95, valueAtRisk: -53.82, expectedShortfall: -53.82 });
    expect(text()).toContain("No loss at 95%");
    expect(text()).not.toMatch(BAD_TEXT);
  });
});

describe("the saved deal in the Vault", () => {
  it("shows its card and exports PDF, CSV and Excel with the run's numbers", async () => {
    renderPage();
    await run();
    await act(async () => {
      fireEvent.click(button("Save to Vault"));
    });
    await waitFor(() => expect(captured.savedDeals).toHaveLength(1));
    const deal = persisted(captured.savedDeals[0]);
    const live = stable(calculatorReportFor("Sukuk Rate Risk", deal.inputs, deal.results)!);
    renderVault([deal]);
    const card = dealCard(deal.title);
    expect(card.getByText("Sukuk Rate Risk")).toBeTruthy();
    const preview = [...(card.getByText("baseValue").closest("dl") as HTMLElement).querySelectorAll("div")].map((row) => row.textContent);
    expect(preview).toEqual(["baseValue1084.16", "meanValue1138.19", "valueAtRisk26.57", "expectedShortfall45.76"]);
    const exported = await clickVaultExports(deal.title);
    expect(stable(exported.pdf)).toEqual(live);
    expect(stable(exported.csv.data)).toEqual(live);
    expect(stable(exported.xlsx.data)).toEqual(live);
    expect(card.getByRole("button", { name: "Delete" })).toBeTruthy();
    expect(text()).not.toMatch(/NaN|\[object Object\]/);
  });

  it("an old or incomplete Sukuk Rate Risk deal still lists and exports", async () => {
    const deal = {
      id: "old-1", calculator_type: "Sukuk Rate Risk", title: "Old risk deal",
      inputs: { face: 1000 }, results: { baseValue: 1084.16 }, created_at: "2026-12-01T10:00:00.000Z",
    };
    renderVault([deal]);
    const exported = await clickVaultExports("Old risk deal");
    const values = exported.pdf.results.map((field) => String(field.value ?? "-"));
    expect(values.join(" ")).not.toMatch(BAD_TEXT);
    expect(within(document.body).getByText("Old risk deal")).toBeTruthy();
  });
});
