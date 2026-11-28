/** Shared password rules and auth redirect helpers. */
import { describe, expect, it } from "vitest";
import { MIN_PASSWORD_LENGTH, passwordError } from "../../lib/passwordRules";
import { AUTH_PATHS, authRedirectUrl, readAuthRedirectParams } from "../../lib/authRedirect";

describe("passwordError", () => {
  it("requires the minimum length", () => {
    expect(MIN_PASSWORD_LENGTH).toBe(8);
    expect(passwordError("1234567", "1234567")).toBe("Password must be at least 8 characters long.");
  });

  it("requires both entries to match", () => {
    expect(passwordError("12345678", "12345679")).toBe("Passwords do not match.");
  });

  it("checks length before match", () => {
    expect(passwordError("short", "other")).toBe("Password must be at least 8 characters long.");
  });

  it("accepts a valid password", () => {
    expect(passwordError("12345678", "12345678")).toBeNull();
  });
});

describe("authRedirectUrl", () => {
  it("builds the link from the current origin", () => {
    expect(authRedirectUrl(AUTH_PATHS.resetPassword)).toBe(`${window.location.origin}/reset-password`);
    expect(authRedirectUrl(AUTH_PATHS.confirmed)).toBe(`${window.location.origin}/auth/confirmed`);
  });
});

describe("readAuthRedirectParams", () => {
  it("finds an error in the hash", () => {
    const params = readAuthRedirectParams({
      hash: "#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid",
      search: "",
    });
    expect(params).toEqual({ hasError: true, hasMessage: false });
  });

  it("finds an error in the query", () => {
    expect(readAuthRedirectParams({ hash: "", search: "?error_code=otp_expired" }).hasError).toBe(true);
  });

  it("finds a Supabase message", () => {
    expect(readAuthRedirectParams({ hash: "#message=Confirmation+link+accepted", search: "" }).hasMessage).toBe(true);
  });

  it("reports nothing for a clean URL", () => {
    expect(readAuthRedirectParams({ hash: "", search: "" })).toEqual({ hasError: false, hasMessage: false });
  });
});
