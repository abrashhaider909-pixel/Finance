/** The server email helper (frontend/api/_lib/email.js). fetch is injected, nothing is sent. */
import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_APP_BASE_URL,
  appBaseUrl,
  appUrl,
  escapeHtml,
  licenseEmail,
  missingEmailConfig,
  sendEmail,
} from "../../../api/_lib/email.js";

const ENV = { RESEND_API_KEY: "re_test_secret_value", RESEND_FROM_EMAIL: "Sender <sender@example.test>" };
const MESSAGE = { to: "buyer@example.test", subject: "Hello", html: "<p>Hi</p>", text: "Hi" };

function okFetch(id = "email-1") {
  return vi.fn(async () => new Response(JSON.stringify({ id }), { status: 200 }));
}

describe("escapeHtml", () => {
  it("escapes every HTML special character", () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;");
  });

  it("turns null and undefined into an empty string", () => {
    expect(escapeHtml(null)).toBe("");
    expect(escapeHtml(undefined)).toBe("");
  });
});

describe("appBaseUrl and appUrl", () => {
  it("uses the default when APP_BASE_URL is unset or blank", () => {
    expect(appBaseUrl({})).toBe(DEFAULT_APP_BASE_URL);
    expect(appBaseUrl({ APP_BASE_URL: "   " })).toBe(DEFAULT_APP_BASE_URL);
  });

  it("uses a valid https APP_BASE_URL and drops the trailing slash", () => {
    expect(appBaseUrl({ APP_BASE_URL: "https://app.example.test/" })).toBe("https://app.example.test");
    expect(appUrl("/activate", { APP_BASE_URL: "https://app.example.test/" })).toBe("https://app.example.test/activate");
  });

  it("allows http only for localhost", () => {
    expect(appBaseUrl({ APP_BASE_URL: "http://localhost:5173" })).toBe("http://localhost:5173");
    expect(appBaseUrl({ APP_BASE_URL: "http://app.example.test" })).toBe(DEFAULT_APP_BASE_URL);
  });

  it("falls back for unsafe or malformed values", () => {
    for (const value of [
      "not a url",
      "javascript:alert(1)",
      "https://user:pass@app.example.test",
      "https://app.example.test?x=1",
      "https://app.example.test#frag",
    ]) {
      expect(appBaseUrl({ APP_BASE_URL: value })).toBe(DEFAULT_APP_BASE_URL);
    }
  });

  it("adds a leading slash when the path has none", () => {
    expect(appUrl("activate", {})).toBe(`${DEFAULT_APP_BASE_URL}/activate`);
  });
});

describe("licenseEmail", () => {
  it("escapes plan and key in the HTML and builds the activate link from APP_BASE_URL", () => {
    const email = licenseEmail(
      { plan: "<b>pro</b>", licenseKey: `NF-"<script>"` },
      { APP_BASE_URL: "https://app.example.test" },
    );
    expect(email.html).toContain("&lt;b&gt;pro&lt;/b&gt;");
    expect(email.html).toContain("NF-&quot;&lt;script&gt;&quot;");
    expect(email.html).not.toContain("<script>");
    expect(email.html).toContain('href="https://app.example.test/activate"');
    expect(email.text).toContain("https://app.example.test/activate");
  });

  it("uses the default activate link when APP_BASE_URL is unset", () => {
    expect(licenseEmail({ plan: "pro", licenseKey: "NF-1" }, {}).html).toContain(`${DEFAULT_APP_BASE_URL}/activate`);
  });
});

describe("sendEmail", () => {
  it("lists missing config by name and sends nothing", async () => {
    const fetchImpl = okFetch();
    expect(missingEmailConfig({})).toEqual(["RESEND_API_KEY", "RESEND_FROM_EMAIL"]);
    const result = await sendEmail(MESSAGE, { env: { RESEND_API_KEY: "re_x", RESEND_FROM_EMAIL: " " }, fetchImpl });
    expect(result).toEqual({ ok: false, error: "Email is not configured. Missing: RESEND_FROM_EMAIL." });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("takes the sender only from RESEND_FROM_EMAIL", async () => {
    const fetchImpl = okFetch("abc");
    const result = await sendEmail(MESSAGE, { env: ENV, fetchImpl });
    expect(result).toEqual({ ok: true, id: "abc" });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.resend.com/emails");
    expect(JSON.parse(String(init.body))).toMatchObject({
      from: "Sender <sender@example.test>",
      to: "buyer@example.test",
      subject: "Hello",
    });
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer re_test_secret_value");
  });

  it("rejects a bad recipient without sending", async () => {
    const fetchImpl = okFetch();
    for (const to of ["", "not-an-email", "a@b.test, c@d.test", "a@b.test\nBcc: x@y.test"]) {
      const result = await sendEmail({ ...MESSAGE, to }, { env: ENV, fetchImpl });
      expect(result.ok).toBe(false);
    }
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("rejects a message with no subject or body without sending", async () => {
    const fetchImpl = okFetch();
    expect((await sendEmail({ ...MESSAGE, subject: "" }, { env: ENV, fetchImpl })).ok).toBe(false);
    expect((await sendEmail({ to: MESSAGE.to, subject: "x" }, { env: ENV, fetchImpl })).ok).toBe(false);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("returns the HTTP status on a provider error, never the key or the body", async () => {
    const fetchImpl = vi.fn(async () => new Response("bad key re_test_secret_value", { status: 403 }));
    const result = await sendEmail(MESSAGE, { env: ENV, fetchImpl });
    expect(result).toEqual({ ok: false, error: "Email provider rejected the request (HTTP 403)." });
  });

  it("returns a safe error when the network fails", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error("connect failed re_test_secret_value");
    });
    const result = await sendEmail(MESSAGE, { env: ENV, fetchImpl });
    expect(result).toEqual({ ok: false, error: "Email provider could not be reached." });
  });

  it("never writes to the console", async () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((name) =>
      vi.spyOn(console, name).mockImplementation(() => undefined),
    );
    await sendEmail(MESSAGE, { env: ENV, fetchImpl: okFetch() });
    await sendEmail(MESSAGE, { env: {}, fetchImpl: okFetch() });
    await sendEmail(MESSAGE, { env: ENV, fetchImpl: vi.fn(async () => new Response("", { status: 500 })) });
    for (const spy of spies) {
      expect(spy).not.toHaveBeenCalled();
      spy.mockRestore();
    }
  });
});
