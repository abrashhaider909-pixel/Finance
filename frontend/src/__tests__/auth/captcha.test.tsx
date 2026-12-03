/**
 * Phase 113: Turnstile bot check, friendly abuse-protection errors and the 30 second
 * cooldown on Login, Signup (and its resend button) and ForgotPassword.
 * useAuth is mocked, and a fake window.turnstile stands in for Cloudflare, so the real
 * Turnstile script is never loaded.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";
import { page } from "../helpers/page";
import type { TurnstileApi, TurnstileRenderOptions } from "../../lib/turnstile";

const auth = vi.hoisted(() => ({
  value: {} as Record<string, unknown>,
  calls: [] as Array<{ method: string; args: unknown[] }>,
}));

function fresh(overrides: Record<string, unknown> = {}) {
  const record = (method: string, result: () => Promise<unknown> = async () => undefined) =>
    async (...args: unknown[]) => {
      auth.calls.push({ method, args });
      return result();
    };
  auth.value = {
    user: null,
    session: null,
    loading: false,
    authError: null,
    configurationError: null,
    signIn: record("signIn"),
    signUp: record("signUp", async () => false),
    resendConfirmation: record("resendConfirmation"),
    requestPasswordReset: record("requestPasswordReset"),
    ...overrides,
  };
}
fresh();

vi.mock("../../context/AuthContext", () => ({
  AuthProvider: ({ children }: { children: ReactNode }) => children,
  useAuth: () => auth.value,
}));

import Login from "../../pages/Login";
import Signup from "../../pages/Signup";
import ForgotPassword, { RESET_REQUESTED_NOTICE } from "../../pages/ForgotPassword";
import { CAPTCHA_FAILED, TOO_MANY_ATTEMPTS, authErrorKind, friendlyAuthError } from "../../lib/authErrors";
import { TURNSTILE_LOAD_FAILED, TURNSTILE_SCRIPT_URL } from "../../lib/turnstile";

const TOKEN = "turnstile-token-must-stay-private";
const SITE_KEY = "1x00000000000000000000AA"; // Cloudflare's public always-pass test key

/** Stands in for window.turnstile and records what the widget asks of it. */
function installFakeTurnstile() {
  const fake = {
    widgets: [] as TurnstileRenderOptions[],
    resets: 0,
    removes: 0,
    render: (_container: HTMLElement, options: TurnstileRenderOptions) => {
      fake.widgets.push(options);
      return `widget-${fake.widgets.length}`;
    },
    reset: () => {
      fake.resets += 1;
    },
    remove: () => {
      fake.removes += 1;
    },
  };
  window.turnstile = fake as TurnstileApi;
  return fake;
}

function enableCaptcha() {
  vi.stubEnv("VITE_TURNSTILE_SITE_KEY", SITE_KEY);
  return installFakeTurnstile();
}

/** Lets the widget's script-load promise settle and render. */
async function settle() {
  await act(async () => {
    await Promise.resolve();
  });
}

async function solve(fake: ReturnType<typeof installFakeTurnstile>, token = TOKEN) {
  await act(async () => {
    fake.widgets[fake.widgets.length - 1].callback(token);
  });
}

function show(element: ReactNode) {
  return render(<MemoryRouter>{element}</MemoryRouter>);
}

function type(label: string | RegExp, value: string) {
  fireEvent.change(page().getByLabelText(label), { target: { value } });
}

function button(name: string) {
  return page().getByRole("button", { name }) as HTMLButtonElement;
}

async function click(name: string) {
  await act(async () => {
    fireEvent.click(button(name));
  });
}

function fillLogin() {
  type("Email", "person@example.test");
  type("Password", "12345678");
}

function fillSignup() {
  type("Email", "person@example.test");
  type(/^Password/, "12345678");
  type("Confirm Password", "12345678");
}

function turnstileScripts() {
  return Array.from(document.querySelectorAll("script")).filter((script) => script.src === TURNSTILE_SCRIPT_URL);
}

function rejectWith(error: unknown) {
  return async () => {
    throw error;
  };
}

const IP_LIMIT = Object.assign(new Error("Request rate limit reached"), { status: 429, code: "over_request_rate_limit" });
const EMAIL_LIMIT = Object.assign(new Error("Email rate limit exceeded"), { status: 429, code: "over_email_send_rate_limit" });
const CAPTCHA_REJECTED = Object.assign(new Error("captcha protection: request disallowed (timeout-or-duplicate)"), {
  status: 400,
  code: "captcha_failed",
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  delete window.turnstile;
  turnstileScripts().forEach((script) => script.remove());
  fresh();
  auth.calls = [];
});

describe("without VITE_TURNSTILE_SITE_KEY", () => {
  it("draws no widget, loads no script and blocks nothing on any page", async () => {
    vi.stubEnv("VITE_TURNSTILE_SITE_KEY", "");
    for (const [element, name] of [[<Login />, "Sign In"], [<Signup />, "Create Account"], [<ForgotPassword />, "Send Reset Link"]] as const) {
      const view = show(element);
      await settle();
      expect(document.querySelector(".turnstile-widget")).toBeNull();
      expect(button(name).disabled).toBe(false);
      view.unmount();
    }
    expect(turnstileScripts()).toHaveLength(0);
  });

  it("calls signIn with exactly today's arguments", async () => {
    show(<Login />);
    fillLogin();
    await click("Sign In");
    expect(auth.calls).toEqual([{ method: "signIn", args: ["person@example.test", "12345678", false] }]);
    expect(auth.calls[0].args).toHaveLength(3);
  });
});

describe("Login with a site key", () => {
  it("keeps Sign In disabled until the check passes, then sends the token", async () => {
    const fake = enableCaptcha();
    show(<Login />);
    await settle();
    expect(fake.widgets[0].sitekey).toBe(SITE_KEY);
    fillLogin();
    expect(button("Sign In").disabled).toBe(true);
    await solve(fake);
    expect(button("Sign In").disabled).toBe(false);
    await click("Sign In");
    expect(auth.calls).toEqual([{ method: "signIn", args: ["person@example.test", "12345678", false, TOKEN] }]);
  });

  it("resets the check after a successful attempt", async () => {
    const fake = enableCaptcha();
    show(<Login />);
    await settle();
    fillLogin();
    await solve(fake);
    await click("Sign In");
    expect(fake.resets).toBe(1);
    expect(button("Sign In").disabled).toBe(true);
  });

  it("resets the check after a failed attempt and keeps other messages as they were", async () => {
    const fake = enableCaptcha();
    fresh({ signIn: rejectWith(new Error("Invalid login credentials")) });
    show(<Login />);
    await settle();
    fillLogin();
    await solve(fake);
    await click("Sign In");
    expect(fake.resets).toBe(1);
    expect(page().getByRole("alert").textContent).toBe("Invalid login credentials");
    expect(button("Sign In").disabled).toBe(true);
    await solve(fake, "second-token");
    expect(button("Sign In").disabled).toBe(false);
  });

  it("shows the security-check message when Supabase rejects the token", async () => {
    const fake = enableCaptcha();
    fresh({ signIn: rejectWith(CAPTCHA_REJECTED) });
    show(<Login />);
    await settle();
    fillLogin();
    await solve(fake);
    await click("Sign In");
    expect(page().getByRole("alert").textContent).toBe(CAPTCHA_FAILED);
  });

  it("shows the security-check message and blocks when the widget itself fails", async () => {
    const fake = enableCaptcha();
    show(<Login />);
    await settle();
    fillLogin();
    await solve(fake);
    await act(async () => {
      expect(fake.widgets[0]["error-callback"]()).toBe(true);
    });
    expect(page().getByRole("alert").textContent).toBe(CAPTCHA_FAILED);
    expect(button("Sign In").disabled).toBe(true);
    await solve(fake, "retried-token");
    expect(page().queryByRole("alert")).toBeNull();
    expect(button("Sign In").disabled).toBe(false);
  });

  it("blocks again when the token expires", async () => {
    const fake = enableCaptcha();
    show(<Login />);
    await settle();
    fillLogin();
    await solve(fake);
    await act(async () => fake.widgets[0]["expired-callback"]());
    expect(button("Sign In").disabled).toBe(true);
  });

  it("shows the load message and keeps Sign In disabled when the script cannot load", async () => {
    vi.stubEnv("VITE_TURNSTILE_SITE_KEY", SITE_KEY);
    show(<Login />);
    fillLogin();
    const [script] = turnstileScripts();
    expect(script).toBeTruthy();
    await act(async () => {
      script.dispatchEvent(new Event("error"));
    });
    expect(page().getByRole("alert").textContent).toBe(TURNSTILE_LOAD_FAILED);
    expect(button("Sign In").disabled).toBe(true);
    expect(auth.calls).toEqual([]);
  });

  it("removes the widget when the page closes", async () => {
    const fake = enableCaptcha();
    const view = show(<Login />);
    await settle();
    view.unmount();
    expect(fake.removes).toBe(1);
  });

  it("never shows, stores or logs the token", async () => {
    const fake = enableCaptcha();
    const logged: unknown[] = [];
    for (const method of ["log", "info", "warn", "error", "debug"] as const) {
      vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
        logged.push(...args);
      });
    }
    fresh({ signIn: rejectWith(new Error("Invalid login credentials")) });
    show(<Login />);
    await settle();
    fillLogin();
    await solve(fake);
    await click("Sign In");
    expect(document.documentElement.outerHTML).not.toContain(TOKEN);
    expect(JSON.stringify({ ...window.localStorage })).not.toContain(TOKEN);
    expect(JSON.stringify({ ...window.sessionStorage })).not.toContain(TOKEN);
    expect(JSON.stringify(logged.map(String))).not.toContain(TOKEN);
  });
});

describe("rate limits", () => {
  it("shows the friendly message and pauses Sign In for 30 seconds", async () => {
    vi.useFakeTimers();
    fresh({ signIn: rejectWith(IP_LIMIT) });
    show(<Login />);
    fillLogin();
    await click("Sign In");
    expect(page().getByRole("alert").textContent).toBe(TOO_MANY_ATTEMPTS);
    expect(button("Sign In").disabled).toBe(true);
    await act(async () => {
      vi.advanceTimersByTime(29_000);
    });
    expect(button("Sign In").disabled).toBe(true);
    await act(async () => {
      vi.advanceTimersByTime(1_000);
    });
    expect(button("Sign In").disabled).toBe(false);
  });

  it("pauses both sign-up buttons after a rate-limited resend", async () => {
    vi.useFakeTimers();
    fresh({ resendConfirmation: rejectWith(IP_LIMIT) });
    show(<Signup />);
    fillSignup();
    await click("Create Account");
    await act(async () => {
      vi.advanceTimersByTime(60_000);
    });
    await click("Resend confirmation email");
    expect(page().getByRole("alert").textContent).toBe(TOO_MANY_ATTEMPTS);
    expect(button("Resend confirmation email").disabled).toBe(true);
    expect(button("Create Account").disabled).toBe(true);
    await act(async () => {
      vi.advanceTimersByTime(30_000);
    });
    expect(button("Create Account").disabled).toBe(false);
    expect(button("Resend confirmation email").disabled).toBe(true);
    await act(async () => {
      vi.advanceTimersByTime(30_000);
    });
    expect(button("Resend confirmation email").disabled).toBe(false);
  });
});

describe("Signup with a site key", () => {
  it("sends a fresh token for sign-up and for resend, resetting after each", async () => {
    vi.useFakeTimers();
    const fake = enableCaptcha();
    show(<Signup />);
    await settle();
    fillSignup();
    expect(button("Create Account").disabled).toBe(true);
    await solve(fake, "token-1");
    await click("Create Account");
    expect(fake.resets).toBe(1);
    expect(button("Resend confirmation email").disabled).toBe(true);
    await solve(fake, "token-2");
    // Phase 135: the first resend waits 60 seconds after sign-up.
    await act(async () => {
      vi.advanceTimersByTime(60_000);
    });
    await click("Resend confirmation email");
    expect(fake.resets).toBe(2);
    expect(auth.calls).toEqual([
      { method: "signUp", args: ["person@example.test", "12345678", "token-1"] },
      { method: "resendConfirmation", args: ["person@example.test", "token-2"] },
    ]);
  });

  it("does not use up the token when the password rules fail", async () => {
    const fake = enableCaptcha();
    show(<Signup />);
    await settle();
    type("Email", "person@example.test");
    type(/^Password/, "short");
    type("Confirm Password", "short");
    await solve(fake);
    await click("Create Account");
    expect(auth.calls).toEqual([]);
    expect(fake.resets).toBe(0);
    expect(button("Create Account").disabled).toBe(false);
  });
});

describe("ForgotPassword with a site key", () => {
  async function requestReset(fake: ReturnType<typeof installFakeTurnstile>) {
    show(<ForgotPassword />);
    await settle();
    type("Email", "person@example.test");
    expect(button("Send Reset Link").disabled).toBe(true);
    await solve(fake);
    await click("Send Reset Link");
  }

  it("sends the token and resets the check", async () => {
    const fake = enableCaptcha();
    await requestReset(fake);
    expect(auth.calls).toEqual([{ method: "requestPasswordReset", args: ["person@example.test", TOKEN] }]);
    expect(fake.resets).toBe(1);
    expect(page().getByRole("status").textContent).toBe(RESET_REQUESTED_NOTICE);
  });

  it("shows the security-check message when the token is rejected", async () => {
    const fake = enableCaptcha();
    fresh({ requestPasswordReset: rejectWith(CAPTCHA_REJECTED) });
    await requestReset(fake);
    expect(page().getByRole("alert").textContent).toBe(CAPTCHA_FAILED);
    expect(page().queryByText(RESET_REQUESTED_NOTICE)).toBeNull();
  });

  it("shows the friendly message for the per-IP request limit", async () => {
    const fake = enableCaptcha();
    fresh({ requestPasswordReset: rejectWith(IP_LIMIT) });
    await requestReset(fake);
    expect(page().getByRole("alert").textContent).toBe(TOO_MANY_ATTEMPTS);
  });

  it("hides email-sending limits behind the neutral notice, since they can reveal an account", async () => {
    const fake = enableCaptcha();
    fresh({ requestPasswordReset: rejectWith(EMAIL_LIMIT) });
    await requestReset(fake);
    expect(page().queryByRole("alert")).toBeNull();
    expect(page().getByRole("status").textContent).toBe(RESET_REQUESTED_NOTICE);
  });
});

describe("authErrorKind", () => {
  it("recognises Supabase's codes, status and messages", () => {
    expect(authErrorKind(CAPTCHA_REJECTED)).toBe("captcha");
    expect(authErrorKind(IP_LIMIT)).toBe("rate-limit");
    expect(authErrorKind(EMAIL_LIMIT)).toBe("email-rate-limit");
    expect(authErrorKind({ status: 429, message: "Too Many Requests" })).toBe("rate-limit");
    expect(authErrorKind(new Error("Email rate limit exceeded"))).toBe("email-rate-limit");
    expect(authErrorKind(new Error("Invalid login credentials"))).toBeNull();
    expect(authErrorKind(null)).toBeNull();
  });

  it("leaves other messages unchanged", () => {
    expect(friendlyAuthError(new Error("User already registered"), "fallback")).toEqual({
      message: "User already registered",
      cooldown: false,
    });
    expect(friendlyAuthError("not an error", "fallback")).toEqual({ message: "fallback", cooldown: false });
  });
});
