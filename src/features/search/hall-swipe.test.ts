import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { SWIPE_THRESHOLD_PX, swipeStep } from "./hall-swipe";

describe("swipeStep", () => {
  it("steps by direction at the threshold and ignores short or sideways moves", () => {
    expect(swipeStep(0, -SWIPE_THRESHOLD_PX)).toBe(1);
    expect(swipeStep(0, SWIPE_THRESHOLD_PX)).toBe(-1);
    expect(swipeStep(0, SWIPE_THRESHOLD_PX - 1)).toBeNull();
    expect(swipeStep(100, -100)).toBeNull();
  });
});

describe("properties", () => {
  it("decides a single consistent walk direction", () => {
    // Feature: frontend-review-followups, Property 5: a vertical swipe decides a single consistent walk direction
    fc.assert(
      fc.property(fc.integer({ min: -1000, max: 1000 }), fc.integer({ min: -1000, max: 1000 }), (dx, dy) => {
        const v = swipeStep(dx, dy);
        expect([1, -1, null]).toContain(v);
        const none = Math.abs(dy) < SWIPE_THRESHOLD_PX || Math.abs(dy) <= Math.abs(dx);
        if (none) expect(v).toBeNull();
        else expect(v).toBe(dy < 0 ? 1 : -1);
      }),
      { numRuns: 300 },
    );
  });
});
