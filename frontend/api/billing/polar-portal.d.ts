// Types for polar-portal.js so TypeScript tests can import it.
import type { Deps } from "./polar-checkout.js";

type Req = { method?: string; headers?: Record<string, string | undefined> };
type Res = {
  statusCode: number;
  headersSent?: boolean;
  setHeader(name: string, value: string): void;
  end(body: string): void;
};

export const config: { api: { bodyParser: false } };
export function handlePolarPortal(req: Req, res: Res, deps?: Deps): Promise<void>;
export default function handler(req: Req, res: Res): Promise<void>;
