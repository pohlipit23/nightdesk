import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { SUPPORTED_CURRENCIES } from "../../../shared/currency";
import type { HotelSummary } from "../../../shared/schemas/search";
import {
  cancellationLine,
  echoDate,
  formatTotal,
  optionLabel,
  rowText,
  shortDate,
  signLines,
  statusLine,
} from "./hotel-text";

const NOW = Date.UTC(2026, 9, 20, 12); // 20 Oct 2026, 12:00 UTC
const NBSP = " ";

const PINES: HotelSummary = {
  id: "nd-h-1003",
  name: "Hollow Pines Inn",
  stars: 4,
  address: "1 Pine Row",
  coordinates: null,
  thumbnail: null,
  guestRating: { overall: 8.6, count: 412 },
  nights: 3,
  total: { amount: 41200, currency: "USD" },
  tax: null,
  freeCancellationDeadline: "2026-10-29T12:00:00Z",
};

const BARE: HotelSummary = { ...PINES, stars: null, guestRating: null, freeCancellationDeadline: null };

// The guest's local day and month of an instant, as the formatter shows it.
const localDayMonth = (iso: string) => {
  const d = new Date(iso);
  return `${d.getDate()} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getMonth()]}`;
};

describe("formatTotal", () => {
  it("shows the currency code and no fraction for a whole amount", () => {
    expect(formatTotal({ amount: 41200, currency: "USD" })).toBe(`USD${NBSP}412`);
    expect(formatTotal({ amount: 123456700, currency: "GBP" })).toBe(`GBP${NBSP}1,234,567`);
  });

  it("never shows a fraction: the nearest whole unit, halves up (amended 2026-11-22, whole-number prices)", () => {
    expect(formatTotal({ amount: 41250, currency: "EUR" })).toBe(`EUR${NBSP}413`);
    expect(formatTotal({ amount: 41249, currency: "EUR" })).toBe(`EUR${NBSP}412`);
    expect(formatTotal({ amount: 5, currency: "USD" })).toBe(`USD${NBSP}0`);
    expect(formatTotal({ amount: 41237, currency: "USD" })).toBe(`USD${NBSP}412`);
  });

  it("divides by the currency's own digits", () => {
    expect(formatTotal({ amount: 412, currency: "JPY" })).toBe(`JPY${NBSP}412`);
    expect(formatTotal({ amount: 41250, currency: "KWD" })).toBe(`KWD${NBSP}41`);
    expect(formatTotal({ amount: 41500, currency: "KWD" })).toBe(`KWD${NBSP}42`);
  });

  it("uses the Worker's exponent, not Intl's, for a partner currency outside the allowlist", () => {
    // The Worker stores CLF 100 as 10000 (two digits); Intl would read it with four.
    expect(formatTotal({ amount: 10000, currency: "CLF" })).toBe(`CLF${NBSP}100`);
  });

  it("never throws for a malformed currency code", () => {
    expect(formatTotal({ amount: 41250, currency: "US$" })).toBe(`US$${NBSP}413`);
  });
});

describe("dates", () => {
  it("echoes the day and month in capitals and shows them plainly", () => {
    expect(echoDate("2026-12-12")).toBe("12 DEC");
    expect(echoDate("2026-01-05")).toBe("5 JAN");
    expect(shortDate("2026-12-10")).toBe("10 Dec");
    expect(echoDate("2026-02-30")).toBe("");
    expect(shortDate("tomorrow")).toBe("");
  });
});

describe("cancellationLine", () => {
  it("states the free cancellation date while the deadline is in the future", () => {
    expect(cancellationLine(PINES, NOW)).toBe(`Free cancellation until ${localDayMonth(PINES.freeCancellationDeadline as string)}`);
  });

  it("points to the terms when the deadline has passed, is missing or cannot be read", () => {
    expect(cancellationLine(PINES, Date.parse("2026-10-29T12:00:00Z"))).toBe("See cancellation terms");
    expect(cancellationLine(BARE, NOW)).toBe("See cancellation terms");
    expect(cancellationLine({ freeCancellationDeadline: "soon" }, NOW)).toBe("See cancellation terms");
  });

  it("never rolls an impossible calendar date into the next month", () => {
    expect(cancellationLine({ freeCancellationDeadline: "2027-02-30T12:00:00Z" }, NOW)).toBe("See cancellation terms");
    expect(cancellationLine({ freeCancellationDeadline: "2027-02-30" }, NOW)).toBe("See cancellation terms");
  });

  it("promises free cancellation only for a timestamp with an explicit offset", () => {
    for (const ambiguous of ["2026-10-29", "2026-10-29T18:00:00", "2026-10-29T18:00"]) {
      expect(cancellationLine({ freeCancellationDeadline: ambiguous }, NOW), ambiguous).toBe("See cancellation terms");
    }
    for (const exact of ["2026-10-29T18:00:00Z", "2026-10-29T18:00:00.000Z", "2026-10-29T18:00:00+02:00"]) {
      expect(cancellationLine({ freeCancellationDeadline: exact }, NOW), exact).toBe(
        `Free cancellation until ${localDayMonth(exact)}`,
      );
    }
  });
});

describe("hotel text", () => {
  it("builds the full option label", () => {
    const date = localDayMonth(PINES.freeCancellationDeadline as string);
    expect(optionLabel(PINES, NOW)).toBe(
      `Hollow Pines Inn, 4 stars, rated 8.6 by 412 guests, USD${NBSP}412 total for 3 nights, free cancellation until ${date}`,
    );
  });

  it("omits each part the result does not have", () => {
    expect(optionLabel(BARE, NOW)).toBe(`Hollow Pines Inn, USD${NBSP}412 total for 3 nights, see cancellation terms`);
    expect(signLines(BARE)).toEqual(["Hollow Pines Inn", `from USD${NBSP}412`]);
  });

  it("uses singular nouns for 1", () => {
    const one = { ...PINES, stars: 1, nights: 1, guestRating: { overall: 9, count: 1 } };
    expect(optionLabel(one, NOW)).toContain("1 star, rated 9 by 1 guest, ");
    expect(optionLabel(one, NOW)).toContain("total for 1 night");
  });

  it("keeps the review count with the rating in the list, even 0, and leaves it off the sign", () => {
    const none = { ...PINES, guestRating: { overall: 7.25, count: 0 } };
    expect(optionLabel(none, NOW)).toContain(", rated 7.3 by 0 guests, ");
    expect(signLines(none)).toContain("rated 7.3");
  });

  it("pluralizes stars from the number shown", () => {
    expect(optionLabel({ ...PINES, stars: 1.04 }, NOW)).toContain(", 1 star, ");
    expect(optionLabel({ ...PINES, stars: 3.5 }, NOW)).toContain(", 3.5 stars, ");
  });

  it("writes the blade sign and the status line", () => {
    expect(signLines(PINES)).toEqual(["Hollow Pines Inn", `from USD${NBSP}412`, "rated 8.6"]);
    expect(statusLine(1, 9, PINES)).toBe(`Door 2 of 9. Hollow Pines Inn, from USD${NBSP}412, rated 8.6`);
    expect(statusLine(0, 1, BARE)).toBe(`Door 1 of 1. Hollow Pines Inn, from USD${NBSP}412`);
  });

  it("writes the visible row lines", () => {
    expect(rowText(PINES, NOW)).toEqual({
      name: "Hollow Pines Inn",
      stars: "4 stars",
      rating: "Rated 8.6 by 412 guests",
      total: `USD${NBSP}412 for 3 nights`,
      cancellation: `Free cancellation until ${localDayMonth(PINES.freeCancellationDeadline as string)}`,
    });
    expect(rowText(BARE, NOW)).toMatchObject({ stars: null, rating: null, cancellation: "See cancellation terms" });
  });
});

const BANNED = /\b(left|sold out|unavailable)\b/i;
const hotelArb: fc.Arbitrary<HotelSummary> = fc.record({
  id: fc.string({ minLength: 1, maxLength: 12 }),
  name: fc
    .string({ minLength: 1, maxLength: 30 })
    .filter((s) => !BANNED.test(s) && !/star|rated|total|cancellation|from/i.test(s)),
  stars: fc.option(fc.integer({ min: 1, max: 5 }), { nil: null }),
  address: fc.option(fc.string({ maxLength: 20 }), { nil: null }),
  coordinates: fc.constant(null),
  thumbnail: fc.constant(null),
  guestRating: fc.option(
    fc.record({ overall: fc.double({ min: 0, max: 10, noNaN: true }), count: fc.integer({ min: 0, max: 50_000 }) }),
    { nil: null },
  ),
  nights: fc.integer({ min: 1, max: 30 }),
  total: fc.record({ amount: fc.integer({ min: 0, max: 100_000_000 }), currency: fc.constantFrom(...SUPPORTED_CURRENCIES) }),
  tax: fc.constant(null),
  freeCancellationDeadline: fc.option(
    fc.integer({ min: NOW - 30 * 86_400_000, max: NOW + 60 * 86_400_000 }).map((t) => new Date(t).toISOString()),
    { nil: null },
  ),
});

describe("properties", () => {
  // Feature: front-desk-search, Property P04.14: Labels and signs show only present fields
  it("P04.14 shows only the fields the result has, with the total formatted in its currency", () => {
    fc.assert(
      fc.property(hotelArb, fc.integer({ min: NOW - 86_400_000, max: NOW + 86_400_000 }), (hotel, now) => {
        const label = optionLabel(hotel, now);
        const sign = signLines(hotel);
        const status = statusLine(0, 3, hotel);
        const total = formatTotal(hotel.total);

        expect(label.startsWith(`${hotel.name}, `)).toBe(true);
        expect(label).toContain(`${total} total for ${hotel.nights} night`);
        expect(sign).toContain(`from ${total}`);
        expect(sign[0]).toBe(hotel.name);

        expect(/\d stars?(,|$)/.test(label)).toBe(hotel.stars !== null);
        expect(label.includes(", rated ")).toBe(hotel.guestRating !== null);
        expect(sign.some((line) => line.startsWith("rated "))).toBe(hotel.guestRating !== null);
        expect(sign).toHaveLength(hotel.guestRating === null ? 2 : 3);

        const deadline = hotel.freeCancellationDeadline;
        const free = deadline !== null && Date.parse(deadline) > now;
        const line = cancellationLine(hotel, now);
        expect(line.startsWith(free ? "Free cancellation until " : "See cancellation terms")).toBe(true);
        expect(label.endsWith(`, ${line.charAt(0).toLowerCase()}${line.slice(1)}`)).toBe(true);
        expect(label.includes("free cancellation until")).toBe(free);

        for (const text of [label, status, ...sign]) expect(BANNED.test(text), text).toBe(false);
      }),
      { numRuns: 300, examples: [[PINES, NOW], [BARE, NOW]] },
    );
  });
});
