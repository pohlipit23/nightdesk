import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createBlood, MAX_STEP_MS, mulberry32, settle } from "./blood-engine";
import type { BloodConfig, BloodFrame, Source } from "./blood-engine";

const CONFIG: BloodConfig = { width: 200, height: 120, maxBeads: 24, gravity: 160, stick: 600, merge: 0.8, spread: 1.1, drain: 4000 };

const source = (x: number, rate = 6, drops?: number): Source => ({ x, y: 4, rate, ...(drops === undefined ? {} : { drops }) });

function run(seed: number, config: BloodConfig, sources: readonly Source[], steps: readonly number[]): BloodFrame[] {
  const blood = createBlood(config, sources, mulberry32(seed));
  return steps.map((dt) => blood.step(dt));
}

const sourceArb = fc.record({ x: fc.integer({ min: 0, max: 200 }), y: fc.integer({ min: 0, max: 40 }), rate: fc.double({ min: 0, max: 40, noNaN: true }) });
const stepsArb = fc.array(fc.integer({ min: 1, max: 120 }), { minLength: 1, maxLength: 80 });

describe("the blood engine", () => {
  it("gives the same frames for the same seed, config, sources and steps", () => {
    const steps = Array.from({ length: 60 }, () => 16);
    expect(run(7, CONFIG, [source(40), source(120)], steps)).toEqual(run(7, CONFIG, [source(40), source(120)], steps));
  });

  it("gives different frames for a different seed", () => {
    const steps = Array.from({ length: 60 }, () => 16);
    expect(run(7, CONFIG, [source(40)], steps)).not.toEqual(run(8, CONFIG, [source(40)], steps));
  });

  it("holds a bead, then slips it a step (stick-slip)", () => {
    const blood = createBlood({ ...CONFIG, stick: 400 }, [source(60, 100, 1)], mulberry32(3));
    const seen = new Set<boolean>();
    let last = 0;
    let moves = 0;
    for (let i = 0; i < 400; i++) {
      const bead = blood.step(16).beads[0];
      if (bead === undefined) continue;
      seen.add(bead.stuck);
      if (bead.y !== last) moves += 1;
      last = bead.y;
    }
    expect(seen.has(true) && seen.has(false)).toBe(true);
    expect(moves).toBeGreaterThan(1);
  });

  it("merges two beads that meet and keeps their volume", () => {
    const blood = createBlood({ ...CONFIG, stick: 100000 }, [source(50, 500, 1), { x: 50.5, y: 4, rate: 500, drops: 1, key: "b" }], mulberry32(5));
    let frame = blood.step(MAX_STEP_MS);
    for (let i = 0; i < 4 && frame.beads.length !== 1; i++) frame = blood.step(MAX_STEP_MS);
    expect(frame.beads).toHaveLength(1);
    const { emitted, live, exited } = blood.volume();
    expect(live + exited).toBeCloseTo(emitted, 9);
    expect((frame.beads[0]?.r ?? 0) ** 2).toBeCloseTo(emitted, 9);
  });

  it("dries over drain and stops for good once the sources are spent", () => {
    const frame = settle(createBlood(CONFIG, [source(30, 8, 2), source(150, 8, 2)], mulberry32(11)));
    expect(frame.settled).toBe(true);
    expect(frame.beads.every((b) => b.wet === 0)).toBe(true);
    expect(frame.sheet.every((p) => p.a === 0)).toBe(true);
  });

  it("never settles while a source can still give", () => {
    const blood = createBlood(CONFIG, [source(30, 8)], mulberry32(2));
    let frame = blood.step(16);
    for (let i = 0; i < 400; i++) frame = blood.step(16);
    expect(frame.settled).toBe(false);
  });

  it("does not let a source that stays across setSources give its drops again", () => {
    const blood = createBlood(CONFIG, [{ x: 20, y: 4, rate: 200, drops: 1, key: "a" }], mulberry32(4));
    for (let i = 0; i < 20; i++) blood.step(16);
    const first = blood.volume().emitted;
    blood.setSources([{ x: 20, y: 4, rate: 200, drops: 1, key: "a" }]);
    for (let i = 0; i < 20; i++) blood.step(16);
    expect(blood.volume().emitted).toBe(first);
  });

  it("starts again after reset", () => {
    const blood = createBlood(CONFIG, [source(30, 20)], mulberry32(9));
    for (let i = 0; i < 30; i++) blood.step(16);
    blood.reset();
    expect(blood.volume()).toEqual({ emitted: 0, exited: 0, live: 0 });
    expect(blood.step(0).beads).toEqual([]);
  });

  it("limits one step so a long pause cannot throw blood across the box", () => {
    const a = createBlood(CONFIG, [source(30, 20)], mulberry32(9));
    const b = createBlood(CONFIG, [source(30, 20)], mulberry32(9));
    expect(a.step(60_000)).toEqual(b.step(MAX_STEP_MS));
  });
});

describe("bounds and sources", () => {
  it("bounds the work of one step by maxBeads, however fast a source is", () => {
    const blood = createBlood({ ...CONFIG, maxBeads: 6 }, [source(30, 1_000_000), { x: 90, y: 4, rate: 1_000_000, key: "b" }], mulberry32(3));
    blood.step(MAX_STEP_MS);
    // A bead's volume is r squared with r at most 3.8, so more than maxBeads emissions would show in the total given.
    expect(blood.volume().emitted).toBeLessThanOrEqual(6 * 3.8 ** 2);
    expect(blood.step(MAX_STEP_MS).beads.length).toBeLessThanOrEqual(6);
    // The overflow is let go, not saved up: a later step is no larger than the first.
    const before = blood.volume().emitted;
    blood.step(MAX_STEP_MS);
    expect(blood.volume().emitted - before).toBeLessThanOrEqual(6 * 3.8 ** 2);
  });

  it("lets a fast early source share the budget: a later finite source still gives, whatever the cap", () => {
    const fast: Source = { x: 30, y: 4, rate: 1_000_000, key: "fast" };
    const late: Source = { x: 150, y: 4, rate: 1_000_000, drops: 1, key: "late" };
    const blood = createBlood({ ...CONFIG, maxBeads: 1 }, [fast, late], mulberry32(5));
    const xs: number[] = [];
    for (let i = 0; i < 6; i++) xs.push(...blood.step(2).beads.map((b) => b.x));
    // One bead a step is all the cap allows; the late source gets its turn, so a bead stands near its x.
    expect(xs.some((x) => Math.abs(x - 150) < 2)).toBe(true);
    expect(xs.some((x) => Math.abs(x - 30) < 2)).toBe(true);
  });

  it("keeps a source's drops by its key whatever its place in the turn", () => {
    const a: Source = { x: 20, y: 4, rate: 1_000_000, drops: 2, key: "a" };
    const b: Source = { x: 120, y: 4, rate: 1_000_000, drops: 2, key: "b" };
    const blood = createBlood({ ...CONFIG, maxBeads: 1 }, [a, b], mulberry32(6));
    const seen = new Set<string>();
    for (let i = 0; i < 12; i++) for (const bead of blood.step(2).beads) seen.add(bead.x < 70 ? "a" : "b");
    expect([...seen].sort()).toEqual(["a", "b"]);
    // Both sources are spent after their two drops each: nothing more is given.
    const spent = blood.volume().emitted;
    for (let i = 0; i < 12; i++) blood.step(2);
    expect(blood.volume().emitted).toBe(spent);
  });

  it("merges a bead that lands on a live one at the cap, rather than pushing the live one out", () => {
    const a: Source = { x: 50, y: 4, rate: 1_000_000, drops: 1, key: "a" };
    const b: Source = { x: 50, y: 4, rate: 1_000_000, drops: 1, key: "b" };
    const blood = createBlood({ ...CONFIG, maxBeads: 1 }, [a, b], mulberry32(7));
    blood.step(1);
    const frame = blood.step(1);
    const { emitted, exited, live } = blood.volume();
    expect(frame.beads).toHaveLength(1);
    expect(exited).toBe(0);
    expect(live).toBeCloseTo(emitted, 9);
    expect(frame.beads[0]?.r ?? 0).toBeGreaterThan(3.8);
  });

  it("drops a bead that is already below the box before the cap is kept, so it pushes no visible bead out", () => {
    const visible: Source = { x: 50, y: 4, rate: 1_000_000, drops: 1, key: "v" };
    const below: Source = { x: 150, y: 500, rate: 1_000_000, drops: 1, key: "w" };
    const blood = createBlood({ ...CONFIG, maxBeads: 1 }, [visible, below], mulberry32(8));
    blood.step(1);
    const frame = blood.step(1);
    expect(frame.beads).toHaveLength(1);
    expect(frame.beads[0]?.x ?? 0).toBeLessThan(100);
    // Only the bead below the box has left.
    expect(blood.volume().exited).toBeGreaterThan(0);
    expect(blood.volume().exited).toBeLessThanOrEqual(3.8 ** 2);
  });

  it("lets a letter that left and came back drip again, and keeps the one that stayed", () => {
    const a: Source = { x: 20, y: 4, rate: 200, drops: 1, key: "0:a" };
    const b: Source = { x: 60, y: 4, rate: 200, drops: 1, key: "1:b" };
    const blood = createBlood(CONFIG, [a, b], mulberry32(4));
    for (let i = 0; i < 20; i++) blood.step(16);
    const both = blood.volume().emitted;
    blood.setSources([b]);
    for (let i = 0; i < 20; i++) blood.step(16);
    expect(blood.volume().emitted).toBe(both);
    blood.setSources([a, b]);
    for (let i = 0; i < 20; i++) blood.step(16);
    // a gave again; b, which stayed throughout, did not.
    const again = blood.volume().emitted;
    expect(again).toBeGreaterThan(both);
    expect(again - both).toBeLessThan(15);
  });

  it("settles with no gravity: a bead hangs where it formed and dries", () => {
    const frame = settle(createBlood({ ...CONFIG, gravity: 0 }, [source(30, 8, 2)], mulberry32(11)));
    expect(frame.settled).toBe(true);
    expect(frame.beads.length).toBeGreaterThan(0);
    expect(frame.beads.every((b) => b.wet === 0 && b.y < 10)).toBe(true);
  });
});

describe("properties", () => {
  // Feature: ui-redesign, Property 7: The engine is deterministic and capped
  it("P07.7 is deterministic for equal seed, config, sources and steps", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 2 ** 31 }), fc.array(sourceArb, { maxLength: 6 }), stepsArb, (seed, sources, steps) => {
        expect(run(seed, CONFIG, sources, steps)).toEqual(run(seed, CONFIG, sources, steps));
      }),
      { numRuns: 100 },
    );
  });

  // Feature: ui-redesign, Property 7: The engine is deterministic and capped
  it("P07.7 never has more live beads than maxBeads", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 2 ** 31 }),
        fc.integer({ min: 1, max: 12 }),
        fc.array(sourceArb, { minLength: 1, maxLength: 6 }),
        stepsArb,
        (seed, maxBeads, sources, steps) => {
          for (const frame of run(seed, { ...CONFIG, maxBeads }, sources, steps)) expect(frame.beads.length).toBeLessThanOrEqual(maxBeads);
        },
      ),
      { numRuns: 100 },
    );
  });

  // Feature: ui-redesign, Property 7: The engine is deterministic and capped
  it("P07.7 conserves volume: what is on the glass plus what left equals what was given", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 2 ** 31 }), fc.array(sourceArb, { minLength: 1, maxLength: 6 }), stepsArb, (seed, sources, steps) => {
        const blood = createBlood(CONFIG, sources, mulberry32(seed));
        for (const dt of steps) {
          blood.step(dt);
          const { emitted, exited, live } = blood.volume();
          expect(live + exited).toBeCloseTo(emitted, 6);
        }
      }),
      { numRuns: 100 },
    );
  });

  // Feature: ui-redesign, Property 7: The engine is deterministic and capped
  it("P07.7 keeps every bead's wetness between 0 and 1 and its radius positive", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 2 ** 31 }), fc.array(sourceArb, { minLength: 1, maxLength: 4 }), stepsArb, (seed, sources, steps) => {
        for (const frame of run(seed, CONFIG, sources, steps)) {
          for (const b of frame.beads) {
            expect(b.wet).toBeGreaterThanOrEqual(0);
            expect(b.wet).toBeLessThanOrEqual(1);
            expect(b.r).toBeGreaterThan(0);
          }
        }
      }),
      { numRuns: 100 },
    );
  });

  // Feature: ui-redesign, Property 7: The engine is deterministic and capped
  it("P07.7 makes at most maxBeads beads in any one step, whatever the rates and the step", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 2 ** 31 }),
        fc.integer({ min: 1, max: 12 }),
        fc.array(fc.record({ x: fc.integer({ min: 0, max: 200 }), y: fc.constant(4), rate: fc.double({ min: 0, max: 1e6, noNaN: true }) }), { minLength: 1, maxLength: 6 }),
        stepsArb,
        (seed, maxBeads, sources, steps) => {
          const blood = createBlood({ ...CONFIG, maxBeads }, sources, mulberry32(seed));
          let before = 0;
          for (const dt of steps) {
            blood.step(dt);
            const { emitted } = blood.volume();
            expect(emitted - before).toBeLessThanOrEqual(maxBeads * 3.8 ** 2 + 1e-9);
            before = emitted;
          }
        },
      ),
      { numRuns: 100 },
    );
  });
});
