import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { SUPPORTED_CURRENCIES } from "./currency";
import { addMoney, formatMoney, majorWholeDigits, minorDigits, minorPart, roundToWhole, subtractMoney } from "./money";
import type { Money } from "./money";

const NBSP = "\u00a0";
const CURRENCIES = [...SUPPORTED_CURRENCIES, "JPY", "KWD", "ISK"] as const;

const usd = (amount: number): Money => ({ amount, currency: "USD" });

describe("minorDigits", () => {
  it("gives the minor unit exponent of each currency", () => {
    for (const c of SUPPORTED_CURRENCIES) expect(minorDigits(c)).toBe(2);
    expect(minorDigits("JPY")).toBe(0);
    expect(minorDigits("ISK")).toBe(0);
    expect(minorDigits("KWD")).toBe(3);
  });

  it("agrees with the fraction digits Intl uses for the currency", () => {
    for (const c of CURRENCIES) {
      const intl = new Intl.NumberFormat("en-GB", { style: "currency", currency: c }).resolvedOptions();
      expect(minorDigits(c), c).toBe(intl.maximumFractionDigits);
    }
  });
});

describe("formatMoney", () => {
  it("writes the code, then the amount, and drops a zero minor part", () => {
    expect(formatMoney(usd(41200))).toBe(`USD${NBSP}412`);
    expect(formatMoney(usd(41237))).toBe(`USD${NBSP}412.37`);
    expect(formatMoney(usd(41230))).toBe(`USD${NBSP}412.30`);
    expect(formatMoney(usd(123456750))).toBe(`USD${NBSP}1,234,567.50`);
    expect(formatMoney(usd(0))).toBe(`USD${NBSP}0`);
    expect(formatMoney(usd(5))).toBe(`USD${NBSP}0.05`);
  });

  it("follows each currency's exponent", () => {
    expect(formatMoney({ amount: 41237, currency: "JPY" })).toBe(`JPY${NBSP}41,237`);
    expect(formatMoney({ amount: 1050, currency: "KWD" })).toBe(`KWD${NBSP}1.050`);
    expect(formatMoney({ amount: 1000, currency: "KWD" })).toBe(`KWD${NBSP}1`);
    expect(formatMoney({ amount: 9900, currency: "EUR" })).toBe(`EUR${NBSP}99`);
  });

  it("is exact for every safe integer amount", () => {
    expect(formatMoney(usd(Number.MAX_SAFE_INTEGER))).toBe(`USD${NBSP}90,071,992,547,409.91`);
    expect(formatMoney(usd(Number.MAX_SAFE_INTEGER - 1))).toBe(`USD${NBSP}90,071,992,547,409.90`);
  });

  it("signs negative amounts, including those under one unit, and shows a signed zero as zero", () => {
    expect(formatMoney(usd(-41237))).toBe(`-USD${NBSP}412.37`);
    expect(formatMoney(usd(-5))).toBe(`-USD${NBSP}0.05`);
    expect(formatMoney(usd(-0))).toBe(`USD${NBSP}0`);
  });

  it("writes a code Intl rejects by hand in the same form", () => {
    expect(formatMoney({ amount: 123456, currency: "X1" })).toBe(`X1${NBSP}1,234.56`);
    expect(formatMoney({ amount: -500, currency: "X1" })).toBe(`-X1${NBSP}5`);
  });
});

describe("majorWholeDigits and minorPart", () => {
  it("split an amount into whole units and a minor part", () => {
    expect(majorWholeDigits(usd(41237))).toBe("412");
    expect(minorPart(usd(41237))).toBe(".37");
    expect(minorPart(usd(41207))).toBe(".07");
    expect(minorPart(usd(41200))).toBeNull();
    expect(majorWholeDigits(usd(99))).toBe("0");
    expect(majorWholeDigits({ amount: 41237, currency: "JPY" })).toBe("41237");
    expect(minorPart({ amount: 41237, currency: "JPY" })).toBeNull();
    expect(majorWholeDigits({ amount: 1050, currency: "KWD" })).toBe("1");
    expect(minorPart({ amount: 1050, currency: "KWD" })).toBe(".050");
  });

  it("carry no sign for a negative amount", () => {
    expect(majorWholeDigits(usd(-41237))).toBe("412");
    expect(minorPart(usd(-41237))).toBe(".37");
  });
});

describe("formatMoney with { whole: true } (amended 2026-11-22, whole-number prices)", () => {
  const whole = { whole: true } as const;

  it("never shows a minor part", () => {
    expect(formatMoney(usd(41200), whole)).toBe(`USD${NBSP}412`);
    expect(formatMoney(usd(41237), whole)).toBe(`USD${NBSP}412`);
    expect(formatMoney(usd(123456750), whole)).toBe(`USD${NBSP}1,234,568`);
  });

  it("rounds to the nearest unit, halves away from zero: .49 down, .50 up", () => {
    expect(formatMoney(usd(41249), whole)).toBe(`USD${NBSP}412`);
    expect(formatMoney(usd(41250), whole)).toBe(`USD${NBSP}413`);
    expect(formatMoney(usd(41251), whole)).toBe(`USD${NBSP}413`);
    expect(formatMoney(usd(49), whole)).toBe(`USD${NBSP}0`);
    expect(formatMoney(usd(50), whole)).toBe(`USD${NBSP}1`);
    expect(formatMoney(usd(99999), whole)).toBe(`USD${NBSP}1,000`);
  });

  it("rounds negatives away from zero on a half, and never shows a negative zero", () => {
    expect(formatMoney(usd(-41250), whole)).toBe(`-USD${NBSP}413`);
    expect(formatMoney(usd(-41249), whole)).toBe(`-USD${NBSP}412`);
    expect(formatMoney(usd(-49), whole)).toBe(`USD${NBSP}0`);
    expect(formatMoney(usd(-0), whole)).toBe(`USD${NBSP}0`);
  });

  it("groups large numbers and stays exact at the largest safe amount", () => {
    expect(formatMoney(usd(100_000_000_000), whole)).toBe(`USD${NBSP}1,000,000,000`);
    expect(formatMoney(usd(Number.MAX_SAFE_INTEGER), whole)).toBe(`USD${NBSP}90,071,992,547,410`);
    expect(formatMoney(usd(Number.MAX_SAFE_INTEGER - 42), whole)).toBe(`USD${NBSP}90,071,992,547,409`);
  });

  it("leaves a currency with no minor unit as it is, and uses the exponent of a three-digit one", () => {
    expect(formatMoney({ amount: 41237, currency: "JPY" }, whole)).toBe(`JPY${NBSP}41,237`);
    expect(formatMoney({ amount: 1499, currency: "KWD" }, whole)).toBe(`KWD${NBSP}1`);
    expect(formatMoney({ amount: 1500, currency: "KWD" }, whole)).toBe(`KWD${NBSP}2`);
  });

  it("writes a code Intl rejects by hand, whole", () => {
    expect(formatMoney({ amount: 123456, currency: "X1" }, whole)).toBe(`X1${NBSP}1,235`);
    expect(formatMoney({ amount: -500, currency: "X1" }, whole)).toBe(`-X1${NBSP}5`);
  });

  it("is exact by default, so the payment page keeps its cents", () => {
    expect(formatMoney(usd(41237))).toBe(`USD${NBSP}412.37`);
    expect(formatMoney(usd(41237), {})).toBe(`USD${NBSP}412.37`);
    expect(formatMoney(usd(41237), { whole: false })).toBe(`USD${NBSP}412.37`);
  });

  it("does not change the amount: the data is exact and only the text is rounded", () => {
    const m = usd(41237);
    formatMoney(m, whole);
    roundToWhole(m);
    expect(m).toEqual({ amount: 41237, currency: "USD" });
  });

  it("majorWholeDigits rounds with the option and cuts without it", () => {
    expect(majorWholeDigits(usd(41250))).toBe("412");
    expect(majorWholeDigits(usd(41250), whole)).toBe("413");
    expect(majorWholeDigits(usd(41249), whole)).toBe("412");
    expect(majorWholeDigits(usd(99950), whole)).toBe("1000");
  });

  it("roundToWhole gives a whole number of units in the same currency", () => {
    expect(roundToWhole(usd(41250))).toEqual(usd(41300));
    expect(roundToWhole(usd(41249))).toEqual(usd(41200));
    expect(roundToWhole(usd(-41250))).toEqual(usd(-41300));
    expect(roundToWhole({ amount: 1500, currency: "KWD" })).toEqual({ amount: 2000, currency: "KWD" });
    expect(roundToWhole({ amount: 7, currency: "JPY" })).toEqual({ amount: 7, currency: "JPY" });
  });

  it("the formatted whole text is the nearest unit of the exact amount, for every currency", () => {
    const currency = fc.constantFrom(...CURRENCIES);
    fc.assert(
      fc.property(currency, fc.integer({ min: 0, max: Number.MAX_SAFE_INTEGER }), (c, amount) => {
        const m = { amount, currency: c };
        const factor = 10 ** minorDigits(c);
        const text = formatMoney(m, whole);
        expect(text.slice(c.length + 1)).not.toContain(".");
        expect(text.slice(c.length + 1).replaceAll(",", "")).toBe(majorWholeDigits(m, whole));
        // The exact distance to the shown unit is at most half a unit.
        const shown = BigInt(majorWholeDigits(m, whole)) * BigInt(factor);
        const diff = shown > BigInt(amount) ? shown - BigInt(amount) : BigInt(amount) - shown;
        expect(diff * 2n <= BigInt(factor)).toBe(true);
      }),
      { numRuns: 300 },
    );
  });
});

describe("addMoney and subtractMoney", () => {
  it("add and subtract in minor units", () => {
    expect(addMoney(usd(41237), usd(63))).toEqual(usd(41300));
    expect(subtractMoney(usd(41237), usd(5237))).toEqual(usd(36000));
  });

  it("throw instead of rounding outside the safe integers", () => {
    expect(() => subtractMoney(usd(Number.MAX_SAFE_INTEGER), usd(-2))).toThrow(RangeError);
    expect(() => addMoney(usd(Number.MIN_SAFE_INTEGER), usd(-1))).toThrow(RangeError);
  });

  it("refuse operands that are already outside the safe integers", () => {
    expect(() => subtractMoney(usd(2 ** 53), usd(2 ** 53 + 1))).toThrow(RangeError);
    expect(() => addMoney(usd(0.5), usd(1))).toThrow(RangeError);
  });

  it("compare currency codes without case", () => {
    expect(addMoney({ amount: 1, currency: "JPY" }, { amount: 2, currency: "jpy" })).toEqual({ amount: 3, currency: "JPY" });
  });

  it("throw on a currency mismatch", () => {
    expect(() => addMoney(usd(1), { amount: 1, currency: "EUR" })).toThrow(RangeError);
    expect(() => subtractMoney(usd(1), { amount: 1, currency: "EUR" })).toThrow(/USD and EUR/);
  });
});

describe("properties", () => {
  const currency = fc.constantFrom(...CURRENCIES);
  // Every safe integer is formatted exactly; the small range is weighted in so ordinary totals are common.
  const amount = fc.oneof(fc.integer({ min: 0, max: 10_000_000 }), fc.integer({ min: 0, max: Number.MAX_SAFE_INTEGER }));
  const money = fc.record({ amount, currency });

  // Feature: property-and-key-rack, Property 8: formatted total and drawn digits agree
  it("P05.8 (part): the drawn digits equal the whole units of the formatted total", () => {
    fc.assert(
      fc.property(money, (m) => {
        const digits = majorWholeDigits(m);
        expect(digits).toMatch(/^\d+$/);
        const formatted = formatMoney(m);
        expect(formatted.startsWith(`${m.currency}${NBSP}`)).toBe(true);
        const number = formatted.slice(m.currency.length + 1);
        const [whole, fraction] = number.split(".");
        expect((whole ?? "").replaceAll(",", "")).toBe(digits);
        // The typeset minor part beside the drawing is the formatted fraction, and absent with it.
        expect(fraction === undefined ? null : `.${fraction}`).toBe(minorPart(m));
      }),
      {
        numRuns: 300,
        examples: [
          [{ amount: 0, currency: "USD" }],
          [{ amount: 1050, currency: "KWD" }],
          [{ amount: 99, currency: "EUR" }],
          [{ amount: Number.MAX_SAFE_INTEGER, currency: "USD" }],
        ],
      },
    );
  });

  // Feature: property-and-key-rack, Property 8: formatted total and drawn digits agree
  it("P05.8 (part): minorPart is null exactly when the minor part is zero", () => {
    fc.assert(
      fc.property(money, (m) => {
        const factor = 10 ** minorDigits(m.currency);
        expect(minorPart(m) === null).toBe(m.amount % factor === 0);
      }),
      { numRuns: 200 },
    );
  });

  // Feature: property-and-key-rack, Property 8: formatted total and drawn digits agree
  it("P05.8 (part): adding back what was subtracted gives the amount", () => {
    const signed = fc.integer({ min: -1_000_000_000_000, max: 1_000_000_000_000 });
    fc.assert(
      fc.property(currency, signed, signed, (c, a, b) => {
        const x = { amount: a, currency: c };
        const y = { amount: b, currency: c };
        expect(addMoney(subtractMoney(x, y), y)).toEqual(x);
      }),
      { numRuns: 200 },
    );
  });
});
