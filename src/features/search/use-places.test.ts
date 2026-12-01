import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Place } from "../../../shared/schemas/place";
import fc from "fast-check";
import { PLACES_CEILING_MS, PLACES_QUIET_MS, PLACES_SLOW_MS, usePlaces } from "./use-places";
import type { PlacesDeps } from "./use-places";

const BRINDLE: Place = { id: "nd-place-brindle", name: "Brindle Bay", locationType: "place_id" };
const SALTMERE: Place = { id: "nd-place-saltmere", name: "Saltmere", locationType: "place_id" };

/**
 * Manual timers and a places API whose answers the test releases one by one. `flush` fires the quiet timers
 * only; `fireWaits` fires the slow mark or the ceiling of the request in flight (amended 2026-12-01).
 */
function harness() {
  const timers = new Map<number, () => void>();
  const delays = new Map<number, number>();
  let next = 1;
  const calls: { q: string; signal: AbortSignal; resolve: (p: Place[]) => void; reject: (e: unknown) => void }[] = [];
  const deps: PlacesDeps = {
    fetchPlaces: vi.fn(
      (q: string, signal: AbortSignal) =>
        new Promise<Place[]>((resolve, reject) => {
          calls.push({ q, signal, resolve, reject });
        }),
    ),
    setTimer: vi.fn((fn: () => void, ms: number) => {
      expect([PLACES_QUIET_MS, PLACES_SLOW_MS, PLACES_CEILING_MS]).toContain(ms);
      const id = next++;
      timers.set(id, fn);
      delays.set(id, ms);
      return id;
    }),
    clearTimer: vi.fn((id: unknown) => {
      timers.delete(id as number);
      delays.delete(id as number);
    }),
  };
  const take = (ms: number) => {
    const due = [...timers.keys()].filter((id) => delays.get(id) === ms);
    const fns = due.map((id) => timers.get(id) as () => void);
    for (const id of due) {
      timers.delete(id);
      delays.delete(id);
    }
    return fns;
  };
  const fireWaits = (ms: number) =>
    act(async () => {
      for (const fn of take(ms)) fn();
    });
  const waitsPending = () => [...delays.values()].filter((ms) => ms !== PLACES_QUIET_MS).length;
  // Async: the lookup starts inside a promise, so the request is made a microtask after its timer fires.
  const flush = () =>
    act(async () => {
      for (const fn of take(PLACES_QUIET_MS)) fn();
    });
  return { deps, calls, timers, flush, fireWaits, waitsPending };
}

describe("usePlaces", () => {
  it("sends no request and stays idle under 3 characters", async () => {
    const h = harness();
    const { result } = renderHook(({ text }) => usePlaces(text, h.deps), { initialProps: { text: "Br" } });
    expect(h.timers.size).toBe(0);
    expect(result.current).toMatchObject({ places: [], status: "idle", answered: false });
    expect(h.deps.fetchPlaces).not.toHaveBeenCalled();
  });

  it("sends one request after the quiet period, with the latest text only", async () => {
    const h = harness();
    const { result, rerender } = renderHook(({ text }) => usePlaces(text, h.deps), { initialProps: { text: "Bri" } });
    expect(result.current.status).toBe("loading");
    rerender({ text: "Brin" });
    expect(h.timers.size).toBe(1);
    await h.flush();
    expect(h.calls.map((c) => c.q)).toEqual(["Brin"]);
    await act(async () => h.calls[0]?.resolve([BRINDLE]));
    expect(result.current).toMatchObject({ places: [BRINDLE], status: "idle", answered: true });
  });

  it("aborts the earlier request and drops its late answer", async () => {
    const h = harness();
    const { result, rerender } = renderHook(({ text }) => usePlaces(text, h.deps), { initialProps: { text: "Bri" } });
    await h.flush();
    rerender({ text: "Salt" });
    expect(h.calls[0]?.signal.aborted).toBe(true);
    await h.flush();
    await act(async () => h.calls[1]?.resolve([SALTMERE]));
    await act(async () => h.calls[0]?.resolve([BRINDLE]));
    expect(result.current.places).toEqual([SALTMERE]);
  });

  it("does not count an answer for an earlier visit of the same text as current", async () => {
    const h = harness();
    const { result, rerender } = renderHook(({ text }) => usePlaces(text, h.deps), { initialProps: { text: "Bri" } });
    await h.flush();
    await act(async () => h.calls[0]?.resolve([BRINDLE]));
    expect(result.current.answered).toBe(true);
    rerender({ text: "Sal" });
    rerender({ text: "Bri" });
    expect(result.current).toMatchObject({ status: "loading", answered: false });
    await h.flush();
    await act(async () => h.calls[1]?.resolve([SALTMERE]));
    expect(result.current).toMatchObject({ places: [SALTMERE], status: "idle", answered: true });
  });

  it("aborts an unfinished request when the text falls under 3 characters", async () => {
    const h = harness();
    const { result, rerender } = renderHook(({ text }) => usePlaces(text, h.deps), { initialProps: { text: "Bri" } });
    await h.flush();
    rerender({ text: "Br" });
    expect(h.calls[0]?.signal.aborted).toBe(true);
    expect(result.current).toMatchObject({ places: [], status: "idle" });
  });

  it("reports a failed lookup and repeats it with the current text on retry", async () => {
    const h = harness();
    const { result } = renderHook(({ text }) => usePlaces(text, h.deps), { initialProps: { text: "Brindle" } });
    await h.flush();
    await act(async () => h.calls[0]?.reject(new Error("offline")));
    expect(result.current.status).toBe("error");
    await act(async () => result.current.retry());
    expect(h.calls.map((c) => c.q)).toEqual(["Brindle", "Brindle"]);
    expect(result.current.status).toBe("loading");
    await act(async () => h.calls[1]?.resolve([BRINDLE]));
    expect(result.current).toMatchObject({ places: [BRINDLE], status: "idle" });
  });

  it("does not report an aborted request as a failure", async () => {
    const h = harness();
    const { result, rerender } = renderHook(({ text }) => usePlaces(text, h.deps), { initialProps: { text: "Bri" } });
    await h.flush();
    rerender({ text: "Brin" });
    await act(async () => h.calls[0]?.reject(new DOMException("aborted", "AbortError")));
    expect(result.current.status).toBe("loading");
  });

  it("aborts on unmount", async () => {
    const h = harness();
    const { unmount } = renderHook(() => usePlaces("Bri", h.deps));
    await h.flush();
    unmount();
    expect(h.calls[0]?.signal.aborted).toBe(true);
  });
});

describe("usePlaces waits (R04.1.12 to R04.1.14, amended 2026-12-01)", () => {
  it("is never slow when the answer comes before the slow mark, and clears both waits", async () => {
    const h = harness();
    const { result } = renderHook(() => usePlaces("Brindle", h.deps));
    await h.flush();
    expect(h.waitsPending()).toBe(2);
    expect(result.current).toMatchObject({ status: "loading", slow: false });
    await act(async () => h.calls[0]?.resolve([BRINDLE]));
    expect(result.current).toMatchObject({ status: "idle", slow: false, answered: true });
    expect(h.waitsPending()).toBe(0);
  });
  it("says the directory is slow at the slow mark, then gives up at the ceiling and drops the late answer", async () => {
    const h = harness();
    const { result } = renderHook(() => usePlaces("Brindle", h.deps));
    await h.flush();
    await h.fireWaits(PLACES_SLOW_MS);
    expect(result.current).toMatchObject({ status: "loading", slow: true, answered: false });
    await h.fireWaits(PLACES_CEILING_MS);
    expect(h.calls[0]?.signal.aborted).toBe(true);
    expect(result.current).toMatchObject({ status: "error", slow: false });
    await act(async () => h.calls[0]?.resolve([BRINDLE]));
    expect(result.current).toMatchObject({ status: "error", answered: false, places: [] });
  });
  it("retries after the ceiling with a fresh wait, and lists the answer", async () => {
    const h = harness();
    const { result } = renderHook(() => usePlaces("Brindle", h.deps));
    await h.flush();
    await h.fireWaits(PLACES_SLOW_MS);
    await h.fireWaits(PLACES_CEILING_MS);
    await act(async () => result.current.retry());
    expect(result.current).toMatchObject({ status: "loading", slow: false });
    expect(h.calls).toHaveLength(2);
    await act(async () => h.calls[1]?.resolve([BRINDLE]));
    expect(result.current).toMatchObject({ status: "idle", answered: true, places: [BRINDLE] });
  });
  it("starts the wait again for a newer text", async () => {
    const h = harness();
    const { result, rerender } = renderHook(({ text }) => usePlaces(text, h.deps), { initialProps: { text: "Bri" } });
    await h.flush();
    await h.fireWaits(PLACES_SLOW_MS);
    expect(result.current.slow).toBe(true);
    rerender({ text: "Salt" });
    expect(h.waitsPending()).toBe(0);
    expect(result.current).toMatchObject({ status: "loading", slow: false });
  });
  it("clears its waits on unmount", async () => {
    const h = harness();
    const { unmount } = renderHook(() => usePlaces("Bri", h.deps));
    await h.flush();
    unmount();
    expect(h.waitsPending()).toBe(0);
  });
});

/** A virtual clock: timers fire in due order as time is moved on. */
function clockHarness() {
  let now = 0;
  let next = 1;
  const timers = new Map<number, { due: number; fn: () => void }>();
  type Call = { signal: AbortSignal; start: number; settled: boolean; resolve: (p: Place[]) => void; reject: (e: unknown) => void };
  const calls: Call[] = [];
  const deps: PlacesDeps = {
    fetchPlaces: (_q, signal) =>
      new Promise<Place[]>((resolve, reject) => {
        const call: Call = {
          signal,
          start: now,
          settled: false,
          resolve: (p) => ((call.settled = true), resolve(p)),
          reject: (e) => ((call.settled = true), reject(e)),
        };
        calls.push(call);
      }),
    setTimer: (fn, ms) => {
      const id = next++;
      timers.set(id, { due: now + ms, fn });
      return id;
    },
    clearTimer: (id) => {
      timers.delete(id as number);
    },
  };
  const advance = async (to: number) => {
    for (;;) {
      const due = [...timers.entries()].filter(([, t]) => t.due <= to).sort((a, b) => a[1].due - b[1].due || a[0] - b[0])[0];
      if (!due) break;
      timers.delete(due[0]);
      now = due[1].due;
      await act(async () => due[1].fn());
    }
    now = to;
  };
  return { deps, calls, advance, now: () => now };
}

describe("properties", () => {
  // Feature: front-desk-search, Property P04.19: The slow line and the ceiling follow the request's wait
  it("P04.19: the slow line and the ceiling follow the request's wait", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(
          fc.record({
            // When the attempt's request answers, after it was sent; null never answers.
            answerAfter: fc.option(fc.integer({ min: 0, max: PLACES_CEILING_MS + 4_000 }), { nil: null }),
            fails: fc.boolean(),
            probes: fc.uniqueArray(fc.integer({ min: 0, max: PLACES_CEILING_MS + 6_000 }), { maxLength: 5 }),
          }),
          { minLength: 1, maxLength: 3 },
        ),
        async (attempts) => {
          const h = clockHarness();
          const { result, unmount } = renderHook(() => usePlaces("Brindle", h.deps));
          await h.advance(PLACES_QUIET_MS);
          try {
            for (const [k, attempt] of attempts.entries()) {
              if (k > 0) await act(async () => result.current.retry());
              const call = h.calls[k];
              expect(call).toBeDefined();
              if (!call) return;
              const start = call.start;
              const answerAt = attempt.answerAfter === null ? null : start + attempt.answerAfter;
              const end = start + Math.max(PLACES_CEILING_MS, ...attempt.probes) + 1;
              const points = [...attempt.probes.map((p) => start + p), ...(answerAt === null ? [] : [answerAt]), end].sort((a, b) => a - b);
              let answered = false;
              for (const at of [...new Set(points)]) {
                await h.advance(at);
                if (answerAt !== null && at === answerAt && !answered) {
                  answered = true;
                  await act(async () => (attempt.fails ? call.reject(new Error("offline")) : call.resolve([BRINDLE])));
                }
                const waited = at - start;
                expect(h.calls.filter((c) => !c.signal.aborted && !c.settled).length).toBeLessThanOrEqual(1);
                const beatCeiling = answerAt !== null && answerAt - start < PLACES_CEILING_MS && at >= answerAt;
                if (beatCeiling) {
                  expect(result.current.status).toBe(attempt.fails ? "error" : "idle");
                  expect(result.current.slow).toBe(false);
                } else if (waited >= PLACES_CEILING_MS) {
                  expect(result.current).toMatchObject({ status: "error", slow: false, answered: false });
                  expect(call.signal.aborted).toBe(true);
                } else {
                  expect(result.current.status).toBe("loading");
                  expect(result.current.slow).toBe(waited >= PLACES_SLOW_MS);
                }
              }
            }
          } finally {
            unmount();
          }
        },
      ),
      { numRuns: 100 },
    );
  });
});
