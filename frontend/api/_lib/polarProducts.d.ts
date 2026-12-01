// Types for polarProducts.js so TypeScript tests can import it.
type Env = Record<string, string | undefined>;

export type PolarProduct = Readonly<{
  planId: string;
  billingInterval: string;
  currency: string;
  amountMinor: number;
}>;

export type PolarPlan = {
  provider: string;
  productId: string;
  planId: string;
  billingInterval: string;
};

export const POLAR_PROVIDERS: Readonly<{ production: "polar"; sandbox: "polar_sandbox" }>;
export const POLAR_PRODUCTS: Readonly<Record<string, Readonly<Record<string, PolarProduct>>>>;
export function polarProvider(server: unknown): string | null;
export function planForPolarProduct(productId: unknown, env?: Env): PolarPlan | null;
export function polarProductForPlan(planId: unknown, env?: Env): (PolarPlan & { currency: string }) | null;
