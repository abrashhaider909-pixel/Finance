/** The pure idle rules: settings, phases from timestamps, the busy hold and the shared clock. */
import { afterEach, describe, expect, it } from "vitest";
import {
  BUSY_CAP_MS,
  BUSY_HEARTBEAT_MS,
  beginBusy,
  busySince,
  holdUntilFor,
  idlePhase,
  idleSessionKey,
  readActivity,
  resetBusyForTests,
  resolveIdleLimitMs,
  trackBusy,
  writeActivity,
} from "../../lib/idle";

const MIN = 60_000;

afterEach(() => resetBusyForTests());

describe("resolveIdleLimitMs", () => {
  it("defaults to 30 minutes when unset or invalid", () => {
    for (const raw of [undefined, "", "  ", "abc", "0", "-10", null]) expect(resolveIdleLimitMs(raw)).toBe(30 * MIN);
  });
  it("uses the configured minutes", () => {
    expect(resolveIdleLimitMs("15")).toBe(15 * MIN);
    expect(resolveIdleLimitMs(45)).toBe(45 * MIN);
  });
  it("never goes below 5 minutes", () => {
    expect(resolveIdleLimitMs("1")).toBe(5 * MIN);
    expect(resolveIdleLimitMs("4.9")).toBe(5 * MIN);
  });
});

describe("idlePhase", () => {
  const limitMs = 30 * MIN;
  const at = (now: number, extra: { holdUntil?: number } = {}) => idlePhase({ now, lastActivity: 0, limitMs, ...extra });

  it("is active until one minute before the limit", () => {
    expect(at(29 * MIN - 1)).toEqual({ kind: "active" });
  });
  it("warns in the last minute with a seconds countdown", () => {
    expect(at(29 * MIN)).toEqual({ kind: "warning", secondsLeft: 60 });
    expect(at(29 * MIN + 30_500)).toEqual({ kind: "warning", secondsLeft: 30 });
  });
  it("expires at the limit", () => {
    expect(at(30 * MIN)).toEqual({ kind: "expired" });
  });
  it("is decided by the clock alone, so a long sleep expires at once", () => {
    expect(at(8 * 60 * MIN)).toEqual({ kind: "expired" });
  });
  it("a busy hold keeps the session active and gives the full warning after it ends", () => {
    expect(at(40 * MIN, { holdUntil: 40 * MIN + 10_000 })).toEqual({ kind: "active" });
    expect(at(40 * MIN + 10_000, { holdUntil: 40 * MIN + 10_000 })).toEqual({ kind: "warning", secondsLeft: 60 });
    expect(at(41 * MIN + 10_000, { holdUntil: 40 * MIN + 10_000 })).toEqual({ kind: "expired" });
  });
});

describe("busy rule", () => {
  it("tracks the oldest running job and releases it when done", async () => {
    let finish: () => void = () => undefined;
    const job = trackBusy(new Promise<void>((resolve) => { finish = resolve; }));
    expect(busySince()).not.toBeNull();
    finish();
    await job;
    expect(busySince()).toBeNull();
  });
  it("releases the job when it fails", async () => {
    await expect(trackBusy(Promise.reject(new Error("boom")))).rejects.toThrow("boom");
    expect(busySince()).toBeNull();
  });
  it("the end function is safe to call twice", () => {
    const end = beginBusy(100);
    beginBusy(200);
    end();
    end();
    expect(busySince()).toBe(200);
  });
  it("holds in short heartbeats and stops at the 5-minute cap", () => {
    expect(holdUntilFor(1_000, null)).toBeNull();
    expect(holdUntilFor(1_000, 0)).toBe(1_000 + BUSY_HEARTBEAT_MS);
    expect(holdUntilFor(BUSY_CAP_MS - 5_000, 0)).toBe(BUSY_CAP_MS);
    expect(holdUntilFor(BUSY_CAP_MS, 0)).toBeNull();
  });
});

describe("shared clock", () => {
  it("only moves forward, so the newest activity in any tab wins", () => {
    writeActivity("s1", 5_000);
    writeActivity("s1", 3_000);
    expect(readActivity("s1")).toBe(5_000);
    writeActivity("s1", 9_000);
    expect(readActivity("s1")).toBe(9_000);
  });
  it("keeps one clock per session", () => {
    writeActivity("s1", 5_000);
    expect(readActivity("s2")).toBeNull();
  });
  it("uses the session_id claim of the access token, else the user id", () => {
    const token = `h.${btoa(JSON.stringify({ session_id: "sess-42" })).replace(/=+$/, "")}.sig`;
    expect(idleSessionKey(token, "user-1")).toBe("sess-42");
    expect(idleSessionKey("not-a-jwt", "user-1")).toBe("user:user-1");
    expect(idleSessionKey(null, "user-1")).toBe("user:user-1");
  });
});
