// Types for delete.js so TypeScript tests can import it.
import type { Deps } from "../billing/polar-checkout.js";

type Req = AsyncIterable<unknown> & { method?: string; headers?: Record<string, string | undefined> };
type Res = {
  statusCode: number;
  headersSent?: boolean;
  setHeader(name: string, value: string): void;
  end(body: string): void;
};

export const config: { api: { bodyParser: false } };
export function handleAccountDelete(req: Req, res: Res, deps?: Deps): Promise<void>;
export default function handler(req: Req, res: Res): Promise<void>;
