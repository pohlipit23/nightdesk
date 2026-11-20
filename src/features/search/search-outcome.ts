// The Knock Promise (R04.4.6). The Knock Button on `/` unmounts when the route changes to `/results`, but
// its onClick Promise must settle on the first results, an empty result or an error. The door waits here
// under the search key; the engine on `/results` reports here. Waiting always resolves, never rejects, so
// the SDK Button never enters its error state.
import type { SearchOutcome } from "./types";

/** The clock and timers, injected in tests. The same shapes as the engine's deps. */
export interface OutcomeClock {
  now: () => number;
  setTimer: (fn: () => void, ms: number) => unknown;
  clearTimer: (id: unknown) => void;
}

/** How long Knock waits for an answer before it settles with an error outcome. */
export const OUTCOME_TIMEOUT_MS = 30_000;

// Monotonic: only elapsed time matters here, so a wall-clock jump cannot expire a timely answer.
const realClock: OutcomeClock = {
  now: () => performance.now(),
  setTimer: (fn, ms) => setTimeout(fn, ms),
  clearTimer: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
};

type Waiter = (outcome: SearchOutcome) => void;
const waiters = new Map<string, Set<Waiter>>();

/**
 * Waits for the first outcome reported for `key` (a `searchKey`). Resolves with it, or with
 * `{ kind: "error" }` when none arrives within `timeoutMs`. Call it before navigating, so the report
 * cannot arrive first.
 */
export function expectOutcome(
  key: string,
  clock: OutcomeClock = realClock,
  timeoutMs: number = OUTCOME_TIMEOUT_MS,
): Promise<SearchOutcome> {
  // A whole clock or none, so a fake timer handle never reaches the real clearTimeout. Its methods are
  // called on the clock itself, so a clock whose methods use `this` works.
  return new Promise<SearchOutcome>((resolve) => {
    let set = waiters.get(key);
    if (!set) {
      set = new Set();
      waiters.set(key, set);
    }
    const waiting = set;
    // A timer can run late (a background tab), so a report after the deadline still counts as no answer.
    // A clock that throws reads as "past the deadline", so the Promise still resolves.
    const now = (): number => {
      try {
        return clock.now();
      } catch {
        return Number.POSITIVE_INFINITY;
      }
    };
    const deadline = now() + timeoutMs;
    // The timer id is set after `settle` exists, so a timer that fires at once still finds it.
    const timer: { id?: unknown; done: boolean } = { done: false };
    const settle: Waiter = (outcome) => {
      if (timer.done) return;
      timer.done = true;
      waiting.delete(settle);
      if (waiting.size === 0 && waiters.get(key) === waiting) waiters.delete(key);
      resolve(now() >= deadline ? { kind: "error" } : outcome);
      try {
        clock.clearTimer(timer.id);
      } catch {
        // A timer that cannot be cleared fires into a settled waiter, which ignores it.
      }
    };
    waiting.add(settle);
    try {
      timer.id = clock.setTimer(() => settle({ kind: "error" }), timeoutMs);
    } catch {
      settle({ kind: "error" });
    }
  });
}

/** Resolves every waiter for `key` once with `outcome`. With no waiter it does nothing. */
export function reportOutcome(key: string, outcome: SearchOutcome): void {
  const set = waiters.get(key);
  if (!set) return;
  waiters.delete(key);
  for (const settle of [...set]) settle(outcome);
}
