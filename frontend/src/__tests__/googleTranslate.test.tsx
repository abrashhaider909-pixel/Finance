import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import GoogleTranslate from "../components/GoogleTranslate";

afterEach(() => {
  delete window.__noorGoogleTranslateInit;
});

describe("Google Translate language menu", () => {
  it("shows a selectable language list before Google finishes loading", async () => {
    render(<GoogleTranslate />);
    fireEvent.click(screen.getByRole("button", { name: /english/i }));

    const languageList = await screen.findByRole("listbox", { name: "Available languages" });
    expect(within(languageList).getByRole("option", { name: "Urdu" })).toBeTruthy();
    expect(screen.queryByText(/connecting/i)).toBeNull();
  });

  it("shows Google-provided languages and applies the selected language", async () => {
    const changed = vi.fn();
    window.__noorGoogleTranslateInit = () => {
      const widget = document.getElementById("google_translate_element");
      if (!widget) return;

      const select = document.createElement("select");
      select.className = "goog-te-combo";
      select.add(new Option("Select Language", ""));
      select.add(new Option("Arabic", "ar"));
      select.add(new Option("Spanish", "es"));
      select.addEventListener("change", changed);
      widget.append(select);
    };

    render(<GoogleTranslate />);
    fireEvent.click(screen.getByRole("button", { name: /english/i }));

    const languageList = await screen.findByRole("listbox", { name: "Available languages" });
    const spanish = await within(languageList).findByRole("option", { name: "Spanish" });
    fireEvent.click(spanish);

    await waitFor(() => {
      expect(document.querySelector<HTMLSelectElement>(".goog-te-combo")?.value).toBe("es");
      expect(changed).toHaveBeenCalledOnce();
    });
    expect(screen.getByRole("button", { name: /spanish/i })).toBeTruthy();
  });
});
