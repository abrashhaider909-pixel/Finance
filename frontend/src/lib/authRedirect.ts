/**
 * Helpers for links that Supabase Auth emails send people back to.
 * Built from window.location.origin so production, Vercel Preview and
 * localhost all work. Each origin must be in Supabase's Redirect URLs list.
 */
export const AUTH_PATHS = {
  confirmed: "/auth/confirmed",
  resetPassword: "/reset-password",
  forgotPassword: "/forgot-password",
} as const;

export function authRedirectUrl(path: string): string {
  return `${window.location.origin}${path}`;
}

/**
 * Error or message parameters Supabase puts on a redirect, from the hash or the query.
 * Only flags are returned; free text from the URL is never shown to the user.
 */
export function readAuthRedirectParams(location: Pick<Location, "hash" | "search"> = window.location): {
  hasError: boolean;
  hasMessage: boolean;
} {
  const hash = new URLSearchParams(location.hash.replace(/^#/, ""));
  const query = new URLSearchParams(location.search);
  const has = (name: string) => hash.has(name) || query.has(name);
  return {
    hasError: has("error") || has("error_code") || has("error_description"),
    hasMessage: has("message"),
  };
}
