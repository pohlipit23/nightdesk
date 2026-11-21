import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { MAX_TALLY_MARKS } from "../../components/raked-strokes";
import {
  CLAW_DOOR_1,
  CLAW_DOOR_6,
  CREEP_HEAD_START,
  CREEP_STEP,
  DOORS_AHEAD,
  EYE_MAX,
  EYE_MIN,
  FIGURE_CLEAR,
  FIGURE_FAR,
  FIGURE_NEAR,
  FIGURE_NEAREST,
  TAIL_SEGMENTS,
  WALL_SLOTS,
  fogSegment,
} from "./hall-geometry";
import { MOUTH, doorsAheadOf, eyeOpacity, figureDepth, hallLayout, sceneryFor, witchingHeadStart } from "./scenery-plan";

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

  // Amended 2026-11-21 (owner UAT): with eight doors or more the clearance behind the eighth drawn door kept
  // the figure where it was, so the creep never showed at the first door.
  it("creeps nearer from the first door of a long hall, step by step, down to FIGURE_NEAREST", () => {
    for (const doors of [8, 9, 12, 30, 200]) {
      const at = (creep: number) => figureDepth({ doorCount: doors, current: 0, creep });
      const witching = at(CREEP_HEAD_START);
      expect(witching).toBeLessThan(at(0));
      expect(at(CREEP_HEAD_START + 1)).toBeLessThan(witching);
      expect(at(CREEP_HEAD_START + 1)).toBeCloseTo(Math.max(witching - CREEP_STEP, FIGURE_NEAREST), 9);
      expect(at(1000)).toBe(FIGURE_NEAREST);
    }
  });

  // Second owner UAT pass (2026-11-21): a larger head start must still leave the figure room to creep.
  it("caps the Witching Hour head start so the figure can always creep at least half a step", () => {
    for (const doors of [3, 4, 5, 8, 12, 30, 200]) {
      const head = witchingHeadStart({ doorCount: doors, current: 0 });
      expect(head).toBeLessThanOrEqual(CREEP_HEAD_START);
      const start = figureDepth({ doorCount: doors, current: 0, creep: head });
      expect(start - FIGURE_NEAREST).toBeGreaterThanOrEqual(CREEP_STEP / 2 - 1e-9);
      expect(figureDepth({ doorCount: doors, current: 0, creep: head + 1 })).toBeLessThan(start);
    }
    // Five doors: the case the larger head start would have frozen at FIGURE_NEAREST.
    expect(witchingHeadStart({ doorCount: 5, current: 0 })).toBe(6);
    // The last door of a short hall cannot come nearer, so there is no head start.
    expect(witchingHeadStart({ doorCount: 3, current: 2 })).toBe(0);
  });

  it("keeps the no-creep hall as it was when nothing has crept", () => {
    for (let doors = 0; doors <= 30; doors++) {
      for (let current = doors === 0 ? -1 : 0; current < Math.max(doors, 0); current++) {
        const lastDrawnDoor = Math.min(doors - 1, current + DOORS_AHEAD);
        const far = Math.min(current + FIGURE_FAR, Math.max(0, doors) + TAIL_SEGMENTS - FIGURE_CLEAR);
        const plain = Math.max(current + FIGURE_NEAR, lastDrawnDoor + 1 + FIGURE_CLEAR, far);
        const layout = hallLayout({ doorCount: doors, current, creep: 0 });
        expect(layout.figure).toBe(plain);
        expect(Math.min(doors - 1, current + layout.ahead)).toBe(lastDrawnDoor);
        expect(layout.fog).toBe(fogSegment(doors, current));
      }
    }
  });

  it("never moves a figure that already stands nearer than FIGURE_NEAREST back down the hall", () => {
    const still = figureDepth({ doorCount: 3, current: 2, creep: 0 });
    expect(still - 2).toBeLessThan(FIGURE_NEAREST);
    expect(figureDepth({ doorCount: 3, current: 2, creep: CREEP_HEAD_START + 3 })).toBe(still);
  });
});

describe("hallLayout", () => {
  it("draws only the doors in front of a nearer figure and closes the fog in just behind it", () => {
    const plain = hallLayout({ doorCount: 12, current: 0, creep: 0 });
    const witching = hallLayout({ doorCount: 12, current: 0, creep: CREEP_HEAD_START });
    expect(plain.ahead).toBe(DOORS_AHEAD);
    expect(witching.ahead).toBeLessThan(DOORS_AHEAD);
    expect(witching.ahead).toBeGreaterThanOrEqual(1);
    expect(witching.fog).toBeGreaterThan(witching.figure);
    expect(witching.fog).toBeLessThan(plain.fog);
    const nearest = hallLayout({ doorCount: 12, current: 4, creep: 1000 });
    expect(nearest.figure).toBe(4 + FIGURE_NEAREST);
    expect(nearest.ahead).toBe(2);
  });

  it("counts doors ahead from the figure, never more than DOORS_AHEAD", () => {
    expect(doorsAheadOf({ current: 0, figure: 9.5 })).toBe(8);
    expect(doorsAheadOf({ current: 0, figure: 50 })).toBe(DOORS_AHEAD);
    expect(doorsAheadOf({ current: 3, figure: 3 + FIGURE_NEAREST })).toBe(2);
    expect(doorsAheadOf({ current: 0, figure: 1 })).toBe(0);
    expect(doorsAheadOf({ current: 0, figure: Number.NaN })).toBe(0);
  });
});

describe("eyeOpacity", () => {
  it("stays lit, between EYE_MIN and EYE_MAX, and clearly visible from the first door", () => {
    expect(EYE_MIN).toBeGreaterThanOrEqual(0.5);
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
          // Amended 2026-11-21: the drawn doors stop short of the figure (doorsAheadOf), so it may come nearer.
          const { figure, ahead, fog } = hallLayout({ doorCount, current, creep });
          const lastDrawnDoor = Math.min(doorCount - 1, current + ahead);
          expect(figure).toBeGreaterThan(lastDrawnDoor + 1);
          expect(figure).toBeGreaterThanOrEqual(current + FIGURE_NEAR);
          expect(fog).toBeGreaterThan(lastDrawnDoor + 1);
          expect(ahead).toBeLessThanOrEqual(DOORS_AHEAD);
        },
      ),
      {
        numRuns: 300,
        examples: [
          [{ doorCount: 1, current: 0, creep: 1000 }],
          [{ doorCount: 0, current: -1, creep: 0 }],
          [{ doorCount: 8, current: 0, creep: 7 }],
          [{ doorCount: 200, current: 0, creep: 6 }],
        ],
      },
    );
  });
});