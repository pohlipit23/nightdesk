import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { SUPPORTED_CURRENCIES } from "./currency";
import { addMoney } from "./money";
import type { Money } from "./money";
import { offerTermsCopy } from "./offer-terms";
import { breakDown, dueAtHotelLines, perNightAverage } from "./price-breakdown";
import type { PropertyContent } from "./schemas/property";

type FeeSource = Pick<PropertyContent, "fees" | "onsitePayments">;

const usd = (amount: number): Money => ({ amount, currency: "USD" });

// The fee and payment fields of fixtures/partner/property.default.json after the Worker's normalisation
// (worker/partner/__snapshots__/fixtures.test.ts.snap).
const FIXTURE_PROPERTY: FeeSource = {
  fees: {
    mandatory: ["A cleaning fee of 12.00 per stay is payable at the property."],
    optional: ["Parking is available for 15.00 per night."],
  },
  onsitePayments: { currency: "USD", types: ["Credit card", "Cash"] },
};

const EMPTY_PROPERTY: FeeSource = {
  fees: { mandatory: [], optional: [] },
  onsitePayments: { currency: null, types: [] },
};

describe("dueAtHotelLines", () => {
  it("lists the fixture's mandatory line, its optional line, then the payment methods", () => {
    expect(dueAtHotelLines(FIXTURE_PROPERTY)).toEqual([
      "A cleaning fee of 12.00 per stay is payable at the property.",
      "Optional: Parking is available for 15.00 per night.",
      "Payable at the hotel in USD by: Credit card, Cash",
    ]);
  });

  it("leaves out the currency when the hotel gives none, and the payment line when no types are listed", () => {
    expect(dueAtHotelLines({ ...EMPTY_PROPERTY, onsitePayments: { currency: null, types: ["Cash"] } })).toEqual([
      "Payable at the hotel by: Cash",
    ]);
    expect(dueAtHotelLines({ ...FIXTURE_PROPERTY, onsitePayments: { currency: "EUR", types: [] } })).toHaveLength(2);
  });

  it("keeps markup-like partner text as text and skips blank lines", () => {
    const lines = dueAtHotelLines({
      fees: { mandatory: ["<b>Resort fee</b>: 50 per night", "   "], optional: [""] },
      onsitePayments: { currency: null, types: [" "] },
    });
    expect(lines).toEqual(["<b>Resort fee</b>: 50 per night"]);
  });

  it("is empty for a property that could not be read", () => {
    expect(dueAtHotelLines(null)).toEqual([]);
  });
});

describe("perNightAverage", () => {
  it("rounds half up to a whole minor unit", () => {
    expect(perNightAverage(usd(48600), 3)).toEqual(usd(16200));
    expect(perNightAverage(usd(100), 3)).toEqual(usd(33));
    expect(perNightAverage(usd(101), 2)).toEqual(usd(51));
    expect(perNightAverage(usd(5), 2)).toEqual(usd(3));
    expect(perNightAverage(usd(0), 7)).toEqual(usd(0));
  });

  it("divides by one night when the count is not a whole number of at least one", () => {
    expect(perNightAverage(usd(900), 0)).toEqual(usd(900));
    expect(perNightAverage(usd(900), Number.NaN)).toEqual(usd(900));
  });

  it("stays exact at the ends of the safe integers, negative totals included", () => {
    expect(perNightAverage(usd(-Number.MAX_SAFE_INTEGER), 3)).toEqual(usd(-3002399751580330));
    expect(perNightAverage(usd(Number.MAX_SAFE_INTEGER), 2)).toEqual(usd(4503599627370496));
    expect(perNightAverage(usd(-5), 2)).toEqual(usd(-2));
  });
});

describe("breakDown", () => {
  it("splits the fixture offer into room price and taxes that add up to the total", () => {
    const b = breakDown({ total: usd(48600), tax: usd(5832) }, FIXTURE_PROPERTY, 3);
    expect(b).toEqual({
      beforeTax: usd(42768),
      tax: usd(5832),
      total: usd(48600),
      perNightAverage: usd(16200),
      nights: 3,
      dueAtHotel: dueAtHotelLines(FIXTURE_PROPERTY),
      dueAtHotelEmpty: false,
      dueAtHotelUnavailable: false,
    });
  });

  it("has no computed tax row when the offer has no tax amount", () => {
    const b = breakDown({ total: usd(48600), tax: null }, FIXTURE_PROPERTY, 3);
    expect(b.beforeTax).toBeNull();
    expect(b.tax).toBeNull();
    expect(b.total).toEqual(usd(48600));
  });

  it("gives no breakdown rather than a negative room price when the tax is above the total", () => {
    const b = breakDown({ total: usd(1000), tax: usd(1200) }, FIXTURE_PROPERTY, 1);
    expect(b.beforeTax).toBeNull();
    expect(b.tax).toBeNull();
  });

  it("says None reported only for a property that lists nothing", () => {
    const b = breakDown({ total: usd(1000), tax: null }, EMPTY_PROPERTY, 1);
    expect(b.dueAtHotel).toEqual([]);
    expect(b.dueAtHotelEmpty).toBe(true);
    expect(b.dueAtHotelUnavailable).toBe(false);
  });

  it("marks the lines unavailable, never empty, when there is no property", () => {
    const b = breakDown({ total: usd(1000), tax: null }, null, 1);
    expect(b.dueAtHotel).toEqual([]);
    expect(b.dueAtHotelEmpty).toBe(false);
    expect(b.dueAtHotelUnavailable).toBe(true);
  });
});

describe("properties", () => {
  const currency = fc.constantFrom(...SUPPORTED_CURRENCIES, "JPY", "KWD");
  const totalAndTax = fc
    .record({ currency, total: fc.integer({ min: 0, max: 1_000_000_000 }) })
    .chain(({ currency, total }) =>
      fc.record({
        total: fc.constant<Money>({ amount: total, currency }),
        tax: fc.option(
          fc.integer({ min: 0, max: total }).map((amount): Money => ({ amount, currency })),
          { nil: null },
        ),
      }),
    );
  const nights = fc.integer({ min: 1, max: 30 });
  const line = fc.string({ minLength: 1, maxLength: 40 }).filter((s) => s.trim() === s && s !== "");
  const property: fc.Arbitrary<FeeSource> = fc.record({
    fees: fc.record({ mandatory: fc.array(line, { maxLength: 5 }), optional: fc.array(line, { maxLength: 5 }) }),
    onsitePayments: fc.record({
      currency: fc.option(fc.constantFrom("USD", "EUR", "GBP"), { nil: null }),
      types: fc.array(line, { maxLength: 4 }),
    }),
  });

  // Feature: property-and-key-rack, Property 1: Before tax plus taxes equals the total
  it("P05.1: before tax plus taxes equals the total, in integer minor units of the offer's currency", () => {
    fc.assert(
      fc.property(totalAndTax.filter(({ tax }) => tax !== null), fc.option(property, { nil: null }), nights, (offer, p, n) => {
        const b = breakDown(offer, p, n);
        expect(b.beforeTax).not.toBeNull();
        expect(b.tax).not.toBeNull();
        const beforeTax = b.beforeTax as Money;
        const tax = b.tax as Money;
        expect(Number.isInteger(beforeTax.amount) && Number.isInteger(tax.amount)).toBe(true);
        expect(beforeTax.currency).toBe(offer.total.currency);
        expect(tax.currency).toBe(offer.total.currency);
        expect(addMoney(beforeTax, tax)).toEqual(offer.total);
        // No line is negative.
        expect(beforeTax.amount).toBeGreaterThanOrEqual(0);
        expect(tax.amount).toBeGreaterThanOrEqual(0);
      }),
      { numRuns: 300 },
    );
  });

  // Feature: property-and-key-rack, Property 2: No tax amount means no computed tax row
  it("P05.2: without a tax amount there is no before-tax or tax row and the total is the offer's", () => {
    fc.assert(
      fc.property(totalAndTax, fc.option(property, { nil: null }), nights, (offer, p, n) => {
        const b = breakDown({ total: offer.total, tax: null }, p, n);
        expect(b.beforeTax).toBeNull();
        expect(b.tax).toBeNull();
        expect(b.total).toEqual(offer.total);
      }),
      { numRuns: 200 },
    );
  });

  // Feature: property-and-key-rack, Property 11: Every on-site line is listed once and never added
  it("P05.11: every fee line is listed once in order, nothing is added, and the two flags are never both true", () => {
    fc.assert(
      fc.property(totalAndTax, fc.option(property, { nil: null }), nights, (offer, p, n) => {
        const b = breakDown(offer, p, n);
        expect(b.dueAtHotelEmpty && b.dueAtHotelUnavailable).toBe(false);
        // The on-site lines never change what is charged now.
        expect(b.total).toEqual(offer.total);
        expect(breakDown(offer, null, n).total).toEqual(b.total);
        if (p === null) {
          expect(b.dueAtHotelUnavailable).toBe(true);
          expect(b.dueAtHotel).toEqual([]);
          return;
        }
        const expected = [...p.fees.mandatory, ...p.fees.optional.map(offerTermsCopy.closet.optionalLine)];
        expect(b.dueAtHotel.slice(0, expected.length)).toEqual(expected);
        const hasPayment = p.onsitePayments.types.length > 0;
        expect(b.dueAtHotel).toHaveLength(expected.length + (hasPayment ? 1 : 0));
        if (hasPayment) {
          expect(b.dueAtHotel.at(-1)).toBe(offerTermsCopy.closet.payableAt(p.onsitePayments.currency, p.onsitePayments.types));
        }
        const nothing = p.fees.mandatory.length === 0 && p.fees.optional.length === 0 && !hasPayment;
        expect(b.dueAtHotelEmpty).toBe(nothing);
        expect(b.dueAtHotelUnavailable).toBe(false);
      }),
      { numRuns: 300 },
    );
  });

  // Feature: property-and-key-rack, Property 12: The average per night is within half the night count
  it("P05.12: average times nights is within half the night count of the total, and never negative", () => {
    fc.assert(
      fc.property(totalAndTax, nights, (offer, n) => {
        const avg = perNightAverage(offer.total, n);
        expect(avg.currency).toBe(offer.total.currency);
        expect(Number.isInteger(avg.amount)).toBe(true);
        expect(avg.amount).toBeGreaterThanOrEqual(0);
        expect(Math.abs(avg.amount * n - offer.total.amount)).toBeLessThanOrEqual(n / 2);
        expect(breakDown(offer, null, n).perNightAverage).toEqual(avg);
      }),
      { numRuns: 300 },
    );
  });
});
