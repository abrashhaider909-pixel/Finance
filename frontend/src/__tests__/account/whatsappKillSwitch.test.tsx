/**
 * GROUP-3 Stage 2: the kill switch. With WHATSAPP_ON false the card renders nothing; the Dashboard is
 * otherwise there. The switch is mocked here only.
 */
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../lib/whatsappSwitch", () => ({ WHATSAPP_ON: false }));

import WhatsAppShareCard from "../../components/WhatsAppShareCard";
import { WHATSAPP_TEXT as T } from "../../lib/whatsappShare";
import Dashboard from "../../pages/Dashboard";
import { page } from "../helpers/page";

describe("kill switch off", () => {
  it("the card renders nothing", () => {
    const { container } = render(<MemoryRouter><WhatsAppShareCard /></MemoryRouter>);
    expect(container.innerHTML).toBe("");
  });

  it("the Dashboard has no WhatsApp card and keeps the Clients card", () => {
    render(<MemoryRouter><Dashboard /></MemoryRouter>);
    expect(page().queryByRole("heading", { name: T.heading })).toBeNull();
    expect(page().getByRole("heading", { name: "Clients" })).toBeTruthy();
  });
});
