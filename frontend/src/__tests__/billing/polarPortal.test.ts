/**
 * Phase 130: POST /api/billing/polar-portal. Every network call is a fake: nothing reaches
 * Supabase or Polar, and no real setting is read (env is passed in).
 */
import { describe, expect, it, vi } from "vitest";
import { handlePolarPortal } from "../../../api/billing/polar-portal.js";

const USER_ID = "11111111-2222-4333-8444-555555555555";
const OTHER_ID = "99999999-2222-4333-8444-555555555555";
const SUPABASE = "https://project.supabase.test";
const PORTAL_URL = "https://polar.sh/noorfinance/portal?customer_session_token=PORTAL_SECRET";
const USER_TOKEN = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ0ZXN0In0.c2lnbmF0dXJl";
const POLAR_TOKEN = "polar_oat_TEST_SECRET";
const SERVICE_KEY = "service-role-TEST_SECRET";
const ENV: Record<string, string | undefined> = {
  SUPABASE_URL: SUPABASE,
  SUPABASE_ANON_KEY: "anon-key",
  SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY,
  POLAR_SERVER: "production",
  POLAR_ACCESS_TOKEN: POLAR_TOKEN,
};

type Reply = { status: number; body?: unknown } | "throw";
type Options = {
  method?: string;
  auth?: string | null;
  env?: Record<string, string | undefined>;
  user?: Reply;
  rows?: Reply;
  polar?: Reply;
  /** Extra things a browser might try to send. */
  extra?: Record<string, unknown>;
};

const active = (provider: string) => ({ provider, status: "active" });

async function run(options: Options = {}) {
  const answer = (reply: Reply) => {
    if (reply === "throw") throw new TypeError("network down");
    return new Response(JSON.stringify(reply.body ?? {}), { status: reply.status });
  };
  const fetch = vi.fn(async (url: string, _init: RequestInit) => {
    if (url === `${SUPABASE}/auth/v1/user`) return answer(options.user ?? { status: 200, body: { id: USER_ID } });
    if (url.startsWith(`${SUPABASE}/rest/v1/subscriptions?`)) {
      return answer(options.rows ?? { status: 200, body: [active("polar")] });
    }
    if (url.endsWith("/v1/customer-sessions/")) {
      return answer(options.polar ?? { status: 201, body: { id: "s1", token: "PORTAL_SECRET", customer_portal_url: PORTAL_URL } });
    }
    throw new Error(`unexpected URL ${url}`);
  });
  const log = { error: vi.fn() };
  const headers: Record<string, string> = {};
  const res = {
    statusCode: 0,
    setHeader: (name: string, value: string) => void (headers[name.toLowerCase()] = value),
    end: (text: string) => void (body = text),
  };
  let body = "";
  const auth = options.auth === undefined ? `Bearer ${USER_TOKEN}` : options.auth;
  const req = {
    method: options.method ?? "POST",
    headers: auth === null ? {} : { authorization: auth },
    ...options.extra,
  };
  await handlePolarPortal(req, res, {
    fetch: fetch as unknown as typeof globalThis.fetch,
    env: { ...ENV, ...options.env },
    log,
  });

  // True for every single case in this file.
  const logged = JSON.stringify(log.error.mock.calls);
  for (const secret of ["PORTAL_SECRET", "https://", USER_TOKEN, POLAR_TOKEN, SERVICE_KEY, USER_ID]) {
    expect(logged).not.toContain(secret);
  }
  expect(headers["cache-control"]).toBe("no-store");

  return {
    status: res.statusCode,
    reason: headers["x-billing-reason"],
    body: JSON.parse(body),
    logged,
    calls: fetch.mock.calls,
    polarCalls: fetch.mock.calls.filter(([url]) => url.includes("customer-sessions")),
  };
}

describe("login", () => {
  it.each([
    ["no token", { auth: null }, "no_token", 0],
    ["not a Bearer token", { auth: "Basic abc" }, "bad_token_shape", 0],
    ["a token Supabase refuses", { user: { status: 403 } }, "supabase_rejected", 1],
    ["an answer without a user", { user: { status: 200, body: {} } }, "supabase_no_user", 1],
  ] as [string, Options, string, number][])("%s -> 401", async (_name, options, reason, calls) => {
    const result = await run(options);
    expect([result.status, result.reason, result.calls.length]).toEqual([401, reason, calls]);
    expect(result.body.error).toBe("not_signed_in");
  });

  it("GET -> 405, nobody is asked", async () => {
    const result = await run({ method: "GET" });
    expect([result.status, result.calls.length]).toEqual([405, 0]);
  });
});

describe("whose subscription, and which", () => {
  it.each([
    ["a manual plan", [active("manual")], "production", 409, "manual_plan"],
    ["no row", [], "production", 404, "no_polar_subscription"],
    ["a sandbox row on production", [active("polar_sandbox")], "production", 404, "no_polar_subscription"],
    ["a production row on sandbox", [active("polar")], "sandbox", 404, "no_polar_subscription"],
    ["another provider", [active("lemonsqueezy")], "production", 404, "no_polar_subscription"],
    ["a live manual plan after an ended Polar one", [{ provider: "polar", status: "canceled" }, active("manual")], "production", 409, "manual_plan"],
  ])("%s -> refused, Polar not asked", async (_name, rows, server, status, reason) => {
    const result = await run({ rows: { status: 200, body: rows }, env: { POLAR_SERVER: server } });
    expect([result.status, result.reason, result.polarCalls.length]).toEqual([status, reason, 0]);
  });

  it("an ended Polar subscription still opens the portal (invoices)", async () => {
    expect((await run({ rows: { status: 200, body: [{ provider: "polar", status: "canceled" }] } })).status).toBe(200);
  });

  it("only the verified user id is used, whatever the browser sends", async () => {
    const result = await run({
      extra: { body: { user_id: OTHER_ID, external_customer_id: OTHER_ID }, query: { user_id: OTHER_ID }, url: `/?user_id=${OTHER_ID}` },
    });
    expect(result.status).toBe(200);
    expect(JSON.stringify(result.calls)).not.toContain(OTHER_ID);
    const lookup = new URL(result.calls[1][0]);
    expect(lookup.searchParams.get("user_id")).toBe(`eq.${USER_ID}`);
  });
});

describe("the portal link", () => {
  it.each([
    ["production", "polar", "https://api.polar.sh/v1/customer-sessions/"],
    ["sandbox", "polar_sandbox", "https://sandbox-api.polar.sh/v1/customer-sessions/"],
  ])("%s: asks Polar for the verified user and returns only the url", async (server, provider, url) => {
    const result = await run({ rows: { status: 200, body: [active(provider)] }, env: { POLAR_SERVER: server } });
    expect(result.status).toBe(200);
    expect(result.body).toEqual({ url: PORTAL_URL });
    expect(result.logged).toBe("[]");
    const [calledUrl, init] = result.polarCalls[0];
    expect(calledUrl).toBe(url);
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toEqual({ external_customer_id: USER_ID });
    expect(init.headers).toMatchObject({ Authorization: `Bearer ${POLAR_TOKEN}`, "Polar-Version": "2026-10" });
  });

  it.each([
    ["401", { status: 401 }, 503, "polar_token_scope"],
    ["403", { status: 403, body: { detail: "PORTAL_SECRET" } }, 503, "polar_token_scope"],
    ["422", { status: 422, body: { detail: "PORTAL_SECRET" } }, 502, "polar_error"],
    ["500", { status: 500 }, 502, "polar_error"],
    ["no answer", "throw", 502, "polar_unreachable"],
    ["no link", { status: 201, body: {} }, 502, "polar_bad_answer"],
    ["a link to another site", { status: 201, body: { customer_portal_url: "https://evil.test/PORTAL_SECRET" } }, 502, "polar_bad_answer"],
  ] as [string, Reply, number, string][])("Polar answers %s -> a plain error", async (_name, polar, status, reason) => {
    const result = await run({ polar });
    expect([result.status, result.reason]).toEqual([status, reason]);
    expect(Object.keys(result.body)).toEqual(["error", "message"]);
    expect(JSON.stringify(result.body)).not.toContain("PORTAL_SECRET");
    expect(result.logged).toContain(`reason=${reason}`);
  });
});

describe("settings and database problems -> 503", () => {
  it.each([
    ["no service key", { env: { SUPABASE_SERVICE_ROLE_KEY: "" } }, "server_not_configured"],
    ["no Polar token", { env: { POLAR_ACCESS_TOKEN: "" } }, "polar_not_configured"],
    ["unknown POLAR_SERVER", { env: { POLAR_SERVER: "live" } }, "polar_not_configured"],
    ["Supabase login check down", { user: "throw" }, "supabase_unreachable"],
    ["subscription lookup down", { rows: "throw" }, "subscription_unreadable"],
    ["subscription lookup refused", { rows: { status: 401 } }, "subscription_unreadable"],
  ] as [string, Options, string][])("%s", async (_name, options, reason) => {
    const result = await run(options);
    expect([result.status, result.reason, result.polarCalls.length]).toEqual([503, reason, 0]);
  });
});
