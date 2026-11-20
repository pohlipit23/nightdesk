import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { SUPPORTED_CURRENCIES } from "./currency";
import { formatMoney } from "./money";
import { describeDiff, formatStayMoney, moneyDiff, moneyEquals, signedAmount } from "./stay-money";

describe("moneyEquals", () => {
  it("compares currency and integer amount", () => {
    expect(moneyEquals({ amount: 41200, currency: "USD" }, { amount: 41200, currency: "USD" })).toBe(true);
    expect(moneyEquals({ amount: 41200, currency: "USD" }, { amount: 41200, currency: "usd" })).toBe(true);
    expect(moneyEquals({ amount: 41200, currency: "USD" }, { amount: 41201, currency: "USD" })).toBe(false);
    expect(moneyEquals({ amount: 41200, currency: "USD" }, { amount: 41200, currency: "EUR" })).toBe(false);
  });
});

describe("moneyDiff", () => {
  it("gives direction and absolute amount", () => {
    expect(moneyDiff({ amount: 52000, currency: "EUR" }, { amount: 49600, currency: "EUR" })).toEqual({
      direction: "up",
      amount: { amount: 2400, currency: "EUR" },
    });
    expect(moneyDiff({ amount: 48400, currency: "EUR" }, { amount: 49600, currency: "EUR" }).direction).toBe("down");
    expect(moneyDiff({ amount: 1, currency: "EUR" }, { amount: 1, currency: "EUR" })).toEqual({
      direction: "same",
      amount: { amount: 0, currency: "EUR" },
    });
  });

  it("refuses totals in two currencies", () => {
    expect(() => moneyDiff({ amount: 1, currency: "EUR" }, { amount: 1, currency: "USD" })).toThrow("currency_mismatch");
  });

  it("describes the difference with the currency code", () => {
    expect(describeDiff(moneyDiff({ amount: 52000, currency: "EUR" }, { amount: 49600, currency: "EUR" }))).toBe("Up EUR 24");
    expect(describeDiff(moneyDiff({ amount: 48450, currency: "EUR" }, { amount: 49600, currency: "EUR" }))).toBe(
      "Down EUR 11.50, a saving",
    );
    expect(describeDiff(moneyDiff({ amount: 5, currency: "EUR" }, { amount: 5, currency: "EUR" }))).toBe("No change");
  });

  it("formats every amount with brief 05's formatMoney", () => {
    for (const m of [
      { amount: 41200, currency: "USD" },
      { amount: 41237, currency: "USD" },
      { amount: 412, currency: "JPY" },
      { amount: 41200, currency: "NOPE1" },
    ]) {
      expect(formatStayMoney(m)).toBe(formatMoney(m));
    }
    expect(formatStayMoney({ amount: 41200, currency: "USD" })).toBe("USD 412");
    expect(formatStayMoney({ amount: 412, currency: "JPY" })).toBe("JPY 412");
  });
});

describe("properties", () => {
  const amount = fc.integer({ min: 0, max: 100_000_000 });
  const currency = fc.constantFrom(...SUPPORTED_CURRENCIES);

  // Feature: guest-ledger-and-payment-page, Property 18: Price difference has the right direction and amount
  it("P06.18 moneyDiff gives the direction and absolute difference, previous + signed = current, and 'a saving' only when lower", () => {
    fc.assert(
      fc.property(currency, amount, amount, (cur, prevAmount, nextAmount) => {
        const prev = { amount: prevAmount, currency: cur };
        const next = { amount: nextAmount, currency: cur };
        const diff = moneyDiff(next, prev);
        expect(diff.amount.currency).toBe(cur);
        expect(diff.amount.amount).toBe(Math.abs(nextAmount - prevAmount));
        expect(diff.amount.amount).toBeGreaterThanOrEqual(0);
        expect(prev.amount + signedAmount(diff)).toBe(next.amount);
        const expected = nextAmount > prevAmount ? "up" : nextAmount < prevAmount ? "down" : "same";
        expect(diff.direction).toBe(expected);
        expect(describeDiff(diff).includes("a saving")).toBe(nextAmount < prevAmount);
        expect(moneyEquals(prev, next)).toBe(diff.direction === "same");
      }),
      { numRuns: 200, examples: [["USD", 0, 0], ["EUR", 49600, 52000], ["GBP", 52000, 49600]] },
    );
  });
});
