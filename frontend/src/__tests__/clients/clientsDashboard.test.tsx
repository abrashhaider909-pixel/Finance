/**
 * CLIENTS-1: the Clients card on the real Dashboard, right after the PDF branding card, and the
 * /clients route in the real App (Pro from setup.ts). The rest of the Dashboard is unchanged.
 */
import { render, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import App from "../../App";
import { CLIENTS_TEXT as T } from "../../lib/clients";
import Dashboard from "../../pages/Dashboard";
import { page } from "../helpers/page";

describe("Dashboard and route", () => {
  it("the card comes right after the PDF branding card and links to /clients", () => {
    render(<MemoryRouter><Dashboard /></MemoryRouter>);
    const branding = page().getByRole("heading", { level: 2, name: "PDF branding" }).closest("section")!;
    const clients = page().getByRole("heading", { level: 2, name: T.card.title }).closest("section")!;
    expect(branding.nextElementSibling).toBe(clients);
    expect(page().getByRole("link", { name: T.card.link }).getAttribute("href")).toBe("/clients");
    expect(document.body.textContent).toContain(T.card.body);
    expect(document.querySelector(".rate-alerts")).toBeTruthy();
  });

  it("the real App serves /clients", async () => {
    window.history.pushState({}, "", "/clients");
    render(<App />);
    await waitFor(() => expect(page().getByRole("heading", { level: 1, name: T.title })).toBeTruthy(), { timeout: 10000 });
    window.history.pushState({}, "", "/");
  });
});
