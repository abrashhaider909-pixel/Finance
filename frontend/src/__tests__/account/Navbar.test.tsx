/** Navbar reads "who am I" from useAccount (mocked here). */
import { afterEach, describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import { page } from "../helpers/page";
import { MemoryRouter } from "react-router-dom";

const account = vi.hoisted(() => ({
  value: {
    userId: null as string | null,
    email: null as string | null,
    displayName: null as string | null,
  },
}));

vi.mock("../../hooks/useAccount", () => ({
  useAccount: () => ({
    ...account.value,
    emailVerified: true,
    profile: null,
    loading: false,
    error: null,
    refresh: async () => undefined,
  }),
}));

import Navbar from "../../components/Navbar";

function renderNavbar() {
  return render(
    <MemoryRouter>
      <Navbar />
    </MemoryRouter>,
  );
}

afterEach(() => {
  account.value = { userId: null, email: null, displayName: null };
});

describe("Navbar account display", () => {
  it("shows the full name, with the email as the tooltip", () => {
    account.value = { userId: "user-1", email: "person@example.test", displayName: "Amina Khan" };
    renderNavbar();
    const badge = page().getByText("Amina Khan");
    expect(badge.getAttribute("title")).toBe("person@example.test");
    expect(page().getByRole("button", { name: "Logout" })).toBeTruthy();
  });

  it("falls back to the email when there is no name", () => {
    account.value = { userId: "user-1", email: "person@example.test", displayName: "person@example.test" };
    renderNavbar();
    expect(page().getByText("person@example.test")).toBeTruthy();
  });

  it("shows Login and Sign Up when signed out", () => {
    renderNavbar();
    expect(page().getByRole("link", { name: "Login" })).toBeTruthy();
    expect(page().getByRole("link", { name: "Sign Up" })).toBeTruthy();
    expect(page().queryByRole("button", { name: "Logout" })).toBeNull();
  });
});
