/** Phase 134: asks our server to delete the signed-in person's account. The server does every check. */
import { supabase } from "./supabaseClient";

export const ACCOUNT_PATH = "/account";
export const DELETE_ACCOUNT_PATH = "/api/account/delete";
const TIMEOUT_MS = 60_000;

/** What to tell the person, by the server's error code. */
export const DELETE_ERRORS = {
  not_signed_in: "Please sign out, sign in again and retry.",
  two_step_required: "Please sign out, sign in again with your authenticator code and retry.",
  email_mismatch: "That is not the email address of your account. If you changed it recently, sign out and sign in again.",
  active_subscription:
    "You still have a plan. Cancel it first. If you have already cancelled, you can delete your account when the paid period ends.",
  sole_owner:
    "You are the only owner of an organization. Make someone else an owner, or delete the organization, then try again.",
  not_configured: "Account deletion is not available right now. Please email us instead.",
  unavailable: "Account deletion is not available right now. Nothing was deleted. Please try again later.",
  failed: "We could not confirm that your account was deleted. Please try again in a minute, or email us.",
} as const;
export type DeleteError = keyof typeof DELETE_ERRORS;

/** Null means the account is gone. */
export async function deleteAccount(email: string): Promise<DeleteError | null> {
  try {
    const token = (await supabase?.auth.getSession())?.data.session?.access_token;
    if (!token) return "not_signed_in";
    const response = await fetch(DELETE_ACCOUNT_PATH, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const answer = (await response.json()) as { ok?: unknown; error?: unknown };
    if (response.ok && answer.ok === true) return null;
    return typeof answer.error === "string" && Object.hasOwn(DELETE_ERRORS, answer.error)
      ? (answer.error as DeleteError)
      : "failed";
  } catch {
    return "failed";
  }
}

/** Everything this site keeps in this browser, including deals saved only here. */
export function clearBrowserData(): void {
  for (const pick of [() => window.localStorage, () => window.sessionStorage]) {
    try {
      pick().clear();
    } catch {
      // Storage blocked: there is nothing to clear.
    }
  }
}
