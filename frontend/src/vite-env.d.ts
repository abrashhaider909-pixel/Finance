/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly NEXT_PUBLIC_LEMON_BASIC_URL?: string;
  readonly NEXT_PUBLIC_LEMON_PRO_URL?: string;
  readonly NEXT_PUBLIC_LEMON_ENTERPRISE_URL?: string;
  readonly VITE_LEMON_BASIC_URL?: string;
  readonly VITE_LEMON_PRO_URL?: string;
  readonly VITE_LEMON_ENTERPRISE_URL?: string;
  /** Minutes without activity before sign-out (default 30, minimum 5). */
  readonly VITE_IDLE_TIMEOUT_MINUTES?: string;
  /** Public Cloudflare Turnstile site key. Unset turns the bot check off. */
  readonly VITE_TURNSTILE_SITE_KEY?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
