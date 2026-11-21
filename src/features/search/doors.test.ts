import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { HotelSummary } from "../../../shared/schemas/search";
import { nextDoor, previousDoor, reachOf, segmentDarkness, toDoors, visibleDoors, visibleSlots } from "./doors";
import { DARK_LIT_MAX, DARK_NEAR, DARK_STEP, DARK_UNLIT, DOORS_AHEAD, DOORS_BEHIND } from "./hall-geometry";

const hotel = (i: number): HotelSummary => ({
  id: `nd-h-${1000 + i}`,
  name: `Hotel ${i}`,
  stars: null,
  address: null,
  coordinates: null,
  thumbnail: null,
  guestRating: null,
  nights: 2,
  total: { amount: 10000 + i, currency: "USD" },
  tax: null,
  freeCancellationDeadline: null,
});
const hotels = (n: number) => Array.from({ length: n }, (_, i) => hotel(i));

describe("toDoors", () => {
  it("keeps ids and order, alternates sides from the left and lights the first `lit` lamps", () => {
    const doors = toDoors(hotels(4), 2);
    expect(doors.map((d) => d.hotel.id)).toEqual(["nd-h-1000", "nd-h-1001", "nd-h-1002", "nd-h-1003"]);
    expect(doors.map((d) => d.side)).toEqual(["left", "right", "left", "right"]);
    expect(doors.map((d) => d.lampLit)).toEqual([true, true, false, false]);
    expect(doors.map((d) => d.index)).toEqual([0, 1, 2, 3]);
  });

  it("has no door before the first hotel", () => {
    expect(toDoors([], 0)).toEqual([]);
  });
});

describe("walking", () => {
  it("steps one door at a time and stops at both ends", () => {
    const doors = toDoors(hotels(3), 3);
    expect(nextDoor(doors, 0)).toBe(1);
    expect(nextDoor(doors, 2)).toBeNull();
    expect(previousDoor(doors, 2)).toBe(1);
    expect(previousDoor(doors, 0)).toBeNull();
  });

  it("goes nowhere in an empty hall or from outside it", () => {
    expect(nextDoor([], 0)).toBeNull();
    expect(previousDoor([], 0)).toBeNull();
    const doors = toDoors(hotels(3), 3);
    expect(nextDoor(doors, -1)).toBeNull();
    expect(previousDoor(doors, 5)).toBeNull();
  });
});

describe("visibleDoors", () => {
  it("draws one door behind and eight ahead", () => {
    const doors = toDoors(hotels(30), 30);
    expect(visibleDoors(doors, 10).map((d) => d.index)).toEqual([9, 10, 11, 12, 13, 14, 15, 16, 17, 18]);
    expect(visibleDoors(doors, 0).map((d) => d.index)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    expect(visibleDoors(doors, 29).map((d) => d.index)).toEqual([28, 29]);
  });

  it("draws fewer doors ahead when asked (the Witching Hour figure), never more than eight", () => {
    const doors = toDoors(hotels(30), 30);
    expect(visibleDoors(doors, 10, 2).map((d) => d.index)).toEqual([9, 10, 11, 12]);
    expect(visibleDoors(doors, 10, 0).map((d) => d.index)).toEqual([9, 10]);
    expect(visibleDoors(doors, 10, 50)).toHaveLength(DOORS_BEHIND + 1 + DOORS_AHEAD);
    expect(visibleDoors(doors, 10, -3).map((d) => d.index)).toEqual([9, 10]);
  });
});

describe("segmentDarkness", () => {
  it("darkens lit doors with distance, keeps the mouth near and unlit segments dark", () => {
    expect(segmentDarkness(3, 3, true)).toBeCloseTo(DARK_NEAR);
    expect(segmentDarkness(2, 3, true)).toBeCloseTo(DARK_NEAR);
    expect(segmentDarkness(5, 3, true)).toBeCloseTo(DARK_NEAR + 2 * DARK_STEP);
    expect(segmentDarkness(40, 3, true)).toBe(DARK_LIT_MAX);
    expect(segmentDarkness(-1, 3, false)).toBe(DARK_NEAR);
    expect(segmentDarkness(4, 3, false)).toBe(DARK_UNLIT);
  });
});

const hallArb = fc.integer({ min: 0, max: 200 }).chain((n) =>
  fc.record({
    n: fc.constant(n),
    current: n === 0 ? fc.constant(0) : fc.integer({ min: 0, max: n - 1 }),
    lit: fc.integer({ min: 0, max: n }),
  }),
);

describe("properties", () => {
  // Feature: front-desk-search, Property P04.8: Walking stays inside the hall
  it("P04.8 walking stays inside the hall", () => {
    fc.assert(
      fc.property(hallArb, ({ n, current, lit }) => {
        const doors = toDoors(hotels(n), lit);
        const next = nextDoor(doors, current);
        const previous = previousDoor(doors, current);
        if (n === 0) {
          expect(next).toBeNull();
          expect(previous).toBeNull();
          return;
        }
        expect(next).toBe(current === n - 1 ? null : current + 1);
        expect(previous).toBe(current === 0 ? null : current - 1);
        for (const index of [next, previous]) {
          if (index !== null) {
            expect(index).toBeGreaterThanOrEqual(0);
            expect(index).toBeLessThan(n);
          }
        }
      }),
      { numRuns: 300, examples: [[{ n: 1, current: 0, lit: 1 }], [{ n: 0, current: 0, lit: 0 }]] },
    );
  });

  // Feature: front-desk-search, Property P04.9: The list and the doors are the same hotels
  it("P04.9 the list and the doors are the same hotels", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 200 }),
        fc.integer({ min: 0, max: 220 }),
        fc.integer({ min: 0, max: 220 }),
        (received, shown, lit) => {
          const run = hotels(received);
          const list = run.slice(0, shown);
          const doors = toDoors(list, lit);
          expect(doors.map((d) => d.hotel.id)).toEqual(list.map((h) => h.id));
          const ids = new Set(run.map((h) => h.id));
          for (const door of doors) {
            expect(ids.has(door.hotel.id)).toBe(true);
            expect(door.side === "left").toBe(door.index % 2 === 0);
          }
        },
      ),
      { numRuns: 300, examples: [[0, 20, 0], [5, 3, 5]] },
    );
  });

  // Feature: front-desk-search, Property P04.11: Only nearby doors are drawn
  it("P04.11 only nearby doors are drawn", () => {
    fc.assert(
      fc.property(hallArb.filter(({ n }) => n > 0), ({ n, current, lit }) => {
        const drawn = visibleDoors(toDoors(hotels(n), lit), current).map((d) => d.index);
        expect(drawn).toContain(current);
        expect(drawn.length).toBeLessThanOrEqual(DOORS_BEHIND + 1 + DOORS_AHEAD);
        drawn.forEach((index, k) => {
          if (k > 0) expect(index).toBe((drawn[k - 1] as number) + 1);
          expect(index).toBeGreaterThanOrEqual(current - DOORS_BEHIND);
          expect(index).toBeLessThanOrEqual(current + DOORS_AHEAD);
        });
      }),
      { numRuns: 300, examples: [[{ n: 200, current: 199, lit: 200 }], [{ n: 1, current: 0, lit: 0 }]] },
    );
  });
});

describe("reachOf and the two windows that share it", () => {
  it("rounds down, clamps to 0 and DOORS_AHEAD, and reads a reach that is not a number as none", () => {
    expect(reachOf(Number.NaN)).toBe(0);
    expect(reachOf(-3)).toBe(0);
    expect(reachOf(2.9)).toBe(2);
    expect(reachOf(DOORS_AHEAD + 5)).toBe(DOORS_AHEAD);
    expect(reachOf(Number.POSITIVE_INFINITY)).toBe(DOORS_AHEAD);
    expect(reachOf(Number.NEGATIVE_INFINITY)).toBe(0);
  });

  it("draws the same doors ahead in the normal window and the waiting window, for any reach", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 14 }),
        fc.integer({ min: 0, max: 13 }),
        fc.oneof(fc.double({ min: -20, max: 40 }), fc.constant(Number.NaN), fc.constant(Number.POSITIVE_INFINITY)),
        (count, at, ahead) => {
          const current = Math.min(at, count - 1);
          const slots = hotels(count);
          // Both windows run from DOORS_BEHIND behind to the same reach ahead.
          expect(visibleSlots(slots, current, ahead)).toEqual(visibleDoors(slots, current, ahead));
          // In the mouth, the waiting window draws from the first slot to the same reach.
          expect(visibleSlots(slots, -1, ahead)).toHaveLength(Math.min(count, reachOf(ahead) + 1));
        },
      ),
    );
  });
});