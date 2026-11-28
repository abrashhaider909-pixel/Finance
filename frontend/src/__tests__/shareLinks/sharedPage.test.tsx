/**
 * The public shared page (/shared#t=…) and the old-link page (/share/:token),
 * Phase 118. Supabase, the signed-in state and useVault are mocked for this file only.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, render } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { page } from "../helpers/page";

type Result = { data: unknown; error: unknown };

const db = vi.hoisted(() => ({
  rpcCalls: [] as Array<{ fn: string; args: Record<string, unknown> }>,
  open: (() => ({ data: [], error: null })) as () => Result | Promise<Result>,
  tables: [] as string[],
  vaultCalls: 0,
}));

vi.mock("../../lib/supabaseClient", () => {
  function query(table: string) {
    db.tables.push(table);
    const builder: Record<string, unknown> = {};
    for (const step of ["select", "eq", "is", "gt", "order", "in", "range"]) builder[step] = () => builder;
    builder.maybeSingle = async () => ({ data: null, error: null });
    builder.then = (resolve: (value: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(resolve);
    return builder;
  }
  return {
    getSupabaseConfigurationError: () => null,
    updateRememberSession: () => false,
    getRememberSession: () => false,
    supabase: {
      rpc: async (fn: string, args: Record<string, unknown>) => {
        db.rpcCalls.push({ fn, args });
        return fn === "open_share_link" ? db.open() : { data: null, error: null };
      },
      from: (table: string) => query(table),
    },
  };
});

// A visitor who is not signed in.
vi.mock("../../context/AuthContext", () => ({
  AuthProvider: ({ children }: { children: unknown }) => children,
  useAuth: () => ({ user: null, session: null, loading: false, aalChecking: false, mfaRequired: false }),
}));

vi.mock("../../hooks/useAccount", () => ({
  useAccount: () => ({ userId: null, email: null, displayName: null, emailVerified: false, profile: null, loading: false, error: null, refresh: async () => undefined }),
}));

// Counts every useVault() call: the shared page must never make one.
vi.mock("../../features/phase18/hooks/useVault", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../features/phase18/hooks/useVault")>();
  return {
    ...actual,
    useVault: (...args: Parameters<typeof actual.useVault>) => {
      db.vaultCalls += 1;
      return actual.useVault(...args);
    },
  };
});

import SharedLinkPage from "../../features/phase18/pages/SharedLinkPage";
import OldShareLinkPage, { OLD_LINK_MESSAGE } from "../../features/phase18/pages/OldShareLinkPage";
import App from "../../App";
import { LINK_NOT_AVAILABLE } from "../../lib/shareLinks";

const TOKEN = "0123456789abcdef".repeat(4);

const MURABAHA_ROW = {
  calculator_type: "Murabaha",
  title: "General financing example",
  inputs: { assetCost: 100000, profitRate: 10, tenureMonths: 12, downPayment: 0 },
  results: {
    totalPayable: 110000, monthlyInstallment: 9166.67, profitAmount: 10000, profitRatio: 10,
    amortizationSchedule: [{ month: 1, payment: 9166.67, profit: 833.33, principal: 8333.34, balance: 91666.66 }],
  },
  shared_at: "2026-11-28T10:00:00Z",
  expires_at: "2026-12-05T10:00:00Z",
};

function Where() {
  const location = useLocation();
  return <output data-testid="where">{location.pathname + location.hash}</output>;
}

function showShared(hash: string) {
  return render(
    <MemoryRouter initialEntries={[{ pathname: "/shared", hash }]}>
      <Routes>
        <Route path="/shared" element={<><SharedLinkPage /><Where /></>} />
      </Routes>
    </MemoryRouter>,
  );
}

async function settle() {
  await act(async () => undefined);
  await act(async () => undefined);
}

afterEach(() => {
  db.rpcCalls.length = 0;
  db.tables.length = 0;
  db.vaultCalls = 0;
  db.open = () => ({ data: [], error: null });
  document.head.querySelectorAll('meta[name="robots"]').forEach((meta) => meta.remove());
});

describe("the shared page", () => {
  it("shows the snapshot to a signed-out visitor, with the banner, and keeps the token in the address bar", async () => {
    db.open = () => ({ data: [MURABAHA_ROW], error: null });
    showShared(`#t=${TOKEN}`);
    expect(await page().findByRole("heading", { level: 1, name: "General financing example" })).toBeTruthy();
    const banner = page().getByRole("note");
    expect(banner.textContent).toBe(
      `Read-only snapshot shared on ${new Date(MURABAHA_ROW.shared_at).toLocaleDateString()}. `
      + `Expires ${new Date(MURABAHA_ROW.expires_at).toLocaleDateString()}. Figures are illustrative.`,
    );
    expect(page().getByText("Murabaha")).toBeTruthy();
    expect(db.rpcCalls).toEqual([{ fn: "open_share_link", args: { p_token: TOKEN } }]);
    expect(page().getByTestId("where").textContent).toBe(`/shared#t=${TOKEN}`);
  });

  it("uses the calculator's report builder when there is one", async () => {
    db.open = () => ({ data: [MURABAHA_ROW], error: null });
    showShared(`#t=${TOKEN}`);
    await page().findByRole("heading", { level: 1, name: "General financing example" });
    expect(page().getByRole("heading", { name: "Inputs" })).toBeTruthy();
    expect(page().getByRole("heading", { name: "Results" })).toBeTruthy();
    // The builder's own labels and formats, not the raw keys.
    expect(page().queryByText("assetCost")).toBeNull();
    expect(page().getByText("100,000.00")).toBeTruthy();
    expect(page().getByText("110,000.00")).toBeTruthy();
    expect(page().getByText("12 months")).toBeTruthy();
    expect(page().getAllByRole("row")).toHaveLength(2);
  });

  it("falls back to a plain key / value view for a calculator without a report builder", async () => {
    db.open = () => ({
      data: [{ ...MURABAHA_ROW, calculator_type: "Bond", inputs: { face: 1000 }, results: { price: 950 } }], error: null,
    });
    showShared(`#t=${TOKEN}`);
    await page().findByRole("heading", { level: 1, name: "General financing example" });
    expect(page().getByText("face")).toBeTruthy();
    expect(page().getByText("1000")).toBeTruthy();
    expect(page().getByText("price")).toBeTruthy();
    expect(page().getByText("950")).toBeTruthy();
  });

  it("shows Bond & Sukuk cashflows as a small table, not raw JSON, and keeps the other result rows", async () => {
    db.open = () => ({
      data: [{
        ...MURABAHA_ROW,
        calculator_type: "Bond & Sukuk",
        inputs: { face: 1000 },
        results: {
          price: 950,
          cashflows: [
            { date: "2027-01-01T00:00:00.000Z", rental: 50, principal: 100, total: 150, balance: 900 },
            { date: "2027-02-01T00:00:00.000Z", rental: 45, principal: 100, total: 145, balance: 800 },
          ],
        },
      }],
      error: null,
    });
    showShared(`#t=${TOKEN}`);
    await page().findByRole("heading", { level: 1, name: "General financing example" });
    const shown = document.querySelector(".standard-page")?.textContent ?? "";
    expect(shown).not.toContain("[{");
    expect(shown).not.toContain('"rental"');
    // The other result row is unchanged.
    expect(page().getByText("price")).toBeTruthy();
    expect(page().getByText("950")).toBeTruthy();
    expect(page().getByRole("heading", { name: "Cashflows" })).toBeTruthy();
    const headers = page().getAllByRole("columnheader").map((cell) => cell.textContent);
    expect(headers).toEqual(["Date", "Total", "Rental", "Balance", "Principal"]);
    const rows = page().getAllByRole("row");
    expect(rows).toHaveLength(3);
    expect(Array.from(rows[1].querySelectorAll("td")).map((cell) => cell.textContent).slice(1)).toEqual(
      ["150.00", "50.00", "900.00", "100.00"],
    );
  });

  it("shows nothing it was not meant to, even if the server sent more", async () => {
    db.open = () => ({
      data: [{ ...MURABAHA_ROW, created_by: "user-secret", email: "owner@secret.test", organization_id: "org-secret", tags: ["tag-secret"], deal_id: "deal-secret" }],
      error: null,
    });
    showShared(`#t=${TOKEN}`);
    await page().findByRole("heading", { level: 1, name: "General financing example" });
    const shown = document.querySelector(".standard-page")?.textContent ?? "";
    expect(shown).not.toMatch(/secret/);
    // The token stays in the address bar only; the page itself never prints it.
    expect(shown).not.toContain(TOKEN);
  });

  it("every failure shows the identical message", async () => {
    const cases: Array<{ hash: string; open?: () => Result | Promise<Result> }> = [
      { hash: "" },
      { hash: "#t=" },
      { hash: "#t=not-a-token" },
      { hash: `#token=${TOKEN}` },
      { hash: `#t=${TOKEN}`, open: () => ({ data: [], error: null }) },
      { hash: `#t=${TOKEN}`, open: () => ({ data: null, error: { code: "42501", message: "denied" } }) },
      { hash: `#t=${TOKEN}`, open: () => Promise.reject(new Error("offline")) },
      { hash: `#t=${TOKEN}`, open: () => ({ data: [{ title: "half a row" }], error: null }) },
    ];
    const texts: string[] = [];
    for (const item of cases) {
      if (item.open) db.open = item.open;
      const view = showShared(item.hash);
      await settle();
      expect(page().getByRole("heading", { level: 1 }).textContent).toBe(LINK_NOT_AVAILABLE);
      texts.push(document.querySelector(".standard-page")?.textContent ?? "");
      view.unmount();
    }
    expect(new Set(texts)).toEqual(new Set([LINK_NOT_AVAILABLE]));
  });

  it("never uses the Vault or reads any table, and asks search engines not to index it", async () => {
    db.open = () => ({ data: [MURABAHA_ROW], error: null });
    const view = showShared(`#t=${TOKEN}`);
    await page().findByRole("heading", { level: 1, name: "General financing example" });
    expect(db.vaultCalls).toBe(0);
    expect(db.tables).toEqual([]);
    expect(document.head.querySelector('meta[name="robots"]')?.getAttribute("content")).toBe("noindex");
    view.unmount();
    expect(document.head.querySelector('meta[name="robots"]')).toBeNull();
  });

  it("works inside the real app for a signed-out visitor (no sign-in, MFA or licence step)", async () => {
    db.open = () => ({ data: [MURABAHA_ROW], error: null });
    window.history.pushState({}, "", `/shared#t=${TOKEN}`);
    render(<App />);
    expect(await page().findByRole("heading", { level: 1, name: "General financing example" })).toBeTruthy();
    expect(page().queryByRole("heading", { name: /sign in|log in/i })).toBeNull();
    expect(db.tables).not.toContain("vault_deals");
    expect(window.location.hash).toBe(`#t=${TOKEN}`);
    window.history.pushState({}, "", "/");
  });
});

describe("the old /share/:token page", () => {
  it("shows a static notice and reads nothing", async () => {
    render(
      <MemoryRouter initialEntries={["/share/11111111-2222-3333-4444-555555555555"]}>
        <Routes>
          <Route path="/share/:token" element={<OldShareLinkPage />} />
        </Routes>
      </MemoryRouter>,
    );
    await settle();
    expect(page().getByRole("heading", { level: 1 }).textContent).toBe(OLD_LINK_MESSAGE);
    expect(OLD_LINK_MESSAGE).toBe("This old link format no longer works. Ask the sender for a new link.");
    expect(db.rpcCalls).toEqual([]);
    expect(db.tables).toEqual([]);
    expect(db.vaultCalls).toBe(0);
  });

  it("is what the real app shows at an old link", async () => {
    window.history.pushState({}, "", "/share/old-token");
    render(<App />);
    expect(await page().findByRole("heading", { level: 1, name: OLD_LINK_MESSAGE })).toBeTruthy();
    expect(db.rpcCalls).toEqual([]);
    window.history.pushState({}, "", "/");
  });
});
