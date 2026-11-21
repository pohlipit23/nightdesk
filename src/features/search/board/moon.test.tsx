import fc from "fast-check";
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Moon, phaseOf } from "./moon";

const day = fc.record({ inRange: fc.boolean(), rangeStart: fc.boolean(), rangeEnd: fc.boolean() });

describe("phaseOf", () => {
  it("is a free day's full moon only for a day outside every range", () => {
    expect(phaseOf({ inRange: false, rangeStart: false, rangeEnd: false })).toBe("full");
    expect(phaseOf({ inRange: true, rangeStart: false, rangeEnd: false })).toBe("dark");
    expect(phaseOf({ inRange: true, rangeStart: true, rangeEnd: false })).toBe("waxing");
    expect(phaseOf({ inRange: true, rangeStart: false, rangeEnd: true })).toBe("waning");
  });

  it("marks the chosen check-in while check-out is chosen: a one-day range is a waxing crescent, never a free day", () => {
    expect(phaseOf({ inRange: true, rangeStart: true, rangeEnd: true })).toBe("waxing");
  });

  it("never shows a day in or at the end of a range as a free full moon", () => {
    fc.assert(
      fc.property(day, (d) => {
        if (d.rangeStart || d.rangeEnd || d.inRange) expect(phaseOf(d)).not.toBe("full");
        else expect(phaseOf(d)).toBe("full");
      }),
      { numRuns: 100 },
    );
  });
});

describe("Moon", () => {
  it("draws a crescent for the two ends of a stay and none for the other phases", () => {
    const crescent = (phase: "full" | "waxing" | "waning" | "dark") => {
      const { container, unmount } = render(<Moon phase={phase} />);
      const has = container.querySelector('[data-part="crescent"]') !== null;
      unmount();
      return has;
    };
    expect([crescent("full"), crescent("dark"), crescent("waxing"), crescent("waning")]).toEqual([false, false, true, true]);
  });
});
