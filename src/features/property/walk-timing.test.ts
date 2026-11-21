import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { markWalked, parseDurationMs, PUSH_SHARE, shouldWalkIn, WALK_IN_MAX_MS, walkPhases } from "./walk-timing";

const nav = { v: 1, searchId: "s.1", searchStartedAt: 1, hotelName: "Alder Quay Hotel", doorIndex: 2 };
const walk = (over: Partial<Parameters<typeof shouldWalkIn>[0]> = {}, walked = new Set<string>()) =>
  shouldWalkIn({ navigationType: "PUSH", navState: nav, locationKey: "k1", motion: "full", ...over }, walked);

describe("walk timing", () => {
  it("reads token durations in s and ms, and anything else as a cut", () => {
    expect(parseDurationMs("1s")).toBe(1000);
    expect(parseDurationMs(" 0.6s ")).toBe(600);
    expect(parseDurationMs("240ms")).toBe(240);
    expect(parseDurationMs("0s")).toBe(0);
    expect(parseDurationMs("")).toBe(0);
    expect(parseDurationMs("calc(1s * 2)")).toBe(0);
    expect(parseDurationMs("-1s")).toBe(0);
  });

  it("turns for the walk duration and pushes for 0.6 of it: 1.6 s at most", () => {
    expect(walkPhases(1000)).toEqual({ turnMs: 1000, pushMs: 600 });
    expect(walkPhases(0)).toEqual({ turnMs: 0, pushMs: 0 });
  });

  // Feature: ui-redesign, Property 6: The camera move never exceeds 1.6 s (P07.6)
  it("P07.6 never lets the turn and the push pass the cap, and keeps the push at 0.6 of the turn", () => {
    fc.assert(
      fc.property(fc.oneof(fc.double({ min: -10_000, max: 100_000, noNaN: true }), fc.constantFrom(Number.NaN, Number.POSITIVE_INFINITY)), (ms) => {
        const { turnMs, pushMs } = walkPhases(ms);
        expect(turnMs + pushMs).toBeLessThanOrEqual(WALK_IN_MAX_MS + 1e-6);
        expect(turnMs).toBeGreaterThanOrEqual(0);
        expect(pushMs).toBeCloseTo(turnMs * PUSH_SHARE, 6);
      }),
      { numRuns: 200, examples: [[0], [1000], [1600], [1601], [100_000], [Number.NaN]] },
    );
  });

  it("splits the move where hall.css does: the turn ends at 1 / (1 + PUSH_SHARE) of it (62.5%)", () => {
    const { turnMs, pushMs } = walkPhases(1000);
    expect(turnMs / (turnMs + pushMs)).toBeCloseTo(0.625, 9);
    expect(1 / (1 + PUSH_SHARE)).toBeCloseTo(0.625, 9);
  });
});

describe("the walk-in mount rule", () => {
  it("walks on a PUSH from the hall with full motion", () => {
    expect(walk()).toBe(true);
  });

  it("cuts on POP (a reload, a direct load, back and forward) and on REPLACE", () => {
    expect(walk({ navigationType: "POP" })).toBe(false);
    expect(walk({ navigationType: "REPLACE" })).toBe(false);
  });

  it("cuts under reduced motion and at Lights On", () => {
    expect(walk({ motion: "reduced" })).toBe(false);
  });

  it("cuts without a valid HotelNavState (a shared link, a new tab)", () => {
    expect(walk({ navState: null })).toBe(false);
    expect(walk({ navState: { ...nav, v: 2 } })).toBe(false);
    expect(walk({ navState: { ...nav, searchId: "" } })).toBe(false);
  });

  it("cuts on an entry that has walked before", () => {
    const walked = new Set<string>();
    expect(walk({}, walked)).toBe(true);
    markWalked("k1", walked);
    expect(walk({}, walked)).toBe(false);
    expect(walk({ locationKey: "k2" }, walked)).toBe(true);
  });
});
