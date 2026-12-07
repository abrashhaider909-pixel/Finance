/**
 * GROUP-3 Stage 3: the two new Privacy lines (client names as tags; WhatsApp handling messages people
 * choose to send). The existing legal tests are unchanged.
 */
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import Privacy from "../../pages/Privacy";

const CLIENTS_LINE =
  "Client names you add: if you use the Clients page, the client names you type are saved as tags on your deals, so anyone who can see a deal (for example in your organization) can see its client name; please type names only, never ID numbers or other private details.";
const WHATSAPP_LINE =
  "WhatsApp (Meta) also handles any message you choose to send with \"Send a share link by WhatsApp\"; NoorFinance only opens WhatsApp with the message typed.";

describe("Privacy: the GROUP-3 lines", () => {
  it("both lines are there, in their lists", () => {
    render(<MemoryRouter><Privacy /></MemoryRouter>);
    const items = [...document.querySelectorAll("li")].map((li) => li.textContent);
    expect(items).toContain(CLIENTS_LINE);
    expect(items).toContain(WHATSAPP_LINE);
    const vault = items.findIndex((item) => item?.startsWith("Deals you save to your Vault"));
    expect(items[vault + 1]).toBe(CLIENTS_LINE);
  });

  it("neither line uses the words the legal pages must avoid", () => {
    for (const line of [CLIENTS_LINE, WHATSAPP_LINE]) expect(line).not.toMatch(/guaranteed|certified|shariah[- ]compliant/i);
  });
});
