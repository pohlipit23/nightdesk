import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { MAX_TALLY_MARKS } from "../../components/raked-strokes";
import { CLAW_DOOR_1, CLAW_DOOR_6, DOORS_AHEAD, EYE_MAX, EYE_MIN, FIGURE_NEAR, TAIL_SEGMENTS, WALL_SLOTS } from "./hall-geometry";
import { MOUTH, eyeOpacity, figureDepth, sceneryFor } from "./scenery-plan";

const segmentsOf = (doorCount: number) =>
  Array.from({ length: doorCount + TAIL_SEGMENTS + 1 }, (_, k) => k - 1).map((segment) => ({
    segment,
    plan: sceneryFor(segment, doorCount, 3),
  }));

describe("sceneryFor", () => {
  it("hangs wall pieces only on the wall opposite a door, cycling the mock's list", () => {
    for (let doors = 0; doors <= 12; doors++) {
      for (const { segment, plan } of segmentsOf(doors)) {
        const isDoor = segment >= 0 && segment < doors;
        if (!isDoor) expect(plan.wall).toBeNull();
        else expect(plan.wallSlot).toBe(segment % WALL_SLOTS.length);
      }
    }
    expect([0, 1, 2, 3, 4, 5, 6].map((s) => sceneryFor(s, 7, 3).wall)).toEqual([
      "tally",
      "hand",
      "tear-hand",
      "hands",
      "tally",
      "tear",
      "hand",
    ]);
  });

  it("leaves a tally slot empty when the nights cannot be tallied", () => {
    expect(sceneryFor(0, 7, MAX_TALLY_MARKS).wall).toBe("tally");
    expect(sceneryFor(0, 7, MAX_TALLY_MARKS + 1).wall).toBeNull();
    expect(sceneryFor(4, 7, 0).wallSlot).toBeNull();
    expect(sceneryFor(1, 7, MAX_TALLY_MARKS + 1).wall).toBe("hand");
  });

  it("puts claw marks only on doors 1 and 6, and only when that door exists", () => {
    for (let doors = 0; doors <= 12; doors++) {
      for (const { segment, plan } of segmentsOf(doors)) {
        if (segment === 0 && doors >= 1) expect(plan.claw).toEqual(CLAW_DOOR_1);
        else if (segment === 5 && doors >= 6) expect(plan.claw).toEqual(CLAW_DOOR_6);
        else expect(plan.claw).toBeNull();
      }
    }
  });

  it("places the slump by door 6, or in the first tail segment with fewer doors", () => {
    for (let doors = 1; doors <= 10; doors++) {
      const slumps = segmentsOf(doors).filter(({ plan }) => plan.slump).map(({ segment }) => segment);
      expect(slumps).toEqual([doors >= 6 ? 5 : doors]);
    }
  });

  it("puts the pool in the first tail segment and the sconce only at the mouth", () => {
    for (let doors = 0; doors <= 10; doors++) {
      const all = segmentsOf(doors);
      expect(all.filter(({ plan }) => plan.pool).map(({ segment }) => segment)).toEqual([doors]);
      expect(all.filter(({ plan }) => plan.sconce).map(({ segment }) => segment)).toEqual([MOUTH]);
    }
  });

  it("lays footprints on doors 1 to 4 and the trail after them", () => {
    const plans = [0, 1, 2, 3, 4, 5, 9].map((s) => sceneryFor(s, 7, 2));
    expect(plans.map((p) => p.floor)).toEqual(["feet", "feet", "feet", "feet", "trail", "trail", "trail"]);
    expect(plans.slice(0, 4).map((p) => p.feetOpacity)).toEqual([0.3, 0.58, 0.86, 0.9].map((o) => expect.closeTo(o, 5)));
    expect(sceneryFor(MOUTH, 7, 2).floor).toBeNull();
  });
});

describe("figureDepth", () => {
  it("stands inside the end of a short hall, in front of the fog, and creeps nearer from there", () => {
    for (let doors = 1; doors <= 6; doors++) {
      for (let current = 0; current < doors; current++) {
        expect(figureDepth({ doorCount: doors, current, creep: 0 })).toBeLessThan(doors + TAIL_SEGMENTS);
      }
    }
    expect(figureDepth({ doorCount: 3, current: 0, creep: 1 })).toBeLessThan(figureDepth({ doorCount: 3, current: 0, creep: 0 }));
  });
});

describe("eyeOpacity", () => {
  it("stays faint, between EYE_MIN and EYE_MAX", () => {
    for (const gap of [0, 0.5, FIGURE_NEAR, 2, 4, 8.4, 50, -3]) {
      const o = eyeOpacity({ figure: 10 + gap, current: 10 });
      expect(o).toBeGreaterThanOrEqual(EYE_MIN);
      expect(o).toBeLessThanOrEqual(EYE_MAX);
    }
    expect(eyeOpacity({ figure: 8.4, current: 0 })).toBe(EYE_MIN);
    expect(eyeOpacity({ figure: FIGURE_NEAR, current: 0 })).toBe(EYE_MAX);
  });
});

describe("properties", () => {
  // Feature: front-desk-search, Property P04.18: The figure never stands in front of a door
  it("P04.18 the figure never stands in front of a door", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 200 }).chain((doorCount) =>
          fc.record({
            doorCount: fc.constant(doorCount),
            current: doorCount === 0 ? fc.constant(-1) : fc.integer({ min: 0, max: doorCount - 1 }),
            creep: fc.integer({ min: 0, max: 1000 }),
          }),
        ),
        ({ doorCount, current, creep }) => {
          const figure = figureDepth({ doorCount, current, creep });
          const lastDrawnDoor = Math.min(doorCount - 1, current + DOORS_AHEAD);
          expect(figure).toBeGreaterThan(lastDrawnDoor + 1);
          expect(figure).toBeGreaterThanOrEqual(current + FIGURE_NEAR);
        },
      ),
      { numRuns: 300, examples: [[{ doorCount: 1, current: 0, creep: 1000 }], [{ doorCount: 0, current: -1, creep: 0 }]] },
    );
  });
});
