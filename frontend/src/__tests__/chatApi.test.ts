import { describe, expect, it, vi } from "vitest";
import { handleNoorGuideChat } from "../../api/chat.js";

function createResponse() {
  return {
    statusCode: 0,
    headers: {} as Record<string, string>,
    output: "",
    setHeader(name: string, value: string) {
      this.headers[name] = value;
    },
    write(chunk: string) {
      this.output += chunk;
    },
    end(chunk = "") {
      this.output += chunk;
    },
  };
}

describe("NoorGuide API handler", () => {
  it("returns a clear configuration error without calling Gemini when the key is missing", async () => {
    const res = createResponse();
    const fetch = vi.fn();

    await handleNoorGuideChat({ method: "POST", body: { messages: [] } }, res, {
      env: {},
      fetch,
    });

    expect(res.statusCode).toBe(503);
    expect(res.output).toContain("GEMINI_API_KEY");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("streams Gemini text as the chatbot's expected SSE format", async () => {
    const res = createResponse();
    const fetch = vi.fn(async (input: URL | RequestInfo, _init?: RequestInit): Promise<Response> => {
      expect(String(input)).toContain("gemini-3.8-flash:streamGenerateContent");
      return new Response(
        'data: {"candidates":[{"content":{"parts":[{"text":"Assalamu alaikum."}]}}]}\n\n',
        { status: 200, headers: { "Content-Type": "text/event-stream" } },
      );
    });

    await handleNoorGuideChat(
      {
        method: "POST",
        body: {
          messages: [{ role: "user", text: "What does Ijara mean?" }],
          currentPath: "/calculators/ijara",
        },
      },
      res,
      { env: { GEMINI_API_KEY: "test-key" }, fetch },
    );

    expect(res.statusCode).toBe(0);
    expect(res.headers["Content-Type"]).toContain("text/event-stream");
    expect(res.output).toContain('"text":"Assalamu alaikum."');
    expect(res.output).toContain("[DONE]");
    expect(fetch).toHaveBeenCalledOnce();
    expect(String(fetch.mock.calls[0][0])).not.toContain("test-key");
  });
});
