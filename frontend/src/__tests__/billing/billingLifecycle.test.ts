/**
 * Phase 131: the life of a subscription, as signed Polar messages sent through the real webhook
 * handler. The secret is made up and the database call is a fake. The database's own rules
 * (newest wins, duplicates, one live plan, grace) are checked by supabase/phase131/lifecycle_check.sql.
 */
import { createHmac } from "node:crypto";
import { Readable } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type BillingEventArgs, REASON_HEADER, handlePolarWebhook } from "../../../api/billing/polar-webhook.js";

const NOW = Date.parse("2026-12-03T12:00:00Z");
const KEY = Buffer.from("phase-131-fake-signing-key-bytes");
const SECRET = `whsec_${KEY.toString("base64")}`;
const SERVICE_KEY = "phase-131-fake-service-key";
const USER_ID = "11111111-2222-4333-8444-555555555555";
const PRODUCT = "62b21d7d-19aa-4660-8ef1-28c9767558c9";
const EMAIL = "buyer@example.invalid";
const PERIOD_END = "2027-01-01T08:00:00Z";
const ENV = {
  POLAR_WEBHOOK_SECRET: SECRET,
  POLAR_SERVER: "sandbox",
  SUPABASE_URL: "https://project.supabase.test",
  SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY,
};

const logged = vi.fn();
const signatures: string[] = [];
beforeEach(() => {
  logged.mockClear();
  signatures.length = 0;
  for (const method of ["log", "error", "warn", "info", "debug"] as const) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => void logged(...args));
  }
});
afterEach(() => {
  // Every test: one safe line per message, and nothing from the message or the settings.
  for (const call of logged.mock.calls) {
    expect(call).toHaveLength(1);
    expect(call[0]).toMatch(/^Polar webhook: type=[a-z_.]+ result=[a-z_]+ reason=[a-z_]+$/);
  }
  const all = JSON.stringify(logged.mock.calls);
  for (const value of [SECRET, SERVICE_KEY, USER_ID, PRODUCT, EMAIL, "sub-", "msg-", ...signatures]) {
    expect(all).not.toContain(value);
  }
  expect(logged).toHaveBeenCalledTimes(signatures.length);
  vi.restoreAllMocks();
});

/** Sends one signed message. `answer` is the database's result word, or an HTTP error status. */
async function send(type: string, data: Record<string, unknown>, answer: string | number = "applied", id = "msg-1") {
  const body = JSON.stringify({
    type: `subscription.${type}`,
    data: {
      id: "sub-1",
      status: "active",
      product_id: PRODUCT,
      customer: { external_id: USER_ID, email: EMAIL },
      created_at: "2026-11-01T08:00:00Z",
      modified_at: "2026-12-01T08:00:00.000001Z",
      current_period_end: PERIOD_END,
      cancel_at_period_end: false,
      past_due_at: null,
      ...data,
    },
  });
  const timestamp = String(NOW / 1000);
  const signature = createHmac("sha256", KEY).update(`${id}.${timestamp}.${body}`).digest("base64");
  signatures.push(signature);
  const req = Object.assign(Readable.from([Buffer.from(body)]), {
    method: "POST",
    headers: { "webhook-id": id, "webhook-timestamp": timestamp, "webhook-signature": `v1,${signature}` },
  });
  const headers: Record<string, string> = {};
  const res = {
    statusCode: 0,
    setHeader: (name: string, value: string) => void (headers[name] = value),
    end: () => {},
  };
  const fetch = vi.fn(async (_url: string, _init: RequestInit) =>
    typeof answer === "number" ? new Response("{}", { status: answer }) : new Response(JSON.stringify(answer)),
  );
  await handlePolarWebhook(req, res, { fetch: fetch as unknown as typeof globalThis.fetch, env: ENV, now: () => NOW });
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(fetch.mock.calls[0][0]).toBe("https://project.supabase.test/rest/v1/rpc/billing_apply_event");
  const args = JSON.parse(fetch.mock.calls[0][1].body as string) as BillingEventArgs;
  return { status: res.statusCode, reason: headers[REASON_HEADER], args, log: String(logged.mock.lastCall?.[0]) };
}

describe("billing lifecycle", () => {
  it("a) cancel at period end: active with the flag until the end, then canceled", async () => {
    const canceling = await send("canceled", { cancel_at_period_end: true });
    expect(canceling.status).toBe(200);
    expect(canceling.args).toEqual({
      p_provider: "polar_sandbox",
      p_event_id: "msg-1",
      p_event_type: "subscription.canceled",
      p_occurred_at: "2026-12-01T08:00:00.000001Z",
      p_provider_subscription_id: "sub-1",
      p_user_id: USER_ID,
      p_polar_product_id: PRODUCT,
      p_status: "active",
      p_current_period_end: PERIOD_END,
      p_cancel_at_period_end: true,
    });
    const ended = await send("revoked", { status: "canceled", cancel_at_period_end: true });
    expect(ended.args).toMatchObject({ p_status: "canceled", p_cancel_at_period_end: true });
  });

  it("b) past_due: the end date is when the payment failed, not the unpaid next period", async () => {
    const failedAt = "2026-12-01T08:05:00Z";
    for (const [type, modified_at] of [["past_due", failedAt], ["updated", "2026-12-03T08:05:00Z"]]) {
      const { args } = await send(type, { status: "past_due", past_due_at: failedAt, modified_at });
      expect(args).toMatchObject({ p_status: "past_due", p_current_period_end: failedAt, p_occurred_at: modified_at });
    }
    // Paid after all: the real end date is back, even if Polar still names the old failure.
    const paid = await send("active", { past_due_at: failedAt });
    expect(paid.args).toMatchObject({ p_status: "active", p_current_period_end: PERIOD_END });
  });

  it.each([null, undefined, "soon"])("b) past_due with past_due_at %s: the period end is used", async (past_due_at) => {
    const { args } = await send("past_due", { status: "past_due", past_due_at });
    expect(args.p_current_period_end).toBe(PERIOD_END);
  });

  it("c) unpaid is stored as canceled", async () => {
    expect((await send("updated", { status: "unpaid" })).args.p_status).toBe("canceled");
  });

  it("d) revoked is stored as canceled", async () => {
    expect((await send("revoked", { status: "canceled" })).args).toMatchObject({
      p_event_type: "subscription.revoked",
      p_status: "canceled",
    });
  });

  it("e) uncanceled: active, and the flag is sent as false (not left out)", async () => {
    expect((await send("uncanceled", {})).args).toMatchObject({ p_status: "active", p_cancel_at_period_end: false });
  });

  it("f) a late old message keeps its old time; the answer is 200 so Polar stops", async () => {
    const late = await send("updated", { modified_at: "2026-11-20T08:00:00.123456Z" }, "ignored_stale");
    expect(late.status).toBe(200);
    expect(late.args.p_occurred_at).toBe("2026-11-20T08:00:00.123456Z");
    expect(late.log).toContain("result=ignored_stale");
  });

  it("f) the same message twice carries the same event id; duplicate is 200", async () => {
    const first = await send("active", {}, "applied", "msg-same");
    const second = await send("active", {}, "duplicate", "msg-same");
    expect(second.args).toEqual(first.args);
    expect(second.args.p_event_id).toBe("msg-same");
    expect(second.status).toBe(200);
  });

  it("g) paused and resumed arrive as subscription.updated", async () => {
    expect((await send("updated", { status: "paused" })).args.p_status).toBe("paused");
    expect((await send("updated", { status: "active" })).args.p_status).toBe("active");
  });

  it("h) a second subscription keeps its own id, so the database can refuse it; 200", async () => {
    const second = await send("active", { id: "sub-2" }, "rejected");
    expect(second.args).toMatchObject({ p_provider_subscription_id: "sub-2", p_user_id: USER_ID });
    expect(second.status).toBe(200);
    expect(second.log).toContain("result=rejected");
  });

  it("i) sandbox messages are always marked as sandbox; an ignored person is 200", async () => {
    const ignored = await send("active", {}, "ignored_sandbox");
    expect(ignored.args.p_provider).toBe("polar_sandbox");
    expect(ignored.status).toBe(200);
  });

  it("a database failure is 500, so Polar sends the message again", async () => {
    const failed = await send("revoked", { status: "canceled" }, 503);
    expect(failed.status).toBe(500);
    expect(failed.reason).toBe("database_failed");
  });
});
