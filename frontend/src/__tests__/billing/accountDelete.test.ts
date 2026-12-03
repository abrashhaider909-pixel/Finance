/**
 * Phase 134: POST /api/account/delete. Every network call is a fake: nothing reaches Supabase,
 * and no real setting is read (env is passed in).
 */
import { describe, expect, it, vi } from "vitest";
import { handleAccountDelete } from "../../../api/account/delete.js";

const USER_ID = "11111111-2222-4333-8444-555555555555";
const OTHER_ID = "99999999-2222-4333-8444-555555555555";
const ORG = "aaaaaaaa-2222-4333-8444-555555555555";
const ORG_2 = "bbbbbbbb-2222-4333-8444-555555555555";
const EMAIL = "person@example.test";
const SUPABASE = "https://project.supabase.test";
const SERVICE_KEY = "service-role-TEST_SECRET";
const tokenWith = (aal: string) => `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({ aal })).toString("base64url")}.c2ln`;
const ENV = { SUPABASE_URL: SUPABASE, SUPABASE_ANON_KEY: "anon-key", SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY };

type Reply = { status: number; body?: unknown } | "throw";
type Options = {
  method?: string;
  auth?: string | null;
  env?: Record<string, string | undefined>;
  /** What the browser sends, as text. */
  body?: string;
  user?: Reply;
  subscriptions?: Reply;
  owned?: Reply;
  otherOwners?: Reply;
  profile?: Reply;
  remove?: Reply;
  invitations?: Reply;
};

const ok = (body: unknown): Reply => ({ status: 200, body });
const person = (extra: object = {}) => ok({ id: USER_ID, email: EMAIL, ...extra });

async function run(options: Options = {}) {
  const fetch = vi.fn(async (address: string, init: RequestInit) => {
    const url = new URL(address);
    const reply = ((): Reply => {
      switch (`${init.method} ${url.pathname}`) {
        case "GET /auth/v1/user": return options.user ?? person();
        case "GET /rest/v1/subscriptions": return options.subscriptions ?? ok([]);
        case "GET /rest/v1/memberships":
          return url.searchParams.get("user_id") === `eq.${USER_ID}` ? options.owned ?? ok([]) : options.otherOwners ?? ok([]);
        case "DELETE /rest/v1/profiles": return options.profile ?? ok([]);
        case `DELETE /auth/v1/admin/users/${USER_ID}`: return options.remove ?? ok({});
        case "PATCH /rest/v1/invitations": return options.invitations ?? ok([]);
        default: throw new Error(`unexpected call ${init.method} ${address}`);
      }
    })();
    if (reply === "throw") throw new TypeError(`network down for ${EMAIL}`);
    return new Response(JSON.stringify(reply.body ?? {}), { status: reply.status });
  });
  const log = { error: vi.fn() };
  const headers: Record<string, string> = {};
  let text = "";
  const res = {
    statusCode: 0,
    setHeader: (name: string, value: string) => void (headers[name.toLowerCase()] = value),
    end: (value: string) => void (text = value),
  };
  const auth = options.auth === undefined ? `Bearer ${tokenWith("aal1")}` : options.auth;
  const req = {
    method: options.method ?? "POST",
    headers: auth === null ? {} : { authorization: auth },
    async *[Symbol.asyncIterator]() {
      yield Buffer.from(options.body ?? JSON.stringify({ email: EMAIL }));
    },
  };
  await handleAccountDelete(req, res, {
    fetch: fetch as unknown as typeof globalThis.fetch,
    env: { ...ENV, ...options.env },
    log,
  });

  // True for every single case in this file.
  const logged: string[] = log.error.mock.calls.map((call) => call.join(" "));
  for (const line of logged) {
    expect(line).toMatch(/^Account delete: (\d{3}|cleanup) reason=[a-z_]+ upstream_status=(\d{3}|none)$/);
  }
  expect(headers["cache-control"]).toBe("no-store");
  for (const secret of [SERVICE_KEY, EMAIL, USER_ID]) expect(text).not.toContain(secret);

  const calls = fetch.mock.calls.map(([url, init]) => ({ url, init }));
  const changes = calls.filter(({ init }) => init.method !== "GET");
  return { status: res.statusCode, body: JSON.parse(text), logged, calls, changes };
}

/** Refused, and nothing at all was changed. */
async function expectRefused(options: Options, status: number, error: string) {
  const result = await run(options);
  expect([result.status, result.body.error, result.changes]).toEqual([status, error, []]);
  expect(Object.keys(result.body)).toEqual(["error", "message"]);
  expect(result.logged).toHaveLength(1);
  return result;
}

describe("who is asking", () => {
  it.each(["GET", "DELETE", "PUT"])("%s -> 405, nobody is asked", async (method) => {
    expect((await expectRefused({ method }, 405, "method_not_allowed")).calls).toEqual([]);
  });

  it.each([
    ["no login", { auth: null }],
    ["not a Bearer token", { auth: "Basic abc" }],
    ["a token Supabase refuses", { user: { status: 403 } }],
    ["an answer without a user", { user: ok({}) }],
  ] as [string, Options][])("%s -> 401", async (_name, options) => void (await expectRefused(options, 401, "not_signed_in")));

  it("an authenticator app without a code -> 403; with a code -> deleted", async () => {
    const user = person({ factors: [{ status: "verified" }] });
    await expectRefused({ user }, 403, "two_step_required");
    expect((await run({ user, auth: `Bearer ${tokenWith("aal2")}` })).status).toBe(200);
  });

  it.each([
    ["another email", JSON.stringify({ email: "other@example.test" })],
    ["other letter case", JSON.stringify({ email: EMAIL.toUpperCase() })],
    ["an extra user id", JSON.stringify({ email: EMAIL, user_id: OTHER_ID })],
    ["no email", "{}"],
    ["null", "null"],
    ["not JSON", "email=person@example.test"],
    ["a huge body", JSON.stringify({ email: "x".repeat(5000) })],
  ])("body with %s -> 400", async (_name, body) => void (await expectRefused({ body }, 400, "email_mismatch")));

  it("an account without an email can never be confirmed", async () => {
    for (const email of [undefined, ""]) {
      await expectRefused({ user: person({ email }), body: JSON.stringify({ email }) }, 400, "email_mismatch");
    }
  });
});

describe("what blocks it", () => {
  const providers = ["polar", "polar_sandbox", "manual", "lemonsqueezy"];
  const statuses = ["trialing", "active", "past_due", "paused"];
  it.each(providers.flatMap((provider) => statuses.map((status) => [provider, status])))(
    "a %s subscription that is %s -> 409",
    async (provider, status) => {
      const subscriptions = ok([{ provider, status: "expired" }, { provider, status }]);
      const result = await expectRefused({ subscriptions }, 409, "active_subscription");
      expect(result.body.message).toContain("Cancel it under Billing first");
      const asked = new URL(result.calls[1].url).searchParams;
      // Only this person's rows, and no filter that could leave a provider out.
      expect([...asked.keys()]).toEqual(["select", "user_id"]);
      expect(asked.get("user_id")).toBe(`eq.${USER_ID}`);
    },
  );

  it("the only owner of one organization out of two -> 409", async () => {
    const owned = ok([{ organization_id: ORG }, { organization_id: ORG_2 }]);
    const result = await expectRefused({ owned, otherOwners: ok([{ organization_id: ORG }]) }, 409, "sole_owner");
    const asked = new URL(result.calls.at(-1)!.url).searchParams;
    expect(asked.get("organization_id")).toBe(`in.(${ORG},${ORG_2})`);
    expect(asked.get("user_id")).toBe(`neq.${USER_ID}`);
    expect(asked.get("role")).toBe("eq.owner");
  });

  it.each([
    ["no service key", { env: { SUPABASE_SERVICE_ROLE_KEY: "" } }, "not_configured"],
    ["login check down", { user: "throw" }, "unavailable"],
    ["subscriptions unreadable", { subscriptions: { status: 500 } }, "unavailable"],
    ["subscriptions down", { subscriptions: "throw" }, "unavailable"],
    ["memberships unreadable", { owned: { status: 401 } }, "unavailable"],
    ["other owners unreadable", { owned: ok([{ organization_id: ORG }]), otherOwners: "throw" }, "unavailable"],
  ] as [string, Options, string][])("%s -> 503", async (_name, options, error) => void (await expectRefused(options, 503, error)));
});

describe("deleting", () => {
  it.each([
    ["a person with nothing", {}],
    ["ended subscriptions", { subscriptions: ok([{ status: "canceled" }, { status: "expired" }]) }],
    ["an organization with a second owner", { owned: ok([{ organization_id: ORG }]), otherOwners: ok([{ organization_id: ORG }]) }],
  ] as [string, Options][])("%s: deletes exactly this person", async (_name, options) => {
    const result = await run(options);
    expect([result.status, result.body, result.logged]).toEqual([200, { ok: true }, []]);
    const [profile, removed, invitations] = result.changes;
    expect(result.changes).toHaveLength(3);
    // The profile first: the live table is not linked to the login, so nothing else deletes it.
    expect(profile.url).toBe(`${SUPABASE}/rest/v1/profiles?id=eq.${USER_ID}`);
    expect(removed.url).toBe(`${SUPABASE}/auth/v1/admin/users/${USER_ID}`);
    expect(removed.init.headers).toMatchObject({ apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` });
    expect(removed.init.body).toBeUndefined();
    // The address is removed from invitations, and only from this person's.
    expect(new URL(invitations.url).search).toBe(`?email=eq.${encodeURIComponent(EMAIL)}`);
    expect(JSON.parse(invitations.init.body as string)).toEqual({
      email: expect.stringMatching(/^deleted-[0-9a-f-]{36}@deleted\.invalid$/),
    });
  });

  it.each([
    ["refuses", { status: 500, body: { msg: `${EMAIL} ${USER_ID}` } }, "supabase_error upstream_status=500"],
    ["does not answer", "throw", "supabase_unreachable upstream_status=none"],
  ] as [string, Reply, string][])("the admin API %s -> 502, invitations untouched", async (_name, remove, reason) => {
    const result = await run({ remove });
    expect([result.status, result.body.error]).toEqual([502, "delete_failed"]);
    expect(result.logged).toEqual([`Account delete: 502 reason=${reason}`]);
    expect(result.changes.some(({ url }) => url.includes("invitations"))).toBe(false);
  });

  it.each([
    ["is refused", { status: 409 }, "profile_error upstream_status=409"],
    ["gets no answer", "throw", "profile_unreachable upstream_status=none"],
  ] as [string, Reply, string][])("deleting the profile %s -> 502, the login is not touched", async (_name, profile, reason) => {
    const result = await run({ profile });
    expect([result.status, result.body.error]).toEqual([502, "delete_failed"]);
    expect(result.logged).toEqual([`Account delete: 502 reason=${reason}`]);
    expect(result.changes).toHaveLength(1);
  });

  it.each([
    ["refused", { status: 500 }, "500"],
    ["no answer", "throw", "none"],
  ] as [string, Reply, string][])("invitations clean-up %s: logged, still deleted", async (_name, invitations, status) => {
    const result = await run({ invitations });
    expect([result.status, result.body]).toEqual([200, { ok: true }]);
    expect(result.logged).toEqual([`Account delete: cleanup reason=invitations_left upstream_status=${status}`]);
  });
});
