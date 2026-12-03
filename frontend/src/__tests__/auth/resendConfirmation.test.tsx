/** Phase 135: "Resend confirmation email" on Signup and Login. useAuth is mocked: no email is sent. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const auth = vi.hoisted(() => ({ signUp: vi.fn(), signIn: vi.fn(), resendConfirmation: vi.fn() }));
vi.mock("../../context/AuthContext", () => ({
  useAuth: () => ({ user: null, session: null, loading: false, authError: null, configurationError: null, ...auth }),
}));

import Login, { EMAIL_NOT_CONFIRMED } from "../../pages/Login";
import Signup, { SIGNUP_CHECK_EMAIL } from "../../pages/Signup";
import { RESEND_DONE, RESEND_FAILED, RESEND_LIMIT, RESEND_OFFLINE, RESEND_WAIT } from "../../components/ResendConfirmation";
import { CAPTCHA_FAILED, TOO_MANY_ATTEMPTS } from "../../lib/authErrors";

const EMAIL = "person@example.test";
const failure = (message: string, extra: object) => Object.assign(new Error(message), extra);
const NOT_CONFIRMED = failure("Email not confirmed", { status: 400, code: "email_not_confirmed" });
// These three happen only when Supabase really has an email to send.
const PERSON_LIMIT = failure("For security purposes, you can only request this after 42 seconds.", { status: 429, code: "over_email_send_rate_limit" });
const SEND_FAILED = failure("Error sending confirmation email", { status: 500, code: "unexpected_failure" });
const NOT_ALLOWED = failure("Email address not authorized", { status: 400, code: "email_address_not_authorized" });
// These do not depend on the account.
const IP_LIMIT = failure("Request rate limit reached", { status: 429, code: "over_request_rate_limit" });
const OFFLINE = failure("Failed to fetch", { name: "AuthRetryableFetchError", status: 0 });
const CAPTCHA = failure("captcha protection: request disallowed", { status: 400, code: "captcha_failed" });

const resend = () => screen.queryByRole<HTMLButtonElement>("button", { name: "Resend confirmation email" });
const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const click = (element: HTMLElement) => act(async () => void fireEvent.click(element));
const wait = (ms: number) => act(async () => void vi.advanceTimersByTime(ms));

async function signUp() {
  render(<MemoryRouter><Signup /></MemoryRouter>);
  expect(resend()).toBeNull();
  type("Email", ` ${EMAIL} `);
  type(/^Password/, "12345678");
  type("Confirm Password", "12345678");
  await click(screen.getByRole("button", { name: "Create Account" }));
}

async function signIn() {
  render(<MemoryRouter><Login /></MemoryRouter>);
  type("Email", EMAIL);
  type("Password", "12345678");
  await click(screen.getByRole("button", { name: "Sign In" }));
}

beforeEach(() => {
  vi.useFakeTimers();
  auth.signUp.mockReset().mockResolvedValue(false);
  auth.signIn.mockReset().mockRejectedValue(NOT_CONFIRMED);
  auth.resendConfirmation.mockReset().mockResolvedValue(undefined);
});
afterEach(() => vi.useRealTimers());

describe("after signing up", () => {
  it("says what to do, without claiming that an account was created", async () => {
    await signUp();
    expect(screen.getByRole("status").textContent).toBe(SIGNUP_CHECK_EMAIL);
    for (const phrase of ["inbox", "spam", "few minutes", "button below"]) expect(SIGNUP_CHECK_EMAIL).toContain(phrase);
    expect(document.body.textContent).not.toMatch(/account created|already registered/i);
  });

  it("the button waits 60 seconds after sign-up, and again after each email", async () => {
    await signUp();
    for (let sent = 0; sent < 2; sent += 1) {
      expect(screen.getByText(RESEND_WAIT)).toBeTruthy();
      await wait(59_999);
      expect(resend()!.disabled).toBe(true);
      await wait(1);
      expect(resend()!.disabled).toBe(false);
      expect(screen.queryByText(RESEND_WAIT)).toBeNull();
      await click(resend()!);
      expect(auth.resendConfirmation).toHaveBeenCalledTimes(sent + 1);
      expect(auth.resendConfirmation).toHaveBeenLastCalledWith(EMAIL);
      expect(screen.getByText(RESEND_DONE)).toBeTruthy();
    }
  });

  it("looks exactly the same when the error could only happen for a registered address", async () => {
    await signUp();
    await wait(60_000);
    await click(resend()!);
    const succeeded = document.body.innerHTML;
    for (const error of [PERSON_LIMIT, SEND_FAILED, NOT_ALLOWED]) {
      await wait(60_000);
      auth.resendConfirmation.mockRejectedValue(error);
      await click(resend()!);
      expect(document.body.innerHTML).toBe(succeeded);
    }
  });
});

describe("signing in before confirming", () => {
  it("explains it and offers the button at once, for the address that signed in", async () => {
    await signIn();
    expect(screen.getByRole("alert").textContent).toBe(EMAIL_NOT_CONFIRMED);
    // Editing the box afterwards must not send to an address whose password was not checked.
    type("Email", "someone-else@example.test");
    await click(resend()!);
    expect(auth.resendConfirmation.mock.calls).toEqual([[EMAIL]]);
    expect(screen.getByRole("status").textContent).toBe(RESEND_DONE);
    expect(resend()!.disabled).toBe(true);
    await wait(60_000);
    expect(resend()!.disabled).toBe(false);
  });

  it("trying to sign in again does not skip the wait", async () => {
    await signIn();
    await click(resend()!);
    await click(screen.getByRole("button", { name: "Sign In" }));
    expect(resend()!.disabled).toBe(true);
  });

  it("no button for any other sign-in error", async () => {
    auth.signIn.mockRejectedValue(failure("Invalid login credentials", { status: 400, code: "invalid_credentials" }));
    await signIn();
    expect(screen.getByRole("alert").textContent).toBe("Invalid login credentials");
    expect(resend()).toBeNull();
  });

  it.each([
    ["the email limit", PERSON_LIMIT, RESEND_LIMIT],
    ["a sending failure", SEND_FAILED, RESEND_FAILED],
    ["an address the sender may not use", NOT_ALLOWED, RESEND_FAILED],
  ])("%s: a clear message, then 60 seconds", async (_name, error, message) => {
    auth.resendConfirmation.mockRejectedValue(error);
    await signIn();
    await click(resend()!);
    expect(screen.getByText(message)).toBeTruthy();
    expect(screen.queryByText(RESEND_DONE)).toBeNull();
    expect(resend()!.disabled).toBe(true);
  });
});

describe("errors that do not depend on the account are shown on both pages", () => {
  it.each([
    ["too many requests", IP_LIMIT, TOO_MANY_ATTEMPTS, true],
    ["no connection", OFFLINE, RESEND_OFFLINE, false],
    ["security check", CAPTCHA, CAPTCHA_FAILED, false],
  ])("%s", async (_name, error, message, mustWait) => {
    auth.resendConfirmation.mockRejectedValue(error);
    for (const open of [signUp, signIn]) {
      await open();
      await wait(60_000);
      await click(resend()!);
      expect(screen.getByText(message)).toBeTruthy();
      expect(resend()!.disabled).toBe(mustWait);
      cleanup();
    }
  });
});
