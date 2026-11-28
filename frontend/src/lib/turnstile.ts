/**
 * Cloudflare Turnstile (bot check) for sign-up, sign-in, resend and password reset.
 *
 * Everything is off when VITE_TURNSTILE_SITE_KEY is unset: no script is loaded,
 * no widget is drawn and no captchaToken is sent, so auth behaves as before.
 * Tokens are kept only in React state for the next request. Never log, store or show one.
 */

export const TURNSTILE_SCRIPT_URL = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
export const TURNSTILE_LOAD_FAILED =
  "The security check could not load. Refresh the page or turn off your content blocker.";
/** How long to wait for the script before telling the person it could not load. */
const LOAD_TIMEOUT_MS = 15_000;

export type TurnstileRenderOptions = {
  sitekey: string;
  callback: (token: string) => void;
  "expired-callback": () => void;
  "timeout-callback": () => void;
  "error-callback": () => boolean | void;
  size?: "normal" | "flexible" | "compact";
};

export type TurnstileApi = {
  render: (container: HTMLElement, options: TurnstileRenderOptions) => string | undefined;
  reset: (widgetId: string) => void;
  remove: (widgetId: string) => void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

/** Read at call time (not import time) so tests can switch it per test. */
export function turnstileSiteKey(): string | null {
  const key = import.meta.env.VITE_TURNSTILE_SITE_KEY?.trim();
  return key ? key : null;
}

/** The extra captchaToken argument for an auth call: none at all when there is no token. */
export function captchaArgs(token: string | null): [] | [string] {
  return token ? [token] : [];
}

let loading: Promise<TurnstileApi> | null = null;

/** Loads the Turnstile script once per page. A failed load can be retried by calling again. */
export function loadTurnstile(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  if (loading) return loading;
  loading = new Promise<TurnstileApi>((resolve, reject) => {
    const script = document.createElement("script");
    const fail = () => {
      window.clearTimeout(timer);
      script.remove();
      loading = null;
      reject(new Error(TURNSTILE_LOAD_FAILED));
    };
    const timer = window.setTimeout(fail, LOAD_TIMEOUT_MS);
    script.src = TURNSTILE_SCRIPT_URL;
    script.async = true;
    script.onload = () => {
      window.clearTimeout(timer);
      if (window.turnstile) {
        resolve(window.turnstile);
      } else {
        fail();
      }
    };
    script.onerror = fail;
    document.head.appendChild(script);
  });
  return loading;
}
