import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import HelpChatbot from "../components/HelpChatbot";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("NoorGuide chatbot requests", () => {
  it("sends a serialized JSON chat request and displays the streamed response", async () => {
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit): Promise<Response> =>
        new Response('data: {"text":"Gemini says hello."}\n\ndata: [DONE]\n\n', {
          headers: { "Content-Type": "text/event-stream" },
        }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const { unmount } = render(
      <MemoryRouter initialEntries={["/calculators/ijara"]}>
        <HelpChatbot />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Open NoorGuide assistant" }));
    expect(screen.queryByRole("button", { name: /reset|clear conversation/i })).toBeNull();
    fireEvent.change(screen.getByRole("textbox", { name: "Ask NoorGuide" }), {
      target: { value: "What is Ijara?" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));

    await screen.findByText("Gemini says hello.");
    await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());

    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/chat");
    expect(options?.headers).toEqual({ "Content-Type": "application/json" });
    expect(JSON.parse(String(options?.body))).toEqual({
      messages: [{ role: "user", text: "What is Ijara?" }],
      currentPath: "/calculators/ijara",
    });

    const storageKey = "noorfinance.noorguide.messages";
    await waitFor(() => {
      const saved = window.localStorage.getItem(storageKey);
      expect(saved).not.toBeNull();
      expect(saved).toContain("Gemini says hello.");
    });
    const savedMessages = window.localStorage.getItem(storageKey);
    unmount();
    expect(window.localStorage.getItem(storageKey)).toBe(savedMessages);

    render(
      <MemoryRouter initialEntries={["/calculators/ijara"]}>
        <HelpChatbot />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Open NoorGuide assistant" }));
    expect(screen.getByText("What is Ijara?")).toBeTruthy();
    expect(screen.getByText("Gemini says hello.")).toBeTruthy();
  });
});
