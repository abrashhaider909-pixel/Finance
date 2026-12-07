/**
 * BR-1: the kill switch. With BRANDING_FEATURE_ON false, stored branding is ignored (every PDF is
 * plain, byte for byte), the Dashboard card is hidden and /account/branding goes to /dashboard.
 * The switch is mocked here only.
 */
import { createHash } from "node:crypto";
import { render, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../../lib/brandingSwitch", () => ({ BRANDING_FEATURE_ON: false }));

import BrandingCard from "../../components/BrandingCard";
import { BRANDING_PATH, brandReport, readBranding, reportForDownload } from "../../lib/branding";
import { buildReport, type ReportData } from "../../lib/pdfReport";
import Dashboard from "../../pages/Dashboard";
import BrandingSettingsRoute from "../../pages/BrandingSettings";
import { page } from "../helpers/page";
import { GENERATED, PLAIN_HASHES, PLAIN_REPORTS, SAMPLE_LOGO, SAMPLE_SETTINGS, storeSample } from "../branding/sampleBranding";

async function hash(data: ReportData): Promise<string> {
  const pdf = await buildReport({ ...data, generatedAt: GENERATED });
  pdf.setCreationDate(GENERATED);
  pdf.setFileId("00000000000000000000000000000000");
  return createHash("sha256").update(pdf.output(), "latin1").digest("hex");
}

afterEach(() => window.localStorage.clear());

describe("kill switch off", () => {
  it("stored branding is ignored: the same report object and the pinned plain bytes for every report", async () => {
    storeSample();
    expect(readBranding()).toBeNull();
    for (const [name, data] of PLAIN_REPORTS) {
      expect(reportForDownload(data)).toBe(data);
      expect(brandReport(data, { settings: SAMPLE_SETTINGS, logo: SAMPLE_LOGO })).toBe(data);
      expect(await hash(reportForDownload(data))).toBe(PLAIN_HASHES[name]);
    }
  });

  it("the Dashboard card is hidden", () => {
    const { container } = render(<MemoryRouter><BrandingCard /></MemoryRouter>);
    expect(container.innerHTML).toBe("");
    render(<MemoryRouter><Dashboard /></MemoryRouter>);
    expect(page().queryByRole("link", { name: "Set up PDF branding" })).toBeNull();
    expect(page().queryByRole("heading", { name: "PDF branding" })).toBeNull();
  });

  it("/account/branding goes to /dashboard", async () => {
    render(
      <MemoryRouter initialEntries={[BRANDING_PATH]}>
        <Routes>
          <Route path={BRANDING_PATH} element={<BrandingSettingsRoute />} />
          <Route path="/dashboard" element={<p>DASHBOARD MARKER</p>} />
        </Routes>
      </MemoryRouter>,
    );
    await waitFor(() => expect(document.body.textContent).toContain("DASHBOARD MARKER"));
    expect(page().queryByRole("heading", { name: "PDF branding" })).toBeNull();
  });
});
