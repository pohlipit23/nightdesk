import { render } from "@testing-library/react";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { doorSideOf } from "../../lib/handoff/door-signal";
import { ThresholdStrip, WAITING_DOORS, WaitingDoors, walkerStop, warmStrips, waitingSlots } from "./waiting-doors";

describe("warmStrips", () => {
  it("counts the hotels that answered, to six", () => {
    expect([0, 1, 2, 5, 6, 7, 40].map(warmStrips)).toEqual([0, 1, 2, 5, 6, 6, 6]);
  });

  it("never reads a negative, a fraction or a non-number as more than it is", () => {
    expect(warmStrips(-4)).toBe(0);
    expect(warmStrips(2.9)).toBe(2);
    expect(warmStrips(Number.NaN)).toBe(0);
    expect(warmStrips(Number.POSITIVE_INFINITY)).toBe(0);
  });

  // Feature: ui-redesign, Property 5: Warm strips equal min(hotels, 6) and never decrease (P07.5)
  it("P07.5 warms exactly min(hotels, 6) strips at every step of any arrival sequence, and never fewer than before", () => {
    fc.assert(
      fc.property(fc.array(fc.nat({ max: 12 }), { maxLength: 40 }), (batches) => {
        let received = 0;
        let before = 0;
        for (const batch of batches) {
          received += batch;
          const warm = warmStrips(received);
          expect(warm).toBe(Math.min(received, WAITING_DOORS));
          expect(warm).toBeGreaterThanOrEqual(before);
          expect(warm).toBeLessThanOrEqual(WAITING_DOORS);
          before = warm;
        }
      }),
      { numRuns: 200, examples: [[[0, 0, 0]], [[1, 1, 1, 1, 1, 1, 1]], [[12, 12, 12]], [[5, 0, 1]]] },
    );
  });
});

describe("waitingSlots", () => {
  it("fills the doors after the received ones, up to six, on the hall's own sides", () => {
    expect(waitingSlots(0).map((s) => s.index)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(waitingSlots(4).map((s) => s.index)).toEqual([4, 5]);
    expect(waitingSlots(6)).toEqual([]);
    expect(waitingSlots(11)).toEqual([]);
    for (const slot of waitingSlots(0)) {
      expect(slot.side).toBe(doorSideOf(slot.index));
      expect(slot.hotel).toBeNull();
      expect(slot.lampLit).toBe(false);
    }
    // Three doors on each side (R07.4.1).
    expect(waitingSlots(0).filter((s) => s.side === "left")).toHaveLength(3);
    expect(waitingSlots(0).filter((s) => s.side === "right")).toHaveLength(3);
  });

  it("totals six slots with the received doors for any count", () => {
    fc.assert(
      fc.property(fc.nat({ max: 30 }), (received) => {
        expect(Math.min(received, WAITING_DOORS) + waitingSlots(received).length).toBe(WAITING_DOORS);
      }),
    );
  });
});

describe("walkerStop", () => {
  it("maps progress across the six doors", () => {
    expect([0, 0.1, 0.17, 0.34, 0.5, 0.67, 0.84, 0.99, 1].map(walkerStop)).toEqual([0, 0, 1, 2, 3, 4, 5, 5, 5]);
  });

  it("stays on a door for any progress and never steps back as progress rises", () => {
    fc.assert(
      fc.property(fc.array(fc.double({ min: -1, max: 2, noNaN: true }), { maxLength: 30 }), (values) => {
        const sorted = [...values].sort((a, b) => a - b);
        let before = 0;
        for (const progress of sorted) {
          const stop = walkerStop(progress);
          expect(Number.isInteger(stop)).toBe(true);
          expect(stop).toBeGreaterThanOrEqual(0);
          expect(stop).toBeLessThan(WAITING_DOORS);
          expect(stop).toBeGreaterThanOrEqual(before);
          before = stop;
        }
      }),
    );
    expect(walkerStop(Number.NaN)).toBe(0);
  });
});

describe("the strip and the Walker", () => {
  it("draws a strip warm or cold as aria-hidden scenery", () => {
    const { container, rerender } = render(<ThresholdStrip warm={false} />);
    const strip = container.querySelector('[data-part="strip"]');
    expect(strip).toHaveAttribute("aria-hidden", "true");
    expect(strip).not.toHaveAttribute("data-warm");
    rerender(<ThresholdStrip warm />);
    expect(container.querySelector('[data-part="strip"]')).toHaveAttribute("data-warm");
  });

  it("draws a Walker of two feet, paced by progress and unpaced without it", () => {
    const { container, rerender } = render(<WaitingDoors answered={0} progress={0} motion="full" />);
    const walker = () => container.querySelector<HTMLElement>('[data-part="walker"]');
    expect(walker()?.querySelectorAll('[data-part="foot"]')).toHaveLength(2);
    expect(walker()).not.toHaveAttribute("data-paced");
    rerender(<WaitingDoors answered={2} progress={0.6} motion="full" />);
    expect(walker()).toHaveAttribute("data-paced");
    expect(walker()?.style.getPropertyValue("--walker-at")).toBe("3");
    expect(walker()).toHaveAttribute("data-warm-strips", "2");
  });

  it("draws no Walker under reduced motion", () => {
    const { container } = render(<WaitingDoors answered={3} progress={0.5} motion="reduced" />);
    expect(container.querySelector('[data-part="walker"]')).toBeNull();
  });
});
