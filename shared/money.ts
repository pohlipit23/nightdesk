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

// `trailingZeroDisplay` is ES2023 Intl; the app and Worker libs are ES2022, so the option is typed here.
type FormatOptions = Intl.NumberFormatOptions & { trailingZeroDisplay?: "auto" | "stripIfInteger" };

const formatters = new Map<string, Intl.NumberFormat | null>();

// One formatter per currency. The fraction digits are pinned to `minorDigits` so the formatted amount
// always shows exactly the minor part this module computes. Null when Intl rejects the code.
function formatterFor(currency: string): Intl.NumberFormat | null {
  const cached = formatters.get(currency);
  if (cached !== undefined) return cached;
  const digits = minorDigits(currency);
  const options: FormatOptions = {
    style: "currency",
    currency,
    currencyDisplay: "code",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
    trailingZeroDisplay: "stripIfInteger",
  };
  let formatter: Intl.NumberFormat | null;
  try {
    formatter = new Intl.NumberFormat("en-GB", options);
  } catch {
    formatter = null;
  }
  formatters.set(currency, formatter);
  return formatter;
}

const groupedWhole = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 0 });

/**
 * "USD 412", "USD 412.37", "JPY 41,237": `Intl.NumberFormat("en-GB")` with the currency code, and the
 * minor part left out when it is zero. The code and the number are joined by a no-break space (U+00A0),
 * as Intl writes it, so they never wrap apart. A currency code Intl rejects is written the same way by hand.
 */
export function formatMoney(m: Money): string {
  const formatter = formatterFor(m.currency);
  if (formatter !== null) return formatter.format(m.amount / 10 ** minorDigits(m.currency));
  const sign = m.amount < 0 ? "-" : "";
  return `${sign}${m.currency}\u00a0${groupedWhole.format(Number(majorWholeDigits(m)))}${minorPart(m) ?? ""}`;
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

function assertSameCurrency(a: Money, b: Money): void {
  if (a.currency !== b.currency) throw new RangeError(`Currency mismatch: ${a.currency} and ${b.currency}`);
}

/** The sum in minor units. Throws a RangeError when the currencies differ. */
export function addMoney(a: Money, b: Money): Money {
  assertSameCurrency(a, b);
  return { amount: a.amount + b.amount, currency: a.currency };
}

/** `a` minus `b` in minor units. Throws a RangeError when the currencies differ. */
export function subtractMoney(a: Money, b: Money): Money {
  assertSameCurrency(a, b);
  return { amount: a.amount - b.amount, currency: a.currency };
}
