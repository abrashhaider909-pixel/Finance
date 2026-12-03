/**
 * Phase 127: POST /api/billing/polar-checkout (frontend/api/billing/polar-checkout.js).
 * Every network call is a fake: nothing reaches Supabase or Polar. No real setting is read
 * (env is passed in).
 */
import { Readable } from "node:stream";
import { describe, expect, it, vi } from "vitest";
import handler, {
  POLAR_API_BASE,
  POLAR_API_VERSION,
  REASON_HEADER,
  SELLABLE_PLANS,
  calledUrlParts,
  handlePolarCheckout,
  isPolarCheckoutUrl,
  supabaseErrorCode,
} from "../../../api/billing/polar-checkout.js";
import { POLAR_PRODUCTS, polarProductForPlan } from "../../../api/_lib/polarProducts.js";

const BASIC = "91975944-394a-4261-b617-ff04996532ee";
const PRO = "fcd758c4-4c64-4197-9de2-db35404aa72f";
// Phase 127b: the sandbox.polar.sh test products.
const SB_BASIC = "62b21d7d-19aa-4660-8ef1-28c9767558c9";
const SB_PRO = "c31919a0-0c12-47ae-8cae-224dfe20bf33";
const USER_ID = "11111111-2222-4333-8444-555555555555";
const SUPABASE = "https://project.supabase.test";
// Made-up values. The tests check they never come back in a response or a log line.
const POLAR_TOKEN = "polar_oat_TEST_SECRET_never_print_me";
const ANON_KEY = "anon-key-test-value";
const SERVICE_KEY = "service-role-test";
const USER_TOKEN = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ0ZXN0In0.c2lnbmF0dXJl";
const SUCCESS_URL = "https://noorfinance.example.test/dashboard?checkout_id={CHECKOUT_ID}";
const CHECKOUT_URL = "https://buy.polar.sh/polar_c_test123";

const ENV = Object.freeze({
  SUPABASE_URL: SUPABASE,
  SUPABASE_ANON_KEY: ANON_KEY,
  SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY,
  POLAR_SERVER: "production",
  POLAR_ACCESS_TOKEN: POLAR_TOKEN,
  POLAR_CHECKOUT_SUCCESS_URL: SUCCESS_URL,
});

type Reply = { status: number; body?: unknown } | "throw" | "timeout";
type Replies = { user?: Reply; plan?: Reply; subscriptions?: Reply; polar?: Reply };

function json(reply: Exclude<Reply, "throw" | "timeout">) {
  const text = reply.body === undefined ? "" : typeof reply.body === "string" ? reply.body : JSON.stringify(reply.body);
  return new Response(text, { status: reply.status, headers: { "Content-Type": "application/json" } });
}

/** A fake fetch that answers the four outside calls and records what was sent. */
function fakeFetch(replies: Replies = {}) {
  const answer = (reply: Reply) => {
    if (reply === "throw") throw new TypeError("network down");
    if (reply === "timeout") throw new DOMException("The operation timed out.", "TimeoutError");
    return json(reply);
  };
  return vi.fn(async (url: string, _init?: RequestInit) => {
    if (url === `${SUPABASE}/auth/v1/user`) return answer(replies.user ?? { status: 200, body: { id: USER_ID, email: "a@b.test" } });
    if (url === `${SUPABASE}/rest/v1/rpc/my_plan`) {
      return answer(replies.plan ?? {
        status: 200,
        body: [{ plan_id: "free", calculators_basic: false, calculators_pro: false, api_access: false }],
      });
    }
    if (url.startsWith(`${SUPABASE}/rest/v1/subscriptions?`)) return answer(replies.subscriptions ?? { status: 200, body: [] });
    if (url.endsWith("/checkouts/")) return answer(replies.polar ?? { status: 201, body: { id: "c1", url: CHECKOUT_URL, client_secret: "cs_secret" } });
    throw new Error(`unexpected URL ${url}`);
  });
}

function request(options: { method?: string; body?: unknown; auth?: string | null } = {}) {
  const raw = options.body === undefined ? JSON.stringify({ plan: "basic" }) : typeof options.body === "string" ? options.body : JSON.stringify(options.body);
  const req = Readable.from([Buffer.from(raw)]) as Readable & { method: string; headers: Record<string, string> };
  req.method = options.method ?? "POST";
  req.headers = { "content-type": "application/json" };
  const auth = options.auth === undefined ? `Bearer ${USER_TOKEN}` : options.auth;
  if (auth !== null) req.headers.authorization = auth;
  return req;
}

function response() {
  const headers: Record<string, string> = {};
  const res = {
    statusCode: 0,
    headersSent: false,
    body: "",
    headers,
    setHeader(name: string, value: string) {
      headers[name.toLowerCase()] = value;
    },
    end(text: string) {
      res.body = text;
      res.headersSent = true;
    },
  };
  return res;
}

async function run(options: Parameters<typeof request>[0] = {}, replies: Replies = {}, env: Record<string, string | undefined> = ENV) {
  const fetch = fakeFetch(replies);
  const log = { error: vi.fn() };
  const res = response();
  await handlePolarCheckout(request(options), res, { fetch: fetch as unknown as typeof globalThis.fetch, env, log });
  const body = res.body ? JSON.parse(res.body) : null;
  const polarCalls = fetch.mock.calls.filter(([url]) => url.endsWith("/checkouts/"));
  const logged = JSON.stringify(log.error.mock.calls);
  return { res, body, fetch, log, logged, polarCalls };
}

const polarBody = (calls: unknown[][]) => JSON.parse((calls[0][1] as RequestInit).body as string);

describe("polar-checkout: method and login", () => {
  it.each(["GET", "PUT", "DELETE", "PATCH", "OPTIONS", "HEAD"])("%s -> 405 with Allow: POST, no outside call", async (method) => {
    const { res, body, fetch } = await run({ method });
    expect(res.statusCode).toBe(405);
    expect(res.headers.allow).toBe("POST");
    expect(body.error).toBe("method_not_allowed");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("no Authorization header -> 401, Supabase and Polar never asked", async () => {
    const { res, body, fetch } = await run({ auth: null });
    expect(res.statusCode).toBe(401);
    expect(body.error).toBe("not_signed_in");
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each(["Basic abc", "Bearer", "Bearer ", "bearer x.y.z", `Bearer ${USER_TOKEN} extra`, "Bearer a\nb"])(
    "malformed Authorization %j -> 401",
    async (auth) => {
      const { res, fetch } = await run({ auth });
      expect(res.statusCode).toBe(401);
      expect(fetch).not.toHaveBeenCalled();
    },
  );

  it.each([400, 401, 403, 404])("Supabase refuses the token (HTTP %i) -> 401, Polar never asked", async (status) => {
    const { res, body, polarCalls } = await run({}, { user: { status, body: { msg: "bad jwt" } } });
    expect(res.statusCode).toBe(401);
    expect(body.error).toBe("not_signed_in");
    expect(polarCalls).toHaveLength(0);
  });

  it("Supabase answers a user without a uuid id -> 401", async () => {
    for (const user of [{}, { id: 7 }, { id: "not-a-uuid" }, { id: "" }]) {
      const { res } = await run({}, { user: { status: 200, body: user } });
      expect(res.statusCode).toBe(401);
    }
  });

  it("checks the token with the anon key and the person's own token", async () => {
    const { fetch } = await run();
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe(`${SUPABASE}/auth/v1/user`);
    const headers = (init as RequestInit).headers as Record<string, string>;
    expect(headers.apikey).toBe(ANON_KEY);
    expect(headers.Authorization).toBe(`Bearer ${USER_TOKEN}`);
  });

  it("Supabase down or 5xx -> 503 billing_unavailable (fails closed)", async () => {
    for (const user of ["throw", { status: 500 }, { status: 502 }] as Reply[]) {
      const { res, body, polarCalls } = await run({}, { user });
      expect(res.statusCode).toBe(503);
      expect(body.error).toBe("billing_unavailable");
      expect(polarCalls).toHaveLength(0);
    }
  });
});

describe("polar-checkout: the plan", () => {
  it.each(["enterprise", "free", "team", "Basic", "PRO", " basic", "basic ", "", "premium", "constructor", "__proto__"])(
    "plan %j -> 400 plan_not_available, Polar never asked",
    async (plan) => {
      const { res, body, polarCalls } = await run({ body: { plan } });
      expect(res.statusCode).toBe(400);
      expect(body.error).toBe("plan_not_available");
      expect(polarCalls).toHaveLength(0);
    },
  );

  it.each([
    ["not JSON", "plan=basic"],
    ["empty body", ""],
    ["array", [{ plan: "basic" }]],
    ["null", "null"],
    ["number plan", { plan: 1 }],
    ["missing plan", {}],
    ["extra product id", { plan: "basic", product_id: PRO }],
    ["extra price", { plan: "basic", price: 1 }],
    ["extra user id", { plan: "basic", user_id: "99999999-2222-4333-8444-555555555555" }],
    ["extra success url", { plan: "basic", success_url: "https://evil.test" }],
    ["too large", JSON.stringify({ plan: "basic", pad: "x".repeat(5000) })],
  ])("%s -> 400 invalid_request, Polar never asked", async (_name, body) => {
    const { res, body: answer, polarCalls } = await run({ body });
    expect(res.statusCode).toBe(400);
    expect(answer.error).toBe("invalid_request");
    expect(polarCalls).toHaveLength(0);
  });

  it("sells exactly basic and pro", () => {
    expect([...SELLABLE_PLANS]).toEqual(["basic", "pro"]);
  });
});

describe("polar-checkout: already subscribed", () => {
  it.each(["basic", "pro", "enterprise", "team"])("my_plan says %s -> 409, Polar never asked", async (planId) => {
    const { res, body, polarCalls } = await run({ body: { plan: "pro" } }, {
      plan: { status: 200, body: [{ plan_id: planId, calculators_basic: true, calculators_pro: true, api_access: true }] },
    });
    expect(res.statusCode).toBe(409);
    expect(body.error).toBe("already_subscribed");
    expect(polarCalls).toHaveLength(0);
  });

  it("asks my_plan as the person (their token, anon key), never with a service key", async () => {
    const { fetch } = await run();
    const call = fetch.mock.calls.find(([url]) => url === `${SUPABASE}/rest/v1/rpc/my_plan`);
    expect(call).toBeDefined();
    const headers = (call![1] as RequestInit).headers as Record<string, string>;
    expect(headers.Authorization).toBe(`Bearer ${USER_TOKEN}`);
    expect(headers.apikey).toBe(ANON_KEY);
    // Phase 132: the service key goes to the subscriptions check and nowhere else.
    const withServiceKey = fetch.mock.calls.filter((c) => JSON.stringify(c).includes(SERVICE_KEY));
    expect(withServiceKey.map(([url]) => new URL(url).pathname)).toEqual(["/rest/v1/subscriptions"]);
  });

  it("my_plan cannot be read -> 503, Polar never asked (fails closed)", async () => {
    for (const plan of ["throw", { status: 500 }, { status: 200, body: [] }, { status: 200, body: [{}] }, { status: 200, body: "oops" }] as Reply[]) {
      const { res, body, polarCalls } = await run({}, { plan });
      expect(res.statusCode).toBe(503);
      expect(body.error).toBe("billing_unavailable");
      expect(polarCalls).toHaveLength(0);
    }
  });
});

describe("Phase 132: a live subscription stops a second purchase, even when my_plan says free", () => {
  const rows = (...statuses: string[]): Replies => ({ subscriptions: { status: 200, body: statuses.map((status) => ({ status })) } });

  it.each(["active", "trialing", "past_due", "paused"])("%s -> 409, Polar never asked, nothing secret logged", async (status) => {
    const { res, body, polarCalls, log, logged } = await run({}, rows("canceled", status));
    expect(res.statusCode).toBe(409);
    expect(body).toEqual({ error: "already_subscribed", message: "You already have a paid plan." });
    expect(res.headers[REASON_HEADER.toLowerCase()]).toBe("already_subscribed");
    expect(polarCalls).toHaveLength(0);
    expect(log.error.mock.calls).toEqual([[
      "Polar checkout: 409 reason=already_subscribed supabase_status=200" +
        " supabase_host=project.supabase.test supabase_path=/rest/v1/subscriptions supabase_code=none",
    ]]);
    for (const secret of [SERVICE_KEY, USER_TOKEN, ANON_KEY, POLAR_TOKEN, USER_ID]) expect(logged).not.toContain(secret);
  });

  it("only ended subscriptions, or none -> may buy", async () => {
    for (const replies of [rows(), rows("canceled", "expired")]) {
      const { res, polarCalls } = await run({}, replies);
      expect(res.statusCode).toBe(200);
      expect(polarCalls).toHaveLength(1);
    }
  });

  it("asks only for this person's rows, from every provider", async () => {
    const { fetch } = await run();
    const url = new URL(fetch.mock.calls.find(([u]) => u.includes("/rest/v1/subscriptions"))![0]);
    expect(Object.fromEntries(url.searchParams)).toEqual({ select: "status", user_id: `eq.${USER_ID}` });
  });

  it("cannot be read -> 503, Polar never asked (fails closed)", async () => {
    for (const subscriptions of ["throw", "timeout", { status: 500 }, { status: 200, body: {} }] as Reply[]) {
      const { res, body, polarCalls, logged } = await run({}, { subscriptions });
      expect(res.statusCode).toBe(503);
      expect(body.error).toBe("billing_unavailable");
      expect(res.headers[REASON_HEADER.toLowerCase()]).toBe("subscription_unreadable");
      expect(polarCalls).toHaveLength(0);
      for (const secret of [SERVICE_KEY, USER_ID]) expect(logged).not.toContain(secret);
    }
  });
});

describe("polar-checkout: settings", () => {
  const broken: [string, Record<string, string | undefined>][] = [
    ["POLAR_SERVER missing", { POLAR_SERVER: undefined }],
    ["POLAR_SERVER empty", { POLAR_SERVER: "" }],
    ["POLAR_SERVER wrong", { POLAR_SERVER: "live" }],
    ["POLAR_SERVER upper case", { POLAR_SERVER: "Production" }],
    ["POLAR_SERVER prototype name", { POLAR_SERVER: "toString" }],
    ["POLAR_ACCESS_TOKEN missing", { POLAR_ACCESS_TOKEN: undefined }],
    ["POLAR_ACCESS_TOKEN blank", { POLAR_ACCESS_TOKEN: "   " }],
    ["success URL missing", { POLAR_CHECKOUT_SUCCESS_URL: undefined }],
    ["success URL not https", { POLAR_CHECKOUT_SUCCESS_URL: "http://noorfinance.example.test/ok" }],
    ["success URL not a URL", { POLAR_CHECKOUT_SUCCESS_URL: "dashboard" }],
    ["POLAR_SERVER is the provider name, not the server", { POLAR_SERVER: "polar_sandbox" }],
    ["SUPABASE_URL missing", { SUPABASE_URL: undefined }],
    ["SUPABASE_ANON_KEY missing", { SUPABASE_ANON_KEY: undefined }],
    ["SUPABASE_SERVICE_ROLE_KEY missing", { SUPABASE_SERVICE_ROLE_KEY: undefined }],
  ];

  it.each(broken)("%s -> 503 billing_not_configured, no detail, Polar never asked", async (_name, change) => {
    const { res, body, polarCalls, logged } = await run({}, {}, { ...ENV, ...change });
    expect(res.statusCode).toBe(503);
    expect(body).toEqual({ error: "billing_not_configured", message: "Billing is not configured." });
    expect(polarCalls).toHaveLength(0);
    expect(logged).not.toContain(POLAR_TOKEN);
    expect(res.body).not.toMatch(/POLAR_|SUPABASE_/);
  });

  // Phase 127c: Vercel has only VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY (both public).
  const VITE_ONLY: Record<string, string | undefined> = {
    ...ENV,
    SUPABASE_URL: undefined,
    SUPABASE_ANON_KEY: undefined,
    VITE_SUPABASE_URL: SUPABASE,
    VITE_SUPABASE_ANON_KEY: ANON_KEY,
  };

  it("falls back to VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY when the server names are unset", async () => {
    const { res, body, fetch } = await run({}, {}, VITE_ONLY);
    expect(res.statusCode).toBe(200);
    expect(body).toEqual({ url: CHECKOUT_URL });
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe(`${SUPABASE}/auth/v1/user`);
    expect(((init as RequestInit).headers as Record<string, string>).apikey).toBe(ANON_KEY);
  });

  it("falls back when the server names are blank, too", async () => {
    const { res } = await run({}, {}, { ...VITE_ONLY, SUPABASE_URL: "  ", SUPABASE_ANON_KEY: "" });
    expect(res.statusCode).toBe(200);
  });

  it("the server names win over the VITE_ ones when both are set", async () => {
    const { res, fetch } = await run({}, {}, {
      ...ENV,
      VITE_SUPABASE_URL: "https://other.supabase.test",
      VITE_SUPABASE_ANON_KEY: "other-anon-key",
    });
    expect(res.statusCode).toBe(200);
    expect(JSON.stringify(fetch.mock.calls)).not.toMatch(/other\.supabase\.test|other-anon-key/);
  });

  it("a set but broken SUPABASE_URL is not silently replaced -> 503", async () => {
    const { res, body } = await run({}, {}, { ...VITE_ONLY, SUPABASE_URL: "http://project.supabase.test" });
    expect(res.statusCode).toBe(503);
    expect(body.error).toBe("billing_not_configured");
  });

  it.each([
    ["VITE_SUPABASE_URL not https", { VITE_SUPABASE_URL: "http://project.supabase.test" }],
    ["VITE_SUPABASE_URL missing", { VITE_SUPABASE_URL: undefined }],
    ["VITE_SUPABASE_ANON_KEY blank", { VITE_SUPABASE_ANON_KEY: " " }],
  ])("fallback %s -> 503 billing_not_configured", async (_name, change) => {
    const { res, body, polarCalls } = await run({}, {}, { ...VITE_ONLY, ...change });
    expect(res.statusCode).toBe(503);
    expect(body.error).toBe("billing_not_configured");
    expect(polarCalls).toHaveLength(0);
  });

  it("uses the sandbox API base for sandbox and the live one for production", () => {
    expect(POLAR_API_BASE).toEqual({ production: "https://api.polar.sh/v1", sandbox: "https://sandbox-api.polar.sh/v1" });
  });
});

describe("polar-checkout: happy path", () => {
  it.each([
    ["basic", BASIC],
    ["pro", PRO],
  ])("%s: sends the right product, our user id and the fixed success URL; returns only the url", async (plan, productId) => {
    const { res, body, polarCalls } = await run({ body: { plan } });
    expect(res.statusCode).toBe(200);
    expect(body).toEqual({ url: CHECKOUT_URL });
    expect(res.headers["cache-control"]).toBe("no-store");

    expect(polarCalls).toHaveLength(1);
    const [url, init] = polarCalls[0] as [string, RequestInit];
    expect(url).toBe("https://api.polar.sh/v1/checkouts/");
    expect(init.method).toBe("POST");
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe(`Bearer ${POLAR_TOKEN}`);
    expect(headers["Polar-Version"]).toBe(POLAR_API_VERSION);
    expect(polarBody(polarCalls)).toEqual({
      products: [productId],
      external_customer_id: USER_ID,
      metadata: { user_id: USER_ID, plan },
      success_url: SUCCESS_URL,
      currency: "pkr",
      allow_discount_codes: false,
    });
  });

  it.each([
    ["basic", SB_BASIC],
    ["pro", SB_PRO],
  ])("sandbox (Phase 127b), %s: sends the sandbox product to the sandbox API, never a production id", async (plan, productId) => {
    const { res, body, polarCalls } = await run({ body: { plan } }, {}, { ...ENV, POLAR_SERVER: "sandbox" });
    expect(res.statusCode).toBe(200);
    expect(body).toEqual({ url: CHECKOUT_URL });
    expect(polarCalls).toHaveLength(1);
    const [url] = polarCalls[0] as [string, RequestInit];
    expect(url).toBe("https://sandbox-api.polar.sh/v1/checkouts/");
    const sent = polarBody(polarCalls);
    expect(sent.products).toEqual([productId]);
    expect(sent.currency).toBe("pkr");
    expect(JSON.stringify(sent)).not.toContain(BASIC);
    expect(JSON.stringify(sent)).not.toContain(PRO);
  });

  it("production never sends a sandbox product id", async () => {
    for (const plan of ["basic", "pro"]) {
      const { polarCalls } = await run({ body: { plan } });
      const [url] = polarCalls[0] as [string, RequestInit];
      expect(url).toBe("https://api.polar.sh/v1/checkouts/");
      const sent = JSON.stringify(polarBody(polarCalls));
      expect(sent).not.toContain(SB_BASIC);
      expect(sent).not.toContain(SB_PRO);
    }
  });

  it("the user id comes from Supabase, not from anything the browser sends", async () => {
    const other = "99999999-2222-4333-8444-555555555555";
    const { body, polarCalls } = await run({ body: { plan: "basic", user_id: other } });
    expect(body.error).toBe("invalid_request");
    expect(polarCalls).toHaveLength(0);
    const ok = await run({ body: { plan: "basic" } });
    expect(polarBody(ok.polarCalls).external_customer_id).toBe(USER_ID);
    expect(JSON.stringify(ok.polarCalls)).not.toContain(other);
  });

  it("the default export works the same (and accepts a 200 from Polar)", async () => {
    const original = { env: process.env, fetch: globalThis.fetch };
    const fetch = fakeFetch({ polar: { status: 200, body: { url: CHECKOUT_URL } } });
    process.env = { ...ENV } as NodeJS.ProcessEnv;
    globalThis.fetch = fetch as unknown as typeof globalThis.fetch;
    try {
      const res = response();
      await handler(request(), res);
      expect(res.statusCode).toBe(200);
      expect(JSON.parse(res.body)).toEqual({ url: CHECKOUT_URL });
    } finally {
      process.env = original.env;
      globalThis.fetch = original.fetch;
    }
  });
});

describe("polar-checkout: Polar errors and secrets", () => {
  const polarFailures: [string, Reply][] = [
    ["422 validation error", { status: 422, body: { detail: [{ msg: `token ${POLAR_TOKEN}` }] } }],
    ["401 bad token", { status: 401, body: { error: "invalid_token" } }],
    ["429 rate limit", { status: 429, body: {} }],
    ["500", { status: 500, body: "Internal error" }],
    ["network error", "throw"],
    ["timeout", "timeout"],
    ["201 without url", { status: 201, body: { id: "c1" } }],
    ["201 with a non-Polar url", { status: 201, body: { url: "https://evil.test/pay" } }],
    ["201 with an http url", { status: 201, body: { url: "http://buy.polar.sh/x" } }],
    ["201 with a look-alike host", { status: 201, body: { url: "https://polar.sh.evil.test/x" } }],
    ["201 not JSON", { status: 201, body: "<html>" }],
  ];

  it.each(polarFailures)("%s -> 502 with a generic message only", async (_name, polar) => {
    const { res, body, logged } = await run({}, { polar });
    expect(res.statusCode).toBe(502);
    expect(body).toEqual({ error: "checkout_failed", message: "Checkout could not be started. Please try again later." });
    expect(res.body).not.toContain(POLAR_TOKEN);
    expect(res.body).not.toMatch(/evil|detail|invalid_token|Internal/);
    expect(logged).not.toContain(POLAR_TOKEN);
  });

  it("the tokens and the user id never appear in any response or log line, in any case", async () => {
    const cases: [Parameters<typeof run>[0], Replies][] = [
      [{}, {}],
      [{ auth: null }, {}],
      [{}, { user: { status: 401 } }],
      [{}, { polar: { status: 422, body: { detail: POLAR_TOKEN } } }],
      [{}, { polar: "timeout" }],
      [{}, { plan: { status: 500 } }],
    ];
    for (const [options, replies] of cases) {
      const { res, logged } = await run(options, replies);
      for (const secret of [POLAR_TOKEN, USER_TOKEN, ANON_KEY]) {
        expect(res.body).not.toContain(secret);
        expect(logged).not.toContain(secret);
      }
      expect(logged).not.toContain(USER_ID);
      expect(res.body).not.toContain("cs_secret");
    }
  });

  it("an unexpected crash gives the generic 502, not the error", async () => {
    const res = response();
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const req = request();
    Object.defineProperty(req, "method", { get: () => { throw new Error(`boom ${POLAR_TOKEN}`); } });
    await handler(req, res);
    expect(res.statusCode).toBe(502);
    expect(res.body).not.toContain(POLAR_TOKEN);
    expect(JSON.stringify(spy.mock.calls)).not.toContain(POLAR_TOKEN);
    spy.mockRestore();
  });
});

describe("isPolarCheckoutUrl (server)", () => {
  it("accepts https links on polar.sh and its subdomains only", () => {
    expect(isPolarCheckoutUrl("https://polar.sh/checkout/x")).toBe(true);
    expect(isPolarCheckoutUrl("https://buy.polar.sh/x")).toBe(true);
    expect(isPolarCheckoutUrl("https://sandbox.polar.sh/checkout/x")).toBe(true);
    for (const bad of ["http://polar.sh/x", "https://notpolar.sh/x", "https://polar.sh.evil.test/x", "https://user:pw@polar.sh/x", "javascript:alert(1)", "", null, 5]) {
      expect(isPolarCheckoutUrl(bad)).toBe(false);
    }
  });
});

describe("polarProductForPlan (Phase 127 addition to the Phase 126 helper)", () => {
  it("gives the one production product for basic and pro, in PKR", () => {
    expect(polarProductForPlan("basic", { POLAR_SERVER: "production" })).toEqual({
      provider: "polar", productId: BASIC, planId: "basic", billingInterval: "month", currency: "pkr",
    });
    expect(polarProductForPlan("pro", { POLAR_SERVER: "production" })?.productId).toBe(PRO);
  });

  it("gives nothing for other plans or a missing or wrong POLAR_SERVER", () => {
    for (const plan of ["enterprise", "free", "team", "", "constructor", "__proto__", undefined, null, 1]) {
      expect(polarProductForPlan(plan, { POLAR_SERVER: "production" })).toBeNull();
      expect(polarProductForPlan(plan, { POLAR_SERVER: "sandbox" })).toBeNull();
    }
    expect(polarProductForPlan("basic", {})).toBeNull();
    expect(polarProductForPlan("basic", { POLAR_SERVER: "live" })).toBeNull();
  });

  it("Phase 127b: gives the one sandbox product for basic and pro in the sandbox", () => {
    expect(polarProductForPlan("basic", { POLAR_SERVER: "sandbox" })).toEqual({
      provider: "polar_sandbox", productId: SB_BASIC, planId: "basic", billingInterval: "month", currency: "pkr",
    });
    expect(polarProductForPlan("pro", { POLAR_SERVER: "sandbox" })?.productId).toBe(SB_PRO);
    expect(Object.keys(POLAR_PRODUCTS.polar_sandbox).sort()).toEqual([SB_BASIC, SB_PRO].sort());
  });
});

describe("Phase 127d: every 401 / 503 explains itself (header + one log line), nothing secret", () => {
  const SECRETS = [USER_TOKEN, ANON_KEY, POLAR_TOKEN, USER_ID, "bad jwt"];
  const USER = "/auth/v1/user";
  const PLAN = "/rest/v1/rpc/my_plan";
  const cases: [string, string, number, Parameters<typeof run>, string, string][] = [
    ["no Authorization header", "no_token", 401, [{ auth: null }], "none", "none"],
    ["empty Authorization header", "no_token", 401, [{ auth: "" }], "none", "none"],
    ["Authorization not Bearer", "bad_token_shape", 401, [{ auth: "Basic abc" }], "none", "none"],
    ["Bearer with nothing after it", "bad_token_shape", 401, [{ auth: "Bearer " }], "none", "none"],
    ["token too long", "bad_token_shape", 401, [{ auth: `Bearer ${"a".repeat(9000)}` }], "none", "none"],
    ["Supabase 401", "supabase_rejected", 401, [{}, { user: { status: 401, body: { msg: "bad jwt" } } }], "401", USER],
    ["Supabase 403", "supabase_rejected", 401, [{}, { user: { status: 403, body: { msg: "bad jwt" } } }], "403", USER],
    ["Supabase 404", "supabase_rejected", 401, [{}, { user: { status: 404 } }], "404", USER],
    ["Supabase 200 without a user id", "supabase_no_user", 401, [{}, { user: { status: 200, body: {} } }], "200", USER],
    ["Supabase settings missing", "server_not_configured", 503, [{}, {}, { ...ENV, SUPABASE_URL: undefined }], "none", "none"],
    ["Polar setting missing", "polar_not_configured", 503, [{}, {}, { ...ENV, POLAR_ACCESS_TOKEN: undefined }], "none", "none"],
    ["Supabase did not answer", "supabase_unreachable", 503, [{}, { user: "throw" }], "none", USER],
    ["Supabase 500", "supabase_error", 503, [{}, { user: { status: 500 } }], "500", USER],
    ["Supabase 429", "supabase_error", 503, [{}, { user: { status: 429 } }], "429", USER],
    ["my_plan 500", "plan_unreadable", 503, [{}, { plan: { status: 500 } }], "500", PLAN],
    ["my_plan did not answer", "plan_unreadable", 503, [{}, { plan: "throw" }], "none", PLAN],
    ["my_plan answered no row", "plan_unreadable", 503, [{}, { plan: { status: 200, body: [] } }], "200", PLAN],
  ];

  it.each(cases)("%s -> %s", async (_name, reason, status, args, supabaseStatus, path) => {
    const { res, body, log, logged } = await run(...args);
    expect(res.statusCode).toBe(status);
    expect(res.headers[REASON_HEADER.toLowerCase()]).toBe(reason);
    // The body is exactly what it was before Phase 127d.
    expect(Object.keys(body).sort()).toEqual(["error", "message"]);
    expect(log.error).toHaveBeenCalledTimes(1);
    // Phase 127e: still ONE line; it now also names the host and path called (or none).
    const host = path === "none" ? "none" : "project.supabase.test";
    expect(log.error.mock.calls[0]).toEqual([
      `Polar checkout: ${status} reason=${reason} supabase_status=${supabaseStatus}` +
        ` supabase_host=${host} supabase_path=${path} supabase_code=none`,
    ]);
    for (const secret of SECRETS) {
      expect(res.body).not.toContain(secret);
      expect(logged).not.toContain(secret);
      expect(JSON.stringify(res.headers)).not.toContain(secret);
    }
  });

  it("a successful checkout and the other errors carry no reason header and log nothing new", async () => {
    const ok = await run();
    expect(ok.res.statusCode).toBe(200);
    expect(ok.res.headers[REASON_HEADER.toLowerCase()]).toBeUndefined();
    expect(ok.log.error).not.toHaveBeenCalled();
    const already = await run({}, { plan: { status: 200, body: [{ plan_id: "pro" }] } });
    expect(already.res.statusCode).toBe(409);
    expect(already.res.headers[REASON_HEADER.toLowerCase()]).toBeUndefined();
    const wrongPlan = await run({ body: { plan: "enterprise" } });
    expect(wrongPlan.res.statusCode).toBe(400);
    expect(wrongPlan.res.headers[REASON_HEADER.toLowerCase()]).toBeUndefined();
  });

  it("the VITE_ fallback still sends the anon key as apikey and the person's token as Bearer", async () => {
    const env = { ...ENV, SUPABASE_URL: undefined, SUPABASE_ANON_KEY: undefined, VITE_SUPABASE_URL: SUPABASE, VITE_SUPABASE_ANON_KEY: ANON_KEY };
    const { res, fetch } = await run({}, {}, env);
    expect(res.statusCode).toBe(200);
    const headers = (fetch.mock.calls[0][1] as RequestInit).headers as Record<string, string>;
    expect(headers.apikey).toBe(ANON_KEY);
    expect(headers.Authorization).toBe(`Bearer ${USER_TOKEN}`);
  });
});

describe("Phase 127e: the log line names the Supabase host, path and short error code, nothing secret", () => {
  const SECRETS = [USER_TOKEN, ANON_KEY, POLAR_TOKEN, USER_ID];
  const lineOf = (log: { error: ReturnType<typeof vi.fn> }) => String(log.error.mock.calls[0][0]);

  /** Runs the route with a fetch that answers EVERY URL with the given reply. */
  async function runAny(env: Record<string, string | undefined>, reply: { status: number; body?: unknown } | "throw") {
    const urls: string[] = [];
    const fetch = vi.fn(async (url: string) => {
      urls.push(url);
      if (reply === "throw") throw new TypeError("network down");
      return json(reply);
    });
    const log = { error: vi.fn() };
    const res = response();
    await handlePolarCheckout(request(), res, { fetch: fetch as unknown as typeof globalThis.fetch, env, log });
    return { res, log, urls, logged: JSON.stringify(log.error.mock.calls) };
  }

  it("a Supabase 404 with error_code logs host, path and that code only", async () => {
    const { res, log, logged } = await run({}, {
      user: { status: 404, body: { code: 404, error_code: "user_not_found", msg: `User ${USER_ID} not found for ${USER_TOKEN}` } },
    });
    expect(res.statusCode).toBe(401);
    expect(log.error).toHaveBeenCalledTimes(1);
    expect(lineOf(log)).toBe(
      "Polar checkout: 401 reason=supabase_rejected supabase_status=404" +
        " supabase_host=project.supabase.test supabase_path=/auth/v1/user supabase_code=user_not_found",
    );
    for (const secret of [...SECRETS, "not found for"]) expect(logged).not.toContain(secret);
  });

  it("a string 'code' is used when there is no error_code; a numeric code is not an error code", async () => {
    const a = await run({}, { user: { status: 403, body: { code: "bad_jwt", message: "invalid JWT" } } });
    expect(lineOf(a.log)).toMatch(/ supabase_code=bad_jwt$/);
    expect(a.logged).not.toContain("invalid JWT");
    const b = await run({}, { user: { status: 404, body: { code: 404, msg: "Not Found" } } });
    expect(lineOf(b.log)).toMatch(/ supabase_code=none$/);
    expect(b.logged).not.toContain("Not Found");
  });

  it("the gateway's 'no route' 404 (message only, no code) logs supabase_code=none", async () => {
    const { log, logged } = await run({}, { user: { status: 404, body: { message: "no Route matched with those values" } } });
    expect(lineOf(log)).toMatch(/ supabase_status=404 supabase_host=project\.supabase\.test supabase_path=\/auth\/v1\/user supabase_code=none$/);
    expect(logged).not.toContain("Route");
  });

  it.each([
    ["the person's token", USER_TOKEN],
    ["the anon key", ANON_KEY],
    ["the Polar token", POLAR_TOKEN],
    ["a word-only piece of the person's token", "eyJhbGciOiJIUzI1NiJ9"],
    ["a word-only Polar-shaped token", "polar_oat_abcDEF123"],
    ["a word-only Supabase key", "sb_publishable_abc123"],
    ["a word-only piece of the anon key", "anon"],
    ["spaces", "user not found"],
    ["a newline", "user_not_found\nreason=forged"],
    ["41 characters", "a".repeat(41)],
    ["punctuation", "code=1;x"],
    ["empty", ""],
  ])("an error_code holding %s is never logged (supabase_code=none)", async (_name, value) => {
    const { log, logged } = await run({}, { user: { status: 401, body: { error_code: value, code: value } } });
    expect(log.error).toHaveBeenCalledTimes(1);
    expect(lineOf(log)).toMatch(/ supabase_code=none$/);
    if (value) expect(logged).not.toContain(value);
    for (const secret of SECRETS) expect(logged).not.toContain(secret);
  });

  it("a body that is not JSON, an array, or empty gives supabase_code=none", async () => {
    for (const body of [`<html>${USER_TOKEN}</html>`, [{ error_code: "x" }], undefined]) {
      const { log, logged } = await run({}, { user: { status: 404, body } });
      expect(lineOf(log)).toMatch(/ supabase_code=none$/);
      expect(logged).not.toContain(USER_TOKEN);
      expect(logged).not.toContain("html");
    }
  });

  it("a 200 body (the user record) is never read for a code", async () => {
    const { log } = await run({}, { user: { status: 200, body: { error_code: "should_not_show", code: "nor_this" } } });
    expect(lineOf(log)).toBe(
      "Polar checkout: 401 reason=supabase_no_user supabase_status=200" +
        " supabase_host=project.supabase.test supabase_path=/auth/v1/user supabase_code=none",
    );
  });

  it("my_plan errors log the my_plan path and its code", async () => {
    const { log } = await run({}, { plan: { status: 404, body: { code: "PGRST202", message: "Could not find the function" } } });
    expect(lineOf(log)).toBe(
      "Polar checkout: 503 reason=plan_unreadable supabase_status=404" +
        " supabase_host=project.supabase.test supabase_path=/rest/v1/rpc/my_plan supabase_code=PGRST202",
    );
  });

  it("a base URL with an extra path shows that path in the log (a 404 cause made visible)", async () => {
    const env = { ...ENV, SUPABASE_URL: "https://abc.supabase.co/rest/v1/" };
    const { log, urls } = await runAny(env, { status: 404, body: { message: "no Route matched" } });
    expect(urls[0]).toBe("https://abc.supabase.co/rest/v1/auth/v1/user");
    expect(lineOf(log)).toMatch(/ supabase_host=abc\.supabase\.co supabase_path=\/rest\/v1\/auth\/v1\/user supabase_code=none$/);
  });

  it("a query string, #fragment, user:password and port never reach the log", async () => {
    for (const base of [
      "https://abc.supabase.co?apikey=QUERYSECRET",
      "https://abc.supabase.co#FRAGSECRET",
      "https://someone:PASSSECRET@abc.supabase.co:8443",
    ]) {
      const { log, logged } = await runAny({ ...ENV, SUPABASE_URL: base }, { status: 404 });
      expect(log.error).toHaveBeenCalledTimes(1);
      expect(lineOf(log)).toContain(" supabase_host=abc.supabase.co ");
      for (const secret of ["QUERYSECRET", "FRAGSECRET", "PASSSECRET", "someone", "8443", ...SECRETS]) {
        expect(logged).not.toContain(secret);
      }
    }
  });

  it("an unreachable Supabase still names host and path, with code none", async () => {
    const { log } = await runAny({ ...ENV, SUPABASE_URL: "https://abc.supabase.co" }, "throw");
    expect(lineOf(log)).toBe(
      "Polar checkout: 503 reason=supabase_unreachable supabase_status=none" +
        " supabase_host=abc.supabase.co supabase_path=/auth/v1/user supabase_code=none",
    );
  });

  it("the VITE_ fallback URL is the one named in the log", async () => {
    const env = { ...ENV, SUPABASE_URL: undefined, VITE_SUPABASE_URL: "https://viteproj.supabase.co/" };
    const { log, urls } = await runAny(env, { status: 404 });
    expect(urls[0]).toBe("https://viteproj.supabase.co/auth/v1/user");
    expect(lineOf(log)).toContain(" supabase_host=viteproj.supabase.co supabase_path=/auth/v1/user ");
  });

  it("supabaseErrorCode and calledUrlParts accept only the safe shapes", () => {
    expect(supabaseErrorCode({ error_code: "session_not_found" })).toBe("session_not_found");
    expect(supabaseErrorCode({ error_code: "bad value", code: "bad_jwt" })).toBe("bad_jwt");
    expect(supabaseErrorCode({ code: 404 })).toBe("none");
    expect(supabaseErrorCode(null)).toBe("none");
    expect(supabaseErrorCode("user_not_found")).toBe("none");
    expect(supabaseErrorCode({ error_code: "a".repeat(40) })).toBe("a".repeat(40));
    expect(supabaseErrorCode({ error_code: "secret_word" }, ["xx_secret_word_yy"])).toBe("none");
    expect(supabaseErrorCode({ error_code: "user_not_found" }, ["other", "", undefined])).toBe("user_not_found");
    expect(calledUrlParts(undefined)).toEqual({ host: "none", path: "none" });
    expect(calledUrlParts("not a url")).toEqual({ host: "invalid", path: "invalid" });
    expect(calledUrlParts("https://x.supabase.co/auth/v1/user?a=b")).toEqual({ host: "x.supabase.co", path: "/auth/v1/user" });
    expect(calledUrlParts("https://x.supabase.co/a%20b/auth/v1/user")).toEqual({ host: "x.supabase.co", path: "invalid" });
  });
});
