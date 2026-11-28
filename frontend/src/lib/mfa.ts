import type { Factor } from "@supabase/supabase-js";
import { getSupabaseConfigurationError, supabase } from "./supabaseClient";

/**
 * Thin wrappers around Supabase Auth's built-in TOTP (authenticator app) MFA.
 * MFA is optional: nothing here is called for people who never enrol.
 * The TOTP secret, URI and QR code are never logged or written to storage.
 */

export const MFA_VERIFY_PATH = "/mfa/verify";
export const MFA_SECURITY_PATH = "/account/security";
export const MFA_ENROLL_PATH = "/account/security/enroll";

export type TotpEnrollment = {
  factorId: string;
  /** A data:image/svg+xml URL, shown only as an <img> source. */
  qrCode: string;
  /** Shown once for manual entry, then dropped once the first code is confirmed. */
  secret: string;
};

function client() {
  if (!supabase) throw new Error(getSupabaseConfigurationError() ?? "Supabase is not configured.");
  return supabase;
}

/** Only a same-site path is accepted, never "//host" or a full URL. */
export function safeNextPath(value: string | null | undefined, fallback = "/dashboard"): string {
  return value?.startsWith("/") && !value.startsWith("//") ? value : fallback;
}

export function verifyPathFor(next: string): string {
  return `${MFA_VERIFY_PATH}?next=${encodeURIComponent(next)}`;
}

/** Authenticator codes are six digits; spaces are allowed while typing. */
export function normaliseCode(code: string): string | null {
  const digits = code.replace(/\s+/g, "");
  return /^\d{6}$/.test(digits) ? digits : null;
}

export async function listTotpFactors(): Promise<{ verified: Factor[]; unverified: Factor[] }> {
  const { data, error } = await client().auth.mfa.listFactors();
  if (error) throw error;
  const totp = data.all.filter((factor) => factor.factor_type === "totp");
  return {
    verified: totp.filter((factor) => factor.status === "verified"),
    unverified: totp.filter((factor) => factor.status === "unverified"),
  };
}

/** Removes TOTP factors left half-finished by an earlier, abandoned enrolment. */
export async function removeUnverifiedFactors(): Promise<void> {
  const { unverified } = await listTotpFactors();
  for (const factor of unverified) {
    const { error } = await client().auth.mfa.unenroll({ factorId: factor.id });
    if (error) throw error;
  }
}

export async function startTotpEnrollment(friendlyName: string): Promise<TotpEnrollment> {
  const { data, error } = await client().auth.mfa.enroll({ factorType: "totp", friendlyName });
  if (error) throw error;
  if (!data.totp.qr_code.startsWith("data:image/svg+xml")) {
    await client().auth.mfa.unenroll({ factorId: data.id });
    throw new Error("Supabase returned an unexpected QR code. Please try again.");
  }
  return { factorId: data.id, qrCode: data.totp.qr_code, secret: data.totp.secret };
}

/** Creates a challenge and verifies the code. On success Supabase raises the session to aal2. */
export async function verifyTotpCode(factorId: string, code: string): Promise<void> {
  const { error } = await client().auth.mfa.challengeAndVerify({ factorId, code });
  if (error) throw error;
}

/** Best-effort removal of an unverified factor, e.g. when the enrol page is left. */
export async function cancelEnrollment(factorId: string): Promise<void> {
  const { error } = await client().auth.mfa.unenroll({ factorId });
  if (error) throw error;
}

/**
 * Removes a verified device. Supabase requires an aal2 session for this.
 * The session is refreshed afterwards so its factor list and level are current.
 */
export async function removeFactor(factorId: string): Promise<void> {
  const auth = client().auth;
  const { error } = await auth.mfa.unenroll({ factorId });
  if (error) throw error;
  const { error: refreshError } = await auth.refreshSession();
  if (refreshError) throw refreshError;
}
