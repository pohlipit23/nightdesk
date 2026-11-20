import { describe, expect, it } from "vitest";
import { OUTCOME_TIMEOUT_MS, expectOutcome, reportOutcome } from "./search-outcome";
import type { OutcomeClock } from "./search-outcome";
import type { SearchOutcome } from "./types";

// A manual clock: timers fire only when the test advances time.
function fakeClock() {
  let now = 0;
  let nextId = 1;
  const timers = new Map<number, { at: number; fn: () => void }>();
  const clock: OutcomeClock = {
    now: () => now,
    setTimer: (fn, ms) => {
      const id = nextId++;
      timers.set(id, { at: now + ms, fn });
      return id;
    },
    clearTimer: (id) => {
      timers.delete(id as number);
    },
  };
  const advance = (ms: number) => {
    now += ms;
    for (const [id, t] of [...timers]) {
      if (t.at <= now) {
        timers.delete(id);
        t.fn();
      }
    }
  };
  return { clock, advance, pending: () => timers.size };
}

const settled = async <T,>(p: Promise<T>): Promise<{ done: boolean; value?: T }> => {
  let state: { done: boolean; value?: T } = { done: false };
  void p.then((value) => (state = { done: true, value }));
  await Promise.resolve();
  await Promise.resolve();
  return state;
};

describe("search outcome", () => {
  it("resolves with the reported outcome and clears its timer", async () => {
    const { clock, pending } = fakeClock();
    const wait = expectOutcome("k1", clock);
    expect(pending()).toBe(1);
    reportOutcome("k1", { kind: "results" });
    await expect(wait).resolves.toEqual({ kind: "results" });
    expect(pending()).toBe(0);
  });

  it("resolves with an error outcome after 30 seconds without a report", async () => {
    const { clock, advance } = fakeClock();
    const wait = expectOutcome("k2", clock);
    advance(OUTCOME_TIMEOUT_MS - 1);
    expect((await settled(wait)).done).toBe(false);
    advance(1);
    await expect(wait).resolves.toEqual({ kind: "error" });
    expect(OUTCOME_TIMEOUT_MS).toBe(30_000);
  });

  it("honours a custom timeout", async () => {
    const { clock, advance } = fakeClock();
    const wait = expectOutcome("k3", clock, 500);
    advance(500);
    await expect(wait).resolves.toEqual({ kind: "error" });
  });

  it("resolves every waiter for the key once, and only for that key", async () => {
    const { clock } = fakeClock();
    const a = expectOutcome("k4", clock);
    const b = expectOutcome("k4", clock);
    const other = expectOutcome("k5", clock);
    reportOutcome("k4", { kind: "empty" });
    reportOutcome("k4", { kind: "results" });
    await expect(a).resolves.toEqual({ kind: "empty" });
    await expect(b).resolves.toEqual({ kind: "empty" });
    expect((await settled(other)).done).toBe(false);
    reportOutcome("k5", { kind: "timeout" });
    await expect(other).resolves.toEqual({ kind: "timeout" });
  });

  it("does nothing for a report with no waiter, and a later wait is not settled by it", async () => {
    const { clock } = fakeClock();
    reportOutcome("k6", { kind: "results" });
    const wait = expectOutcome("k6", clock);
    expect((await settled(wait)).done).toBe(false);
    reportOutcome("k6", { kind: "error" });
    await expect(wait).resolves.toEqual({ kind: "error" });
  });

  it("ignores a timer that fires after the report", async () => {
    const fired: (() => void)[] = [];
    const clock: OutcomeClock = { now: () => 0, setTimer: (fn) => fired.push(fn), clearTimer: () => {} };
    const wait = expectOutcome("k7", clock);
    reportOutcome("k7", { kind: "results" });
    for (const fn of fired) fn();
    const expected: SearchOutcome = { kind: "results" };
    await expect(wait).resolves.toEqual(expected);
  });

  it("treats a report after the deadline as no answer, even when the timer has not run yet", async () => {
    let now = 1_000;
    const clock: OutcomeClock = { now: () => now, setTimer: () => 1, clearTimer: () => {} };
    const wait = expectOutcome("k10", clock);
    now += OUTCOME_TIMEOUT_MS;
    reportOutcome("k10", { kind: "results" });
    await expect(wait).resolves.toEqual({ kind: "error" });
  });

  it("calls the clock's methods on the clock", async () => {
    class Clock implements OutcomeClock {
      private cleared = 0;
      private t = 0;
      now() {
        return this.t;
      }
      setTimer() {
        return this.t + 1;
      }
      clearTimer() {
        this.cleared += 1;
      }
      get clears() {
        return this.cleared;
      }
    }
    const clock = new Clock();
    const wait = expectOutcome("k11", clock);
    reportOutcome("k11", { kind: "empty" });
    await expect(wait).resolves.toEqual({ kind: "empty" });
    expect(clock.clears).toBe(1);
  });

  it("never rejects", async () => {
    const { clock, advance } = fakeClock();
    const waits = [expectOutcome("k8", clock), expectOutcome("k9", clock)];
    reportOutcome("k8", { kind: "error" });
    advance(OUTCOME_TIMEOUT_MS);
    const results = await Promise.allSettled(waits);
    expect(results.every((r) => r.status === "fulfilled")).toBe(true);
  });
});
