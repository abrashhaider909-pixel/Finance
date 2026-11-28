/**
 * Forgot password, reset password, confirmation landing, sign-up resend,
 * the Login link, and the change-email card. useAuth is mocked for this file.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";
import { page } from "../helpers/page";

type Fn = (...args: string[]) => Promise<unknown>;

const auth = vi.hoisted(() => ({
  value: {} as Record<string, unknown>,
  calls: [] as Array<{ method: string; args: string[] }>,
}));

function fresh(overrides: Record<string, unknown> = {}) {
  const record = (method: string, result: () => Promise<unknown> = async () => undefined): Fn =>
    async (...args: string[]) => {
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
    signOut: record("signOut"),
    resendConfirmation: record("resendConfirmation"),
    requestPasswordReset: record("requestPasswordReset"),
    updatePassword: record("updatePassword"),
    changeEmail: record("changeEmail"),
    ...overrides,
  };
}
fresh();

vi.mock("../../context/AuthContext", () => ({
  AuthProvider: ({ children }: { children: ReactNode }) => children,
  useAuth: () => auth.value,
}));

import ForgotPassword, { RESET_REQUESTED_NOTICE } from "../../pages/ForgotPassword";
import ResetPassword, { RESET_LINK_INVALID } from "../../pages/ResetPassword";
import AuthConfirmed, {
  CONFIRM_DONE,
  CONFIRM_LINK_INVALID,
  CONFIRM_ONE_OF_TWO,
  CONFIRM_SIGN_IN,
} from "../../pages/AuthConfirmed";
import Signup from "../../pages/Signup";
import Login from "../../pages/Login";
import ChangeEmailCard, { CHANGE_EMAIL_SENT } from "../../components/ChangeEmailCard";

const USER = { id: "user-1", email: "person@example.test" };

function show(element: ReactNode) {
  return render(<MemoryRouter>{element}</MemoryRouter>);
}

function setUrl(path: string) {
  window.history.replaceState(null, "", path);
}

function type(label: string | RegExp, value: string) {
  fireEvent.change(page().getByLabelText(label), { target: { value } });
}

async function submit(name: string) {
  await act(async () => {
    fireEvent.click(page().getByRole("button", { name }));
  });
}

afterEach(() => {
  fresh();
  auth.calls = [];
  setUrl("/");
});

describe("ForgotPassword", () => {
  it("sends the trimmed email and shows the neutral notice", async () => {
    show(<ForgotPassword />);
    type("Email", "  person@example.test ");
    await submit("Send Reset Link");
    expect(auth.calls).toEqual([{ method: "requestPasswordReset", args: ["person@example.test"] }]);
    expect(page().getByRole("status").textContent).toBe(RESET_REQUESTED_NOTICE);
  });

  it("shows exactly the same page when Supabase fails, so it cannot reveal an account", async () => {
    show(<ForgotPassword />);
    type("Email", "known@example.test");
    await submit("Send Reset Link");
    const succeeded = document.body.innerHTML;
    cleanup();

    fresh({
      requestPasswordReset: async () => {
        throw new Error("Error sending recovery email for known@example.test");
      },
    });
    show(<ForgotPassword />);
    type("Email", "known@example.test");
    await submit("Send Reset Link");
    expect(page().getByRole("status").textContent).toBe(RESET_REQUESTED_NOTICE);
    expect(page().queryByRole("alert")).toBeNull();
    expect(document.body.innerHTML).toBe(succeeded);
  });
});

describe("ResetPassword", () => {
  it("shows the invalid-link message and a way back when the URL has an error", () => {
    setUrl("/reset-password#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired");
    fresh({ user: USER });
    show(<ResetPassword />);
    expect(page().getByRole("alert").textContent).toBe(RESET_LINK_INVALID);
    expect(page().getByRole("link", { name: "Request a new reset link" }).getAttribute("href")).toBe("/forgot-password");
    expect(document.body.textContent).not.toContain("Email link is invalid");
    expect(page().queryByLabelText(/^New Password/)).toBeNull();
  });

  it("shows the invalid-link message when the link gave no session", () => {
    show(<ResetPassword />);
    expect(page().getByRole("alert").textContent).toBe(RESET_LINK_INVALID);
  });

  it("waits while the session is being restored", () => {
    fresh({ loading: true });
    show(<ResetPassword />);
    expect(page().getByRole("status").textContent).toBe("Checking your reset link…");
  });

  it("uses the shared password rules", async () => {
    fresh({ user: USER });
    show(<ResetPassword />);
    type(/^New Password/, "short");
    type("Confirm New Password", "short");
    await submit("Update Password");
    expect(page().getByRole("alert").textContent).toBe("Password must be at least 8 characters long.");
    type(/^New Password/, "12345678");
    type("Confirm New Password", "12345679");
    await submit("Update Password");
    expect(page().getByRole("alert").textContent).toBe("Passwords do not match.");
    expect(auth.calls).toEqual([]);
  });

  it("updates the password and confirms", async () => {
    fresh({ user: USER });
    show(<ResetPassword />);
    type(/^New Password/, "new-password-1");
    type("Confirm New Password", "new-password-1");
    await submit("Update Password");
    expect(auth.calls).toEqual([{ method: "updatePassword", args: ["new-password-1"] }]);
    expect(page().getByRole("status").textContent).toBe("Your password has been updated.");
    expect(page().queryByLabelText(/^New Password/)).toBeNull();
  });

  it("shows the error when the update fails", async () => {
    fresh({
      user: USER,
      updatePassword: async () => {
        throw new Error("New password should be different from the old password.");
      },
    });
    show(<ResetPassword />);
    type(/^New Password/, "same-password");
    type("Confirm New Password", "same-password");
    await submit("Update Password");
    expect(page().getByRole("alert").textContent).toBe("New password should be different from the old password.");
  });
});

describe("AuthConfirmed", () => {
  it("shows a fixed message for an error link, never the URL text", () => {
    setUrl("/auth/confirmed#error=access_denied&error_description=Click+here+evil.example");
    show(<AuthConfirmed />);
    expect(page().getByRole("alert").textContent).toBe(CONFIRM_LINK_INVALID);
    expect(document.body.textContent).not.toContain("evil.example");
  });

  it("shows the second-step message for the first of two email-change links", () => {
    setUrl("/auth/confirmed#message=Visit+evil.example");
    show(<AuthConfirmed />);
    expect(page().getByRole("status").textContent).toBe(CONFIRM_ONE_OF_TWO);
    expect(document.body.textContent).not.toContain("evil.example");
  });

  it("confirms when the link signed the person in", () => {
    fresh({ user: USER });
    show(<AuthConfirmed />);
    expect(page().getByRole("status").textContent).toBe(CONFIRM_DONE);
    expect(page().getByRole("link", { name: "Go to your dashboard" })).toBeTruthy();
  });

  it("asks the person to sign in when there is no session", () => {
    show(<AuthConfirmed />);
    expect(page().getByText(CONFIRM_SIGN_IN)).toBeTruthy();
  });
});

describe("Signup", () => {
  it("uses the shared password rules", async () => {
    show(<Signup />);
    type("Email", "person@example.test");
    type(/^Password/, "short");
    type("Confirm Password", "short");
    await submit("Create Account");
    expect(page().getByRole("alert").textContent).toBe("Password must be at least 8 characters long.");
    expect(auth.calls).toEqual([]);
  });

  it("offers to resend the confirmation email after sign-up", async () => {
    show(<Signup />);
    expect(page().queryByRole("button", { name: "Resend confirmation email" })).toBeNull();
    type("Email", " person@example.test ");
    type(/^Password/, "12345678");
    type("Confirm Password", "12345678");
    await submit("Create Account");
    expect(page().getByRole("status").textContent).toContain("Check your email for a confirmation link");
    await submit("Resend confirmation email");
    expect(auth.calls).toEqual([
      { method: "signUp", args: ["person@example.test", "12345678"] },
      { method: "resendConfirmation", args: ["person@example.test"] },
    ]);
    expect(page().getByRole("status").textContent).toBe("We sent a new confirmation link to person@example.test.");
  });

  it("shows the error when resending fails", async () => {
    fresh({
      resendConfirmation: async () => {
        throw new Error("For security purposes, you can only request this after 60 seconds.");
      },
    });
    show(<Signup />);
    type("Email", "person@example.test");
    type(/^Password/, "12345678");
    type("Confirm Password", "12345678");
    await submit("Create Account");
    await submit("Resend confirmation email");
    expect(page().getByRole("alert").textContent).toContain("60 seconds");
  });
});

describe("Login", () => {
  it("links to Forgot password", () => {
    show(<Login />);
    expect(page().getByRole("link", { name: "Forgot password?" }).getAttribute("href")).toBe("/forgot-password");
  });
});

describe("ChangeEmailCard", () => {
  it("requests the change and explains what happens next", async () => {
    fresh({ user: USER });
    show(<ChangeEmailCard />);
    expect(page().getByText("person@example.test")).toBeTruthy();
    type("New email", " new@example.test ");
    await submit("Change Email");
    expect(auth.calls).toEqual([{ method: "changeEmail", args: ["new@example.test"] }]);
    expect(page().getByRole("status").textContent).toBe(CHANGE_EMAIL_SENT);
  });

  it("refuses the current address", async () => {
    fresh({ user: USER });
    show(<ChangeEmailCard />);
    type("New email", "PERSON@example.test");
    await submit("Change Email");
    expect(page().getByRole("alert").textContent).toBe("That is already your email address.");
    expect(auth.calls).toEqual([]);
  });

  it("shows a pending change", () => {
    fresh({ user: { ...USER, new_email: "pending@example.test" } });
    show(<ChangeEmailCard />);
    expect(page().getByRole("status").textContent).toBe("Waiting for confirmation of pending@example.test.");
  });

  it("shows the error when the change fails", async () => {
    fresh({
      user: USER,
      changeEmail: async () => {
        throw new Error("A user with this email address has already been registered");
      },
    });
    show(<ChangeEmailCard />);
    type("New email", "taken@example.test");
    await submit("Change Email");
    await waitFor(() => expect(page().getByRole("alert").textContent).toContain("already been registered"));
  });
});
