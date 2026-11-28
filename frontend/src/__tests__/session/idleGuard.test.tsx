/**
 * IdleSessionGuard with fake timers and a faked clock. useAuth and
 * BroadcastChannel are faked for this file; the idle rules are the real code.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import type { ReactNode } from "react";
import { page } from "../helpers/page";

const MIN = 60_000;
const LIMIT = 30 * MIN;
const START = new Date("2026-11-28T09:00:00Z").getTime();
const TOKEN = `h.${btoa(JSON.stringify({ session_id: "sess-1" })).replace(/=+$/, "")}.sig`;

const fake = vi.hoisted(() => ({
  auth: {} as Record<string, unknown>,
  signOutCalls: [] as unknown[],
}));

function signedIn() {
  fake.auth = {
    user: { id: "user-1", email: "person@example.test" },
    session: { access_token: TOKEN },
    loading: false,
    signOut: async (scope?: unknown) => {
      fake.signOutCalls.push(scope);
    },
  };
}

vi.mock("../../context/AuthContext", () => ({
  AuthProvider: ({ children }: { children: ReactNode }) => children,
  useAuth: () => fake.auth,
}));

/** In-memory BroadcastChannel: delivers to the other instances with the same name. */
class FakeChannel {
  static open: FakeChannel[] = [];
  onmessage: ((event: MessageEvent) => void) | null = null;
  constructor(public name: string) {
    FakeChannel.open.push(this);
  }
  postMessage(data: unknown) {
    for (const other of FakeChannel.open) {
      if (other !== this && other.name === this.name) other.onmessage?.({ data } as MessageEvent);
    }
  }
  close() {
    FakeChannel.open = FakeChannel.open.filter((channel) => channel !== this);
  }
}

import IdleSessionGuard from "../../components/IdleSessionGuard";
import { SIGNED_OUT_EVENT } from "../../components/DeviceDataNotice";
import { beginBusy, IDLE_CHANNEL_NAME, readActivity, resetBusyForTests, writeActivity } from "../../lib/idle";

function Where() {
  const location = useLocation();
  return <p data-testid="where">{location.pathname + location.search}</p>;
}

function renderGuard() {
  return render(
    <MemoryRouter initialEntries={["/vault"]}>
      <IdleSessionGuard />
      <Routes>
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  );
}

async function advance(ms: number) {
  await act(async () => {
    vi.advanceTimersByTime(ms);
  });
}

/** Moves the wall clock without running any timers, like a laptop asleep. */
function sleepFor(ms: number) {
  vi.setSystemTime(Date.now() + ms);
}

const dialog = () => page().queryByRole("alertdialog");
const where = () => page().getByTestId("where").textContent;

let signedOutEvents = 0;
const countSignedOut = () => {
  signedOutEvents += 1;
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(START);
  vi.stubGlobal("BroadcastChannel", FakeChannel);
  signedIn();
  fake.signOutCalls = [];
  signedOutEvents = 0;
  window.addEventListener(SIGNED_OUT_EVENT, countSignedOut);
});

afterEach(() => {
  window.removeEventListener(SIGNED_OUT_EVENT, countSignedOut);
  FakeChannel.open = [];
  resetBusyForTests();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("IdleSessionGuard", () => {
  it("does nothing for people who are not signed in", async () => {
    fake.auth = { user: null, session: null, loading: false, signOut: fake.auth.signOut };
    renderGuard();
    await advance(2 * LIMIT);
    expect(dialog()).toBeNull();
    expect(fake.signOutCalls).toEqual([]);
  });

  it("warns one minute before the limit with a countdown", async () => {
    renderGuard();
    await advance(LIMIT - MIN - 1_000);
    expect(dialog()).toBeNull();
    await advance(1_000);
    expect(dialog()).not.toBeNull();
    expect(page().getByRole("timer").textContent).toContain("1:00");
    await advance(30_000);
    expect(page().getByRole("timer").textContent).toContain("0:30");
  });

  it("signs out this device after the limit and goes to /login?reason=idle", async () => {
    renderGuard();
    await advance(LIMIT);
    expect(fake.signOutCalls).toEqual(["local"]);
    expect(where()).toBe("/login?reason=idle");
    expect(signedOutEvents).toBe(1);
  });

  it("'Stay signed in' closes the warning and restarts the clock", async () => {
    renderGuard();
    await advance(LIMIT - 30_000);
    fireEvent.click(page().getByRole("button", { name: "Stay signed in" }));
    expect(dialog()).toBeNull();
    await advance(LIMIT - MIN - 1_000);
    expect(fake.signOutCalls).toEqual([]);
    await advance(MIN + 1_000);
    expect(fake.signOutCalls).toEqual(["local"]);
  });

  it("keys, clicks and scrolling count as activity", async () => {
    renderGuard();
    await advance(20 * MIN);
    fireEvent.keyDown(window, { key: "a" });
    await advance(20 * MIN);
    fireEvent.pointerDown(window);
    await advance(20 * MIN);
    fireEvent.scroll(window);
    await advance(20 * MIN);
    expect(fake.signOutCalls).toEqual([]);
    expect(dialog()).toBeNull();
  });

  it("activity on the page does not dismiss an open warning", async () => {
    renderGuard();
    await advance(LIMIT - 30_000);
    fireEvent.keyDown(window, { key: "a" });
    fireEvent.pointerDown(document.body);
    await advance(1_000);
    expect(dialog()).not.toBeNull();
    await advance(30_000);
    expect(fake.signOutCalls).toEqual(["local"]);
  });

  it("after a laptop sleeps past the limit, the first key press does not rescue the session", async () => {
    renderGuard();
    await advance(5 * MIN);
    sleepFor(2 * 60 * MIN);
    fireEvent.keyDown(window, { key: "a" });
    await act(async () => undefined);
    expect(fake.signOutCalls).toEqual(["local"]);
    expect(where()).toBe("/login?reason=idle");
  });

  it("after a sleep, becoming visible signs out at once (it is not activity)", async () => {
    renderGuard();
    sleepFor(LIMIT + 1_000);
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(fake.signOutCalls).toEqual(["local"]);
  });

  it("activity in another tab of the same session keeps this tab signed in", async () => {
    renderGuard();
    await advance(LIMIT - 30_000);
    expect(dialog()).not.toBeNull();
    // The other tab clicks "Stay signed in" and writes the shared clock.
    await act(async () => {
      writeActivity("sess-1", Date.now());
      window.dispatchEvent(new StorageEvent("storage"));
    });
    expect(dialog()).toBeNull();
    await advance(LIMIT - MIN - 1_000);
    expect(fake.signOutCalls).toEqual([]);
  });

  it("an old timestamp for this session signs out straight away on load", async () => {
    writeActivity("sess-1", START - LIMIT - 1_000);
    renderGuard();
    await act(async () => undefined);
    expect(fake.signOutCalls).toEqual(["local"]);
  });

  it("an old timestamp from a different session does not affect a new sign-in", async () => {
    writeActivity("sess-old", START - 10 * LIMIT);
    renderGuard();
    await advance(5 * MIN);
    expect(fake.signOutCalls).toEqual([]);
    expect(readActivity("sess-1")).toBe(START);
  });

  it("follows a timeout broadcast from another tab of the same session", async () => {
    renderGuard();
    const otherTab = new FakeChannel(IDLE_CHANNEL_NAME);
    await act(async () => {
      otherTab.postMessage({ type: "idle-logout", sessionKey: "sess-1" });
    });
    expect(fake.signOutCalls).toEqual(["local"]);
    expect(where()).toBe("/login?reason=idle");
  });

  it("ignores a timeout broadcast for a different session", async () => {
    renderGuard();
    const otherTab = new FakeChannel(IDLE_CHANNEL_NAME);
    await act(async () => {
      otherTab.postMessage({ type: "idle-logout", sessionKey: "sess-other" });
    });
    expect(fake.signOutCalls).toEqual([]);
  });

  it("tells other tabs when it times out", async () => {
    const received: unknown[] = [];
    const otherTab = new FakeChannel(IDLE_CHANNEL_NAME);
    otherTab.onmessage = (event) => received.push(event.data);
    renderGuard();
    await advance(LIMIT);
    expect(received).toEqual([{ type: "idle-logout", sessionKey: "sess-1" }]);
  });

  it("'Log out now' signs out without the idle reason", async () => {
    renderGuard();
    await advance(LIMIT - 30_000);
    fireEvent.click(page().getByRole("button", { name: "Log out now" }));
    await act(async () => undefined);
    expect(fake.signOutCalls).toEqual(["local"]);
    expect(where()).toBe("/login");
  });

  describe("busy rule", () => {
    it("postpones the sign-out while a job runs, then warns for the full minute", async () => {
      renderGuard();
      await advance(LIMIT - 2 * MIN);
      const end = beginBusy();
      await advance(3 * MIN);
      expect(dialog()).toBeNull();
      expect(fake.signOutCalls).toEqual([]);
      end();
      // The hold lapses within one heartbeat (15 s); then the one-minute warning runs.
      await advance(15_000);
      expect(dialog()).not.toBeNull();
      await advance(MIN);
      expect(fake.signOutCalls).toEqual(["local"]);
    });

    it("stops postponing after 5 minutes of busy time", async () => {
      renderGuard();
      await advance(LIMIT - 2 * MIN);
      beginBusy(); // never finishes
      await advance(5 * MIN - 1_000);
      expect(fake.signOutCalls).toEqual([]);
      await advance(1_000);
      expect(dialog()).not.toBeNull();
      await advance(MIN);
      expect(fake.signOutCalls).toEqual(["local"]);
    });

    it("the busy cap holds after a sleep too, because it is a timestamp", async () => {
      renderGuard();
      beginBusy();
      sleepFor(60 * MIN);
      await advance(1_000);
      expect(fake.signOutCalls).toEqual(["local"]);
    });
  });
});
