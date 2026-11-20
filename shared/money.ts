// Money for display and for the few sums the SPA makes. Amounts are integer minor units (`MoneySchema`);
// every sum stays an integer, and the only division happens when an amount is formatted.
// Shared by the room door (brief 05), the payment page (brief 06) and the Worker.
import { currencyExponent } from "./currency";
import type { Money } from "./schemas/search";

export type { Money };

/**
 * Digits after the decimal point of the currency's minor unit (2 for USD, 0 for JPY, 3 for KWD).
 * The same table the Worker uses to build minor units (`currencyExponent`), so the SPA never reads an
 * amount with a different exponent than the one it was written with.
 */
export function minorDigits(currency: string): number {
  return currencyExponent(currency);
}

// Valid ISO 4217 shape only, so a malformed code never reaches Intl and never grows the cache.
const CURRENCY_CODE = /^[A-Za-z]{3}$/;
const formatters = new Map<string, Intl.NumberFormat>();

// One formatter per currency for the whole major units only. The minor part is appended from the integer
// remainder, so no amount is ever divided into a float (exact for every safe integer) and the result does
// not depend on runtime support for `trailingZeroDisplay`. Null when Intl rejects the code.
function wholeFormatterFor(currency: string): Intl.NumberFormat | null {
  const cached = formatters.get(currency);
  if (cached !== undefined) return cached;
  if (!CURRENCY_CODE.test(currency)) return null;
  try {
    const formatter = new Intl.NumberFormat("en-GB", {
      style: "currency",
      currency,
      currencyDisplay: "code",
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    });
    formatters.set(currency, formatter);
    return formatter;
  } catch {
    return null;
  }
}

const groupedWhole = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 0 });

/**
 * "USD 412", "USD 412.37", "JPY 41,237": `Intl.NumberFormat("en-GB")` with the currency code, and the
 * minor part left out when it is zero (the output of `trailingZeroDisplay: "stripIfInteger"` with the
 * currency's own fraction digits). The code and the number are joined by a no-break space (U+00A0), as
 * Intl writes it, so they never wrap apart. A currency code Intl rejects is written the same way by hand.
 */
export function formatMoney(m: Money): string {
  const whole = Number(majorWholeDigits(m));
  const minor = minorPart(m);
  // `amount < 0` is false for -0, so a signed zero is shown as zero; -5 cents keeps its sign as "-0.05".
  const negative = m.amount < 0;
  const formatter = wholeFormatterFor(m.currency);
  if (formatter === null) return `${negative ? "-" : ""}${m.currency}\u00a0${groupedWhole.format(whole)}${minor ?? ""}`;
  const parts = formatter.formatToParts(negative ? -whole : whole);
  if (minor === null) return parts.map((p) => p.value).join("");
  // The minor part goes straight after the last digit group, before any trailing literal or code.
  let last = -1;
  parts.forEach((p, i) => {
    if (p.type === "integer" || p.type === "group") last = i;
  });
  return parts.map((p, i) => (i === last ? p.value + minor : p.value)).join("");
}
/** The whole major units of the amount as digits only, with no sign and no separators: "412" for 41237 USD. */
export function majorWholeDigits(m: Money): string {
  const factor = 10 ** minorDigits(m.currency);
  const abs = Math.abs(m.amount);
  // Integer remainder and an exact division of a multiple: no floating point rounding at any size.
  return String((abs - (abs % factor)) / factor);
}

/** ".37" for 41237 USD, ".050" for 1050 KWD; null when the minor part is zero or the currency has none. */
export function minorPart(m: Money): string | null {
  const digits = minorDigits(m.currency);
  if (digits === 0) return null;
  const minor = Math.abs(m.amount) % 10 ** digits;
  return minor === 0 ? null : `.${String(minor).padStart(digits, "0")}`;
}

function assertOperands(a: Money, b: Money): void {
  // Amounts that are already unsafe may have rounded to equal values; refuse them rather than add them.
  if (!Number.isSafeInteger(a.amount) || !Number.isSafeInteger(b.amount)) {
    throw new RangeError("Amount outside the safe integer range");
  }
  // Codes are compared without case ("usd" is USD); the result keeps the first operand's code.
  if (a.currency.toUpperCase() !== b.currency.toUpperCase()) {
    throw new RangeError(`Currency mismatch: ${a.currency} and ${b.currency}`);
  }
}

// A sum outside the safe integers would be rounded silently; refuse it instead.
function exact(amount: number, currency: string): Money {
  if (!Number.isSafeInteger(amount)) throw new RangeError("Amount outside the safe integer range");
  return { amount, currency };
}

/** The sum in minor units. Throws a RangeError when the currencies differ or the sum is not a safe integer. */
export function addMoney(a: Money, b: Money): Money {
  assertOperands(a, b);
  return exact(a.amount + b.amount, a.currency);
}

/** `a` minus `b` in minor units. Throws a RangeError when the currencies differ or the result is not a safe integer. */
export function subtractMoney(a: Money, b: Money): Money {
  assertOperands(a, b);
  return exact(a.amount - b.amount, a.currency);
}
