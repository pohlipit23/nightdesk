import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { tiltFor } from "./hall-tilt";

const box = fc.record({
  left: fc.double({ min: -2000, max: 2000, noNaN: true }),
  top: fc.double({ min: -2000, max: 2000, noNaN: true }),
  width: fc.double({ min: 1, max: 3000, noNaN: true }),
  height: fc.double({ min: 1, max: 3000, noNaN: true }),
});
const pointer = fc.record({ x: fc.double({ min: -5000, max: 5000, noNaN: true }), y: fc.double({ min: -5000, max: 5000, noNaN: true }) });

describe("tiltFor", () => {
  it("gives the tilt the hall wrote before the refactor for a fixed pointer and box", () => {
    expect(tiltFor({ x: 700, y: 150 }, { left: 100, top: 50, width: 1000, height: 500 })).toEqual({ x: "0.100", y: "-0.300" });
    expect(tiltFor({ x: 5000, y: -5000 }, { left: 0, top: 0, width: 1000, height: 500 })).toEqual({ x: "0.500", y: "-0.500" });
  });
  it("has no tilt for a box with no size", () => {
    expect(tiltFor({ x: 1, y: 1 }, { left: 0, top: 0, width: 0, height: 10 })).toBeNull();
    expect(tiltFor({ x: 1, y: 1 }, { left: 0, top: 0, width: 10, height: 0 })).toBeNull();
  });
});

describe("properties", () => {
  it("is a clamped, deterministic function of pointer and box", () => {
    // Feature: frontend-review-followups, Property 4: hall tilt is a clamped, deterministic function of pointer and box
    fc.assert(
      fc.property(pointer, box, (p, b) => {
        const v = tiltFor(p, b);
        expect(v).not.toBeNull();
        const x = Number(v!.x);
        const y = Number(v!.y);
        expect(x).toBeGreaterThanOrEqual(-0.5);
        expect(x).toBeLessThanOrEqual(0.5);
        expect(y).toBeGreaterThanOrEqual(-0.5);
        expect(y).toBeLessThanOrEqual(0.5);
        const rawX = (p.x - b.left) / b.width - 0.5;
        expect(x).toBeCloseTo(Math.min(0.5, Math.max(-0.5, rawX)), 3);
        expect(tiltFor(p, b)).toEqual(v);
      }),
      { numRuns: 200 },
    );
  });
});
