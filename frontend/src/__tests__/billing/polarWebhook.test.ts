/**
 * Phase 129: POST /api/billing/polar-webhook (frontend/api/billing/polar-webhook.js).
 * Messages are signed here with made-up secrets. Every database call is a fake and no real
 * setting is read (env is passed in).
 */
import { createHmac } from "node:crypto";
import { Readable } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import handler, {
  HANDLED_EVENTS,
  REASON_HEADER,
  type BillingEventArgs,
  handlePolarWebhook,
} from "../../../api/billing/polar-webhook.js";

const NOW = Date.parse("2026-12-03T12:00:00Z");
const NOW_SECONDS = NOW / 1000;
const USER_ID = "11111111-2222-4333-8444-555555555555";
const OTHER_ID = "99999999-2222-4333-8444-555555555555";
const PRODUCT = "91975944-394a-4261-b617-ff04996532ee";
const SUPABASE = "https://project.supabase.test";
const SERVICE_KEY = "service-key-test-value-never-print";
const EMAIL = "buyer@example.invalid";

// Two made-up secrets, one per Polar format, and the key each one stands for.
const NEW_KEY = Buffer.from("phase-129-fake-signing-key-bytes");
const NEW_SECRET = `whsec_${NEW_KEY.toString("base64")}`;
const OLD_SECRET = "whsec_phase-129-fake-older-secret-text";
const OLD_KEY = Buffer.from(OLD_SECRET, "utf8");

const ENV = Object.freeze({
  POLAR_WEBHOOK_SECRET: NEW_SECRET,
  POLAR_SERVER: "production",
  SUPABASE_URL: SUPABASE,
  SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY,
});

const subscription = (changes: Record<string, unknown> = {}) => ({
  id: "sub-1",
  status: "active",
  product_id: PRODUCT,
  customer_id: "polar-customer-1",
  customer: { external_id: USER_ID, email: EMAIL, name: "Test Buyer" },
  metadata: { user_id: USER_ID, plan: "basic" },
  created_at: "2026-11-01T08:00:00.000001Z",
  modified_at: "2026-12-01T09:30:00.123456Z",
  current_period_end: "2027-01-01T08:00:00Z",
  cancel_at_period_end: false,
  ...changes,
});

const message = (changes: Record<string, unknown> = {}, type = "subscription.updated") =>
  JSON.stringify({ type, timestamp: "2026-12-03T11:59:59Z", data: subscription(changes) });

function sign(body: string, key: Buffer = NEW_KEY, id = "msg_1", timestamp: number | string = NOW_SECONDS) {
  return `v1,${createHmac("sha256", key).update(`${id}.${timestamp}.${body}`).digest("base64")}`;
}

type Options = {
  body?: string;
  key?: Buffer;
  id?: string;
  timestamp?: number | string;
  /** Replaces or (undefined) removes headers after signing. */
  headers?: Record<string, string | undefined>;
  method?: string;
  env?: Record<string, string | undefined>;
  database?: () => Promise<Response>;
};

const answer = (result: unknown, status = 200) => async () => new Response(JSON.stringify(result), { status });

let logged: ReturnType<typeof vi.fn>;
beforeEach(() => {
  logged = vi.fn();
  for (const method of ["log", "error", "warn", "info", "debug"] as const) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      logged(...args);
    });
  }
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

function response() {
  const headers: Record<string, string> = {};
  const res = {
    statusCode: 0,
    body: "",
    headers,
    setHeader(name: string, value: string) {
      headers[name] = value;
    },
    end(text: string) {
      res.body = text;
    },
  };
  return res;
}

function request(options: Options = {}) {
  const body = options.body ?? message();
  const id = options.id ?? "msg_1";
  const timestamp = options.timestamp ?? NOW_SECONDS;
  return Object.assign(Readable.from([Buffer.from(body)]), {
    method: options.method ?? "POST",
    headers: {
      "webhook-id": id,
      "webhook-timestamp": String(timestamp),
      "webhook-signature": sign(body, options.key, id, timestamp),
      ...options.headers,
    } as Record<string, string | undefined>,
  });
}

async function run(options: Options = {}) {
  const fetch = vi.fn(async (_url: string, _init: RequestInit) => (options.database ?? answer("applied"))());
  const res = response();
  await handlePolarWebhook(request(options), res, {
    fetch: fetch as unknown as typeof globalThis.fetch,
    env: options.env ?? ENV,
    now: () => NOW,
  });
  const args = fetch.mock.calls.map(([, init]) => JSON.parse(init.body as string) as BillingEventArgs);
  return { status: res.statusCode, reason: res.headers[REASON_HEADER], res, fetch, args, logs: JSON.stringify(logged.mock.calls) };
}

describe("polar-webhook: signature", () => {
  it("accepts a valid signature (newer secret: base64 after whsec_)", async () => {
    const { status, fetch } = await run();
    expect(status).toBe(200);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("accepts a valid signature (older secret: the whole text as UTF-8)", async () => {
    const { status, fetch } = await run({ key: OLD_KEY, env: { ...ENV, POLAR_WEBHOOK_SECRET: OLD_SECRET } });
    expect(status).toBe(200);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("accepts the older scheme for a secret that also decodes as base64", async () => {
    expect((await run({ key: Buffer.from(NEW_SECRET, "utf8") })).status).toBe(200);
  });

  it("accepts if any of several signatures matches", async () => {
    const body = message();
    const signature = `v1,short v1a,other ${sign(body, Buffer.from("wrong"))} ${sign(body)}`;
    expect((await run({ body, headers: { "webhook-signature": signature } })).status).toBe(200);
  });

  it.each<[string, string, Options]>([
    ["wrong secret", "bad_signature", { key: Buffer.from("some other key") }],
    ["tampered body", "bad_signature", { body: message({ status: "canceled" }), headers: { "webhook-signature": sign(message()) } }],
    ["another message's id", "bad_signature", { headers: { "webhook-id": "msg_2" } }],
    ["signature without v1", "bad_signature", { headers: { "webhook-signature": sign(message()).slice(3) } }],
    ["no id header", "no_signature_headers", { headers: { "webhook-id": undefined } }],
    ["no timestamp header", "no_signature_headers", { headers: { "webhook-timestamp": undefined } }],
    ["no signature header", "no_signature_headers", { headers: { "webhook-signature": undefined } }],
    ["old timestamp", "bad_timestamp", { timestamp: NOW_SECONDS - 301 }],
    ["future timestamp", "bad_timestamp", { timestamp: NOW_SECONDS + 301 }],
    ["timestamp that is not a number", "bad_timestamp", { timestamp: "soon" }],
  ])("%s -> 401 %s, database not called", async (_name, reason, options) => {
    const result = await run(options);
    expect(result.status).toBe(401);
    expect(result.reason).toBe(reason);
    expect(result.res.body).toBe('{"ok":false}');
    expect(result.fetch).not.toHaveBeenCalled();
  });

  it("accepts a timestamp that is exactly 5 minutes old", async () => {
    expect((await run({ timestamp: NOW_SECONDS - 300 })).status).toBe(200);
  });
});

describe("polar-webhook: method and settings", () => {
  it.each(["GET", "PUT", "DELETE"])("%s -> 405", async (method) => {
    const { status, res, fetch } = await run({ method });
    expect(status).toBe(405);
    expect(res.headers.Allow).toBe("POST");
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each<[string, string | undefined, string]>([
    ["POLAR_WEBHOOK_SECRET", undefined, "server_not_configured"],
    ["POLAR_WEBHOOK_SECRET", "  ", "server_not_configured"],
    ["POLAR_WEBHOOK_SECRET", "whsec_", "server_not_configured"],
    ["SUPABASE_URL", undefined, "server_not_configured"],
    ["SUPABASE_SERVICE_ROLE_KEY", undefined, "server_not_configured"],
    ["POLAR_SERVER", undefined, "polar_not_configured"],
    ["POLAR_SERVER", "Production", "polar_not_configured"],
  ])("%s = %j -> 503 %s", async (name, value, reason) => {
    const result = await run({ env: { ...ENV, [name]: value } });
    expect(result.status).toBe(503);
    expect(result.reason).toBe(reason);
    expect(result.fetch).not.toHaveBeenCalled();
  });

  it.each([["production", "polar"], ["sandbox", "polar_sandbox"]])("POLAR_SERVER=%s -> provider %s", async (server, provider) => {
    expect((await run({ env: { ...ENV, POLAR_SERVER: server } })).args[0].p_provider).toBe(provider);
  });

  it("the exported route fails closed without its settings", async () => {
    vi.stubEnv("POLAR_WEBHOOK_SECRET", "");
    const res = response();
    await handler(request(), res);
    expect(res.statusCode).toBe(503);
  });
});

describe("polar-webhook: what is sent to the database", () => {
  it.each(HANDLED_EVENTS)("%s -> the right arguments, as service role", async (type) => {
    const { status, fetch, args } = await run({ body: message({}, type), id: "msg_abc" });
    expect(status).toBe(200);
    expect(args).toEqual([
      {
        p_provider: "polar",
        p_event_id: "msg_abc",
        p_event_type: type,
        p_occurred_at: "2026-12-01T09:30:00.123456Z",
        p_provider_subscription_id: "sub-1",
        p_user_id: USER_ID,
        p_polar_product_id: PRODUCT,
        p_status: "active",
        p_current_period_end: "2027-01-01T08:00:00Z",
        p_cancel_at_period_end: false,
      },
    ]);
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe(`${SUPABASE}/rest/v1/rpc/billing_apply_event`);
    expect(init.headers).toMatchObject({ apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` });
  });

  it.each([
    ["trialing", "trialing"],
    ["active", "active"],
    ["past_due", "past_due"],
    ["paused", "paused"],
    ["canceled", "canceled"],
    ["unpaid", "canceled"],
  ])("status %s -> %s", async (polar, ours) => {
    expect((await run({ body: message({ status: polar }, "subscription.revoked") })).args[0].p_status).toBe(ours);
  });

  it.each(["incomplete", "incomplete_expired", "trial_ended", "something_new", "toString", null])(
    "status %s -> 200, nothing written, reason logged",
    async (status) => {
      const result = await run({ body: message({ status }) });
      expect(result.status).toBe(200);
      expect(result.fetch).not.toHaveBeenCalled();
      expect(result.logs).toContain("reason=status_not_mapped");
    },
  );

  it("occurred_at is the subscription's own time, not the delivery time", async () => {
    const at = async (changes: Record<string, unknown>) => (await run({ body: message(changes) })).args[0].p_occurred_at;
    expect(await at({})).toBe("2026-12-01T09:30:00.123456Z");
    expect(await at({ modified_at: null })).toBe("2026-11-01T08:00:00.000001Z");
    expect(await at({ modified_at: null, created_at: "yesterday" })).toBe("2026-12-03T12:00:00.000Z");
  });

  it("after unpaid, a later active message is accepted as newer; a late old one is not", async () => {
    // A tiny copy of the Phase 128 "newest wins" rule. The real one is tested in
    // supabase/phase129/verify.sql (tests 05, 06 and 07).
    const stored = { at: "", status: "" };
    const deliver = async (id: string, status: string, modified_at: string) => {
      const { args } = await run({ id, body: message({ status, modified_at }) });
      if (args[0].p_occurred_at >= stored.at) Object.assign(stored, { at: args[0].p_occurred_at, status: args[0].p_status });
      return stored.status;
    };
    expect(await deliver("m1", "unpaid", "2026-12-01T10:00:00.000002Z")).toBe("canceled");
    expect(await deliver("m2", "active", "2026-12-01T10:00:00.000001Z")).toBe("canceled");
    expect(await deliver("m3", "active", "2026-12-01T10:00:00.000003Z")).toBe("active");
  });

  it("the plan is never taken from metadata or a name", async () => {
    const { args } = await run({
      body: message({ metadata: { user_id: USER_ID, plan: "enterprise" }, product: { id: "other", name: "Enterprise" } }),
    });
    expect(args[0].p_polar_product_id).toBe(PRODUCT);
    expect(JSON.stringify(args[0])).not.toMatch(/enterprise/i);
  });

  it("falls back to product.id and metadata.user_id, and prefers external_id", async () => {
    const fallback = await run({ body: message({ product_id: undefined, product: { id: PRODUCT }, customer: { external_id: null } }) });
    expect(fallback.args[0]).toMatchObject({ p_polar_product_id: PRODUCT, p_user_id: USER_ID });
    const both = await run({ body: message({ metadata: { user_id: OTHER_ID } }) });
    expect(both.args[0].p_user_id).toBe(USER_ID);
  });

  it.each<[string, Record<string, unknown>]>([
    ["not a uuid", { customer: { external_id: "someone" } }],
    ["missing", { customer: {}, metadata: {} }],
    ["without customer or metadata", { customer: null, metadata: null }],
  ])("user id %s -> 200, database not called", async (_name, changes) => {
    const result = await run({ body: message(changes) });
    expect(result.status).toBe(200);
    expect(result.fetch).not.toHaveBeenCalled();
    expect(result.logs).toContain("reason=no_valid_user_id");
  });

  it.each(["order.paid", "subscription.migrated", "customer.updated"])("%s -> 200, nothing to do", async (type) => {
    const result = await run({ body: message({}, type) });
    expect(result.status).toBe(200);
    expect(result.fetch).not.toHaveBeenCalled();
    expect(result.logs).toContain(`type=${type} result=skipped reason=unhandled_event_type`);
  });

  it.each(["null", "[]", '"text"', '{"type":"subscription.updated"}'])("signed but odd JSON %s -> 200, nothing written", async (body) => {
    const result = await run({ body });
    expect(result.status).toBe(200);
    expect(result.fetch).not.toHaveBeenCalled();
  });

  it("signed but not JSON, or an empty or huge body -> 400", async () => {
    expect((await run({ body: "{oops" })).reason).toBe("invalid_json");
    expect((await run({ body: "" })).reason).toBe("unreadable_body");
    expect((await run({ body: "x".repeat(1_000_001) })).reason).toBe("unreadable_body");
  });
});

describe("polar-webhook: what the database answers", () => {
  it.each([
    "applied",
    "duplicate",
    "ignored_stale",
    "ignored_sandbox",
    "ignored_unknown_user",
    "ignored_unknown_product",
    "ignored_unhandled_type",
    "rejected",
  ])("%s -> 200", async (result) => {
    const { status, logs } = await run({ database: answer(result) });
    expect(status).toBe(200);
    expect(logs).toContain(`type=subscription.updated result=${result} `);
  });

  it.each<[string, string, () => Promise<Response>]>([
    ["HTTP error", "database_failed", answer({ message: EMAIL }, 500)],
    ["permission refused", "database_failed", answer({ code: "42501" }, 403)],
    ["unexpected answer", "database_failed", answer(null)],
    ["no connection", "database_failed", async () => { throw new TypeError("network down"); }],
    ["timeout", "database_timeout", async () => { throw new DOMException("timed out", "TimeoutError"); }],
  ])("%s -> 500 %s, so Polar tries again", async (_name, reason, database) => {
    const result = await run({ database });
    expect(result.status).toBe(500);
    expect(result.reason).toBe(reason);
  });
});

describe("polar-webhook: logs", () => {
  it("never hold the secret, signature, body, ids or customer details", async () => {
    const signature = sign(message()).slice(3);
    await run();
    await run({ body: message({ status: "incomplete" }) });
    await run({ body: message({ customer: { external_id: "someone", email: EMAIL } }) });
    await run({ body: message({}, `${EMAIL} injected\nline`) });
    await run({ key: Buffer.from("some other key") });
    await run({ body: "{oops" });
    await run({ database: answer({ message: `${EMAIL} ${SERVICE_KEY}` }, 500) });
    const calls = logged.mock.calls as unknown[][];
    expect(calls).toHaveLength(7);
    for (const call of calls) {
      expect(call).toHaveLength(1);
      expect(call[0]).toMatch(/^Polar webhook: type=[a-z_.]+ result=[a-z_]+ reason=[a-z_]+$/);
    }
    const all = JSON.stringify(calls);
    for (const value of [NEW_SECRET, signature, SERVICE_KEY, EMAIL, USER_ID, PRODUCT, "sub-1", "msg_1", "polar-customer-1"]) {
      expect(all).not.toContain(value);
    }
  });
});
