import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { hallCopy, notices } from "./copy";
import { hallControlState, noDoorReason } from "./hall-control-state";
import type { SearchStatus } from "./types";

const STATUSES: readonly SearchStatus[] = ["idle", "searching", "complete", "empty", "timed_out", "stopped", "error"];

describe("noDoorReason (R04.11.4, amended 2026-12-01)", () => {
  it("names where the search stands", () => {
    expect(noDoorReason("searching", false)).toBe("The hotels are still answering.");
    expect(noDoorReason("idle", true)).toBe("The hotels are still answering.");
    expect(noDoorReason("empty", false)).toBe(notices.empty.plain);
    expect(noDoorReason("complete", true)).toBe(notices.emptyFiltered.plain);
    for (const status of ["stopped", "timed_out", "error"] as const) expect(noDoorReason(status, false)).toBe(hallCopy.reasons.endedEmpty);
  });
});

describe("properties", () => {
  // Feature: front-desk-search, Property P04.20: An enabled Open the door exists if and only if a real door is current
  it("P04.20: Open the door is enabled if and only if a real door is current, and every disabled Button has one reason", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...STATUSES),
        fc.integer({ min: 0, max: 40 }),
        fc.option(fc.integer({ min: -2, max: 42 }), { nil: null }),
        fc.boolean(),
        fc.boolean(),
        (status, doorCount, current, canShowMore, filtered) => {
          const s = hallControlState({ status, doorCount, current, canShowMore, filtered });
          const real = current !== null && current >= 0 && current < doorCount;
          expect(s.hasCurrent).toBe(real);
          expect(s.open.disabled).toBe(!real);
          for (const button of [s.prev, s.open, s.next]) {
            // A disabled Button always says why; an enabled one carries no reason.
            expect(button.reason !== null).toBe(button.disabled);
          }
          if (!real) {
            expect([s.prev.reason, s.open.reason, s.next.reason]).toEqual(["none", "none", "none"]);
            const running = status === "searching" || status === "idle";
            expect(s.noneText === hallCopy.reasons.stillAnswering).toBe(running);
            expect(s.noneText).not.toBe("No doors yet.");
          } else {
            expect(s.prev.disabled).toBe(current === 0);
            expect(s.next.disabled).toBe(current === doorCount - 1 && !canShowMore);
          }
        },
      ),
      { numRuns: 300 },
    );
  });
});
