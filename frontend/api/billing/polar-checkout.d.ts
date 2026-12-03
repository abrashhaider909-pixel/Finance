// Types for polar-checkout.js so TypeScript tests can import it.
type Env = Record<string, string | undefined>;
type Req = AsyncIterable<unknown> & { method?: string; headers?: Record<string, string | undefined> };
type Res = {
  statusCode: number;
  headersSent?: boolean;
  setHeader(name: string, value: string): void;
  end(body: string): void;
};
export type Deps = { fetch?: typeof fetch; env?: Env; log?: { error: (...args: unknown[]) => void } };

export const config: { api: { bodyParser: false } };
export const POLAR_API_BASE: Readonly<{ production: string; sandbox: string }>;
export const POLAR_API_VERSION: string;
export const REASON_HEADER: "X-Billing-Reason";
export const SELLABLE_PLANS: readonly string[];
export function isPolarCheckoutUrl(value: unknown): value is string;
export function supabaseErrorCode(data: unknown, secrets?: readonly unknown[]): string;
export function calledUrlParts(calledUrl: unknown): { host: string; path: string };
export function handlePolarCheckout(req: Req, res: Res, deps?: Deps): Promise<void>;
export default function handler(req: Req, res: Res): Promise<void>;
