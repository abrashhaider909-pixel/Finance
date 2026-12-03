// Types for polar-webhook.js so TypeScript tests can import it.
type Env = Record<string, string | undefined>;
type Headers = Record<string, string | undefined>;
type Req = AsyncIterable<unknown> & { method?: string; headers: Headers };
type Res = {
  statusCode: number;
  headersSent?: boolean;
  setHeader(name: string, value: string): void;
  end(body: string): void;
};
export type Deps = { fetch?: typeof fetch; env?: Env; now?: () => number };
export type BillingEventArgs = {
  p_provider: string;
  p_event_id: string;
  p_event_type: string;
  p_occurred_at: string;
  p_provider_subscription_id: string | null;
  p_user_id: string;
  p_polar_product_id: string | null;
  p_status: string;
  p_current_period_end: string | null;
  p_cancel_at_period_end: boolean | null;
};

export const config: { api: { bodyParser: false } };
export const REASON_HEADER: "X-Billing-Reason";
export const HANDLED_EVENTS: readonly string[];
export const STATUS_MAP: Readonly<Record<string, string>>;
export function signingKeys(secret: string): Uint8Array[];
export function signatureProblem(headers: Headers, rawBody: Uint8Array, secret: string, nowMs: number): string | null;
export function translateEvent(
  payload: unknown,
  context: { provider: string; eventId: string; timestamp: string },
): { args: BillingEventArgs; skip?: undefined } | { skip: string; args?: undefined };
export function applyBillingEvent(
  args: BillingEventArgs,
  supabase: { fetch: typeof fetch; url: string; serviceKey: string },
): Promise<string>;
export function handlePolarWebhook(req: Req, res: Res, deps?: Deps): Promise<void>;
export default function handler(req: Req, res: Res): Promise<void>;
