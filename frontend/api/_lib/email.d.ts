// Types for email.js so TypeScript tests can import it.
type Env = Record<string, string | undefined>;

export const DEFAULT_APP_BASE_URL: string;
export function escapeHtml(value: unknown): string;
export function missingEmailConfig(env?: Env): string[];
export function appBaseUrl(env?: Env): string;
export function appUrl(path: string, env?: Env): string;
export function licenseEmail(
  input: { plan: string; licenseKey: string },
  env?: Env,
): { subject: string; html: string; text: string };
export function sendEmail(
  message: { to: string; subject: string; html?: string; text?: string },
  options?: { env?: Env; fetchImpl?: typeof fetch },
): Promise<{ ok: true; id: string | null } | { ok: false; error: string }>;
