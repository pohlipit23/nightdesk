import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createTapPacer, TAP_GAP_MS, TAP_QUEUE_MAX } from "./arrival-taps";

/** A pacer on a clock the test moves by hand; `taps` holds the time of every tap played. */
function harness(queueMax = TAP_QUEUE_MAX) {
  let now = 0;
  let nextId = 1;
  const timers = new Map<number, { at: number; fn: () => void }>();
  const taps: number[] = [];
  const pacer = createTapPacer({
    tap: () => taps.push(now),
    queueMax,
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
  return { pacer, taps, advance, now: () => now };
}

describe("the arrival tap pacer (R07.4.7)", () => {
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
    // After a reset the next arrival taps at once again.
    t.pacer.add(1);
    expect(t.taps).toHaveLength(2);
  });

  it("never plays two taps closer than the gap, and never more than the hotels that arrived, whatever the arrivals", () => {
    fc.assert(
      fc.property(
        fc.array(fc.record({ after: fc.integer({ min: 0, max: 1200 }), count: fc.integer({ min: 0, max: 60 }) }), { maxLength: 30 }),
        (arrivals) => {
          const t = harness();
          let arrived = 0;
          for (const { after, count } of arrivals) {
            t.advance(after);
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

  it("holds at most the queue cap for a burst", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 500 }), (burst) => {
        const t = harness();
        t.pacer.add(burst);
        t.advance(TAP_GAP_MS * 600);
        expect(t.taps).toHaveLength(Math.min(burst, TAP_QUEUE_MAX));
      }),
    );
  });
});
