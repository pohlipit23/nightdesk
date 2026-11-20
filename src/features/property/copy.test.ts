import { describe, expect, it } from "vitest";
import * as copy from "./copy";
import type { BlockedReason } from "./types";

const REASONS: BlockedReason[] = ["expired", "no_terms", "non_refundable", "deadline_passed", "no_free_window"];

// Every string the module can produce: constants, and each text function called with sample arguments.
function allStrings(value: unknown, out: string[] = []): string[] {
  if (typeof value === "string") out.push(value);
  else if (typeof value === "function") {
    const samples: unknown[][] = [[1, 1, 1, 1], [3, 2, 4, 2], ["USD 412", "B", 3, 2], [["a", "b"]], ["x", null, "y"]];
    for (const args of samples) {
      try {
        allStrings((value as (...a: unknown[]) => unknown)(...args), out);
      } catch {
        // A function that needs other argument types is covered by its own test.
      }
    }
  } else if (Array.isArray(value)) value.forEach((v) => allStrings(v, out));
  else if (value instanceof Set) [...value].forEach((v) => allStrings(v, out));
  else if (value && typeof value === "object") Object.values(value).forEach((v) => allStrings(v, out));
  return out;
}

describe("copy", () => {
  it("uses plain hyphens only, no exclamation marks and no banned words", () => {
    const strings = [...allStrings(copy), ...REASONS.map((r) => copy.blockedReasonText(r, "8 Dec 2026, 18:00 UTC"))];
    expect(strings.length).toBeGreaterThan(80);
    for (const s of strings) {
      expect(s, s).not.toMatch(/[\u2012-\u2015\u2212]/);
      expect(s, s).not.toContain("!");
      expect(s, s).not.toMatch(/\b(souls?|sold out)\b/i);
    }
  });

  it("keeps the plain meaning beside every themed name", () => {
    expect(copy.headerCopy.back).toEqual({ text: "Back to the hall", name: "Back to results" });
    expect(copy.reserveCopy.take).toEqual({ text: "Take this key", name: "Reserve this room" });
    expect(copy.closetCopy.heading).toEqual({ costume: "Skeletons in the closet", plain: "Taxes and fees" });
    expect(copy.curseClauseCopy.heading).toEqual({ costume: "The curse clause", plain: "Cancellation terms" });
  });

  it("gives every Blocked_Reason a line, and the demo note to the three refundability reasons", () => {
    expect(copy.blockedReasonText("non_refundable", null)).toBe("Non-refundable");
    expect(copy.blockedReasonText("deadline_passed", "8 Dec 2026, 18:00 UTC")).toBe("Free cancellation ended 8 Dec 2026, 18:00 UTC");
    expect(copy.blockedReasonText("no_terms", null)).toBe("No cancellation terms were provided");
    expect([...copy.DEMO_NOTE_REASONS].sort()).toEqual(["deadline_passed", "no_free_window", "non_refundable"]);
  });

  it("builds the label, closet and timeline lines", () => {
    expect(copy.keyLabel(["Garden Twin", null, "2 single beds", copy.labelPhrases.nonRefundable, copy.labelPhrases.total("USD 412")])).toBe(
      "Garden Twin, 2 single beds, non-refundable, USD 412 total",
    );
    expect(copy.closetCopy.payableAt("USD", ["Credit card", "Cash"])).toBe("Payable at the hotel in USD by: Credit card, Cash");
    expect(copy.closetCopy.payableAt(null, ["Cash"])).toBe("Payable at the hotel by: Cash");
    expect(copy.closetCopy.optionalLine("Parking")).toBe("Optional: Parking");
    expect(copy.curseClauseCopy.feeStep("a", null, "USD 5")).toBe("From a until check-in: USD 5");
    expect(copy.curseClauseCopy.feeStep("a", "b", "USD 5")).toBe("From a to b: USD 5");
    expect(copy.reservePlainLine("Garden Twin", "Breakfast included", 3, 2)).toBe(
      "Garden Twin, Breakfast included. Charged now for 3 nights, 2 guests.",
    );
    expect(copy.reservePlainLine("Garden Twin", null, 1, 1)).toBe("Garden Twin. Charged now for 1 night, 1 guest.");
    expect(copy.reservePlainLine("", "Breakfast included", 1, 1)).toBe("Breakfast included. Charged now for 1 night, 1 guest.");
    expect(copy.joinWithAnd(["Garden Twin", " ", "Attic Single"])).toBe("Garden Twin and Attic Single");
  });

  it("writes photograph names and counts", () => {
    expect(copy.photoCount(2, null)).toBe("Photograph 2");
    expect(copy.photoCount(2, 5)).toBe("Photograph 2 of 5");
    expect(copy.thumbName(1, null)).toBe("Photograph 1");
    expect(copy.thumbName(1, "The street")).toBe("Photograph 1, The street");
    expect(copy.photoAlt(3, "Alder Quay Hotel")).toBe("Photo 3 of Alder Quay Hotel");
  });

  it("turns other description keys into sentence-case headings", () => {
    expect(copy.descriptionHeading("know_before_you_go")).toBe("Know before you go");
    expect(copy.descriptionHeading("spaAndWellness")).toBe("Spa and wellness");
    expect(copy.descriptionHeading("__")).toBe("Details");
    expect(copy.descriptionHeading(" ")).toBe("Details");
    expect(copy.KNOWN_DESCRIPTIONS.map((d) => d.heading)).toEqual(["Overview", "Rooms", "Dining", "Location", "Amenities"]);
  });

  it("states the facts line only from the facts given", () => {
    expect(copy.factsLine([copy.starsFact(4), copy.checkInFact("15:00")])).toBe("4 stars. Check-in from 15:00.");
    expect(copy.factsLine([])).toBe("");
    expect(copy.factsLine(["12 Harbour St.", "Check-in from 15:00"])).toBe("12 Harbour St. Check-in from 15:00.");
    expect(copy.starsFact(1)).toBe("1 star");
  });
});
