import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { CUE_MIN_GAP_MS } from "../../sound/sound-state";
import { createTapPacer, TAP_GAP_MS, TAP_QUEUE_MAX } from "./arrival-taps";
import type { TapClock } from "./arrival-taps";

/**
 * Pacers on a clock the test moves by hand; `taps` holds the time of every tap played. `fresh()` makes another pacer
 * on the same clock of last taps, as a results page that mounts again does.
 */
function harness(queueMax = TAP_QUEUE_MAX) {
  let now = 0;
  let nextId = 1;
  const timers = new Map<number, { at: number; fn: () => void }>();
  const taps: number[] = [];
  const clock: TapClock = { last: Number.NEGATIVE_INFINITY };
  const make = () =>
    createTapPacer({
      tap: () => taps.push(now),
      queueMax,
      clock,
      now: () => now,
      setTimer: (fn, ms) => {
        const id = nextId++;
        timers.set(id, { at: now + ms, fn });
        return id;
      },
      clearTimer: (id) => void timers.delete(id as number),
    });
  const advance = (ms: number) => {
    const end = now + ms;
    for (;;) {
      const due = [...timers.entries()].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (due === undefined) break;
      timers.delete(due[0]);
      now = due[1].at;
      due[1].fn();
    }
    now = end;
  };
  return { pacer: make(), fresh: make, taps, advance, now: () => now };
}

describe("the arrival tap pacer (R07.4.7)", () => {
  it("paces at the sound engine's own gap, so no tap it plays is dropped at the engine's gate", () => {
    expect(TAP_GAP_MS).toBe(CUE_MIN_GAP_MS);
  });

  it("plays the first tap at once and the rest one gap apart", () => {
    const t = harness();
    t.pacer.add(3);
    expect(t.taps).toEqual([0]);
    t.advance(TAP_GAP_MS * 5);
    expect(t.taps).toEqual([0, TAP_GAP_MS, TAP_GAP_MS * 2]);
  });

  it("holds an arrival that comes inside the gap until the gap is over", () => {
    const t = harness();
    t.pacer.add(1);
    t.advance(100);
    t.pacer.add(1);
    expect(t.taps).toEqual([0]);
    t.advance(TAP_GAP_MS);
    expect(t.taps).toEqual([0, TAP_GAP_MS]);
  });

  it("ignores counts that are not arrivals, and drops what waits on reset", () => {
    const t = harness();
    for (const bad of [0, -2, Number.NaN, Number.NEGATIVE_INFINITY]) t.pacer.add(bad);
    expect(t.taps).toEqual([]);
    t.pacer.add(4);
    t.pacer.reset();
    t.advance(TAP_GAP_MS * 10);
    expect(t.taps).toEqual([0]);
    // Once the gap of the last tap is over, the next arrival taps at once again.
    t.pacer.add(1);
    expect(t.taps).toHaveLength(2);
  });

  it("keeps the gap of the last tap through a reset: an arrival inside it is delayed to the end of the gap, not dropped", () => {
    const t = harness();
    t.pacer.add(5);
    t.advance(100);
    t.pacer.reset();
    // A new search brings a hotel 100 ms after the last tap: the engine would drop a tap played now.
    t.pacer.add(1);
    expect(t.taps).toEqual([0]);
    t.advance(TAP_GAP_MS - 100 - 1);
    expect(t.taps).toEqual([0]);
    t.advance(1);
    expect(t.taps).toEqual([0, TAP_GAP_MS]);
    // And it is the only one: what waited when the reset came stays dropped.
    t.advance(TAP_GAP_MS * 10);
    expect(t.taps).toHaveLength(2);
  });

  it("keeps the gap across pacers too (a results page that mounts again), and drops the old queue with the old pacer", () => {
    const t = harness();
    t.pacer.add(3);
    t.advance(50);
    t.pacer.reset();
    const next = t.fresh();
    next.add(1);
    expect(t.taps).toEqual([0]);
    t.advance(TAP_GAP_MS - 50);
    expect(t.taps).toEqual([0, TAP_GAP_MS]);
    t.advance(TAP_GAP_MS * 10);
    expect(t.taps).toHaveLength(2);
  });

  it("plays every hotel of an ordinary frame: eight hotels are eight taps, a gap apart, in an idle hall", () => {
    const t = harness();
    t.pacer.add(8);
    t.advance(TAP_GAP_MS * 20);
    expect(t.taps).toEqual(Array.from({ length: 8 }, (_, i) => i * TAP_GAP_MS));
  });

  it("never plays two taps closer than the gap, and never more than the hotels that arrived, whatever the arrivals and resets", () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({ after: fc.integer({ min: 0, max: 1200 }), count: fc.integer({ min: 0, max: 60 }), reset: fc.boolean() }),
          { maxLength: 30 },
        ),
        (arrivals) => {
          const t = harness();
          let arrived = 0;
          for (const { after, count, reset } of arrivals) {
            t.advance(after);
            if (reset) t.pacer.reset();
            t.pacer.add(count);
            arrived += count;
          }
          t.advance(TAP_GAP_MS * (TAP_QUEUE_MAX + 2));
          for (let i = 1; i < t.taps.length; i++) expect((t.taps[i] as number) - (t.taps[i - 1] as number)).toBeGreaterThanOrEqual(TAP_GAP_MS);
          expect(t.taps.length).toBeLessThanOrEqual(arrived);
          // Every tap came after an arrival, so a tap never plays on a quiet hall.
          if (arrived === 0) expect(t.taps).toEqual([]);
        },
      ),
      { numRuns: 200 },
    );
  });

  it("taps every hotel when they come one at a time, a gap apart, however many there are", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 60 }), fc.integer({ min: 0, max: 500 }), (hotels, extra) => {
        const t = harness();
        for (let i = 0; i < hotels; i++) {
          t.pacer.add(1);
          t.advance(TAP_GAP_MS + extra);
        }
        expect(t.taps).toHaveLength(hotels);
      }),
    );
  });

  it("plays one tap for each arriving hotel of a burst up to the bound, and the bound's worth of a larger one", () => {
    expect(TAP_QUEUE_MAX).toBe(12);
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 500 }), (burst) => {
        const t = harness();
        t.pacer.add(burst);
        t.advance(TAP_GAP_MS * 600);
        expect(t.taps).toHaveLength(Math.min(burst, TAP_QUEUE_MAX));
      }),
    );
  });

  it("holds the overflow of a frame and paces it too, when more arrive while the queue is full", () => {
    const t = harness();
    t.pacer.add(TAP_QUEUE_MAX);
    // One played at once, TAP_QUEUE_MAX - 1 waiting: one more hotel fits, a second does not.
    t.pacer.add(3);
    t.advance(TAP_GAP_MS * 60);
    expect(t.taps).toHaveLength(TAP_QUEUE_MAX + 1);
  });
});
