// The SPA reads minor units with `minorDigits` (shared/money.ts); the Worker writes them with
// `toMinorUnits`. If the two ever disagree, every amount on the room door is off by a power of ten.
import { describe, expect, it } from "vitest";
import { SUPPORTED_CURRENCIES } from "../../shared/currency";
import { formatMoney, minorDigits } from "../../shared/money";
import { toMinorUnits } from "./normalize";

const CURRENCIES = [...SUPPORTED_CURRENCIES, "JPY", "KWD", "ISK"];

describe("money agreement between the Worker and shared/money.ts", () => {
  it.each(CURRENCIES)("one major unit of %s is 10 ** minorDigits minor units", (currency) => {
    expect(10 ** minorDigits(currency)).toBe(toMinorUnits(1, currency));
  });

  it.each(CURRENCIES)("an amount the Worker wrote in %s formats back to the same number", (currency) => {
    const formatted = formatMoney({ amount: toMinorUnits(1234.5, currency), currency });
    const digits = minorDigits(currency);
    const expected = digits === 0 ? "1,235" : `1,234.5${"0".repeat(digits - 1)}`;
    expect(formatted).toBe(`${currency}\u00a0${expected}`);
  });
});
