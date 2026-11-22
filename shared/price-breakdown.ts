// Skeletons in the closet as data: what is charged now, how it splits into room price and taxes, and what
// is due at the hotel on top (R05.4). Built here, rendered by `src/components/closet-breakdown.tsx` on the
// room door (brief 05) and the payment page (brief 06). The Worker calls `dueAtHotelLines` when a stay is
// created (brief 06), so this module has no DOM.
//
// Every amount is integer minor units. The one rounding rule is the per-night average: half up to a whole
// minor unit. Due-at-hotel lines are text from the partner and are never added to any amount.
import { minorDigits, roundToWhole, subtractMoney } from "./money";
import type { Money } from "./money";
import { offerTermsCopy } from "./offer-terms";
import type { PriceBreakdown } from "./offer-terms";
import type { Offer } from "./schemas/offer";
import type { PropertyContent } from "./schemas/property";

type FeeSource = Pick<PropertyContent, "fees" | "onsitePayments">;

/** The nights to divide by: a whole number of at least 1 (a malformed count never divides by zero). */
const safeNights = (nights: number): number => (Number.isInteger(nights) && nights >= 1 ? nights : 1);

/**
 * The average per night, rounded half up to a whole minor unit (R05.4.7): `floor((2 * total + n) / (2 * n))`,
 * computed from the floored quotient and remainder (for integers, `2r >= n` is `r >= ceil(n / 2)`). The
 * remainder comes from `%` and the quotient from an exact division of a multiple, so no intermediate leaves
 * the safe integers, for negative totals too.
 */
export function perNightAverage(total: Money, nights: number): Money {
  return { amount: divideHalfUp(total.amount, safeNights(nights)), currency: total.currency };
}

/**
 * `amount / d` rounded half up to a whole number, from the floored quotient and remainder (see
 * `perNightAverage`). `d` is a positive integer.
 */
function divideHalfUp(amount: number, d: number): number {
  let r = amount % d;
  let q = (amount - r) / d;
  if (r < 0) {
    r += d;
    q -= 1;
  }
  return r >= Math.ceil(d / 2) ? q + 1 : q;
}

/**
 * The average per night in whole major units (amended 2026-11-22, whole-number prices): the exact total
 * divided by the nights and by one major unit, rounded half up once, so it is never rounded twice (a
 * rounded-to-cents average rounded again to units could land a unit away from the exact one). A money
 * amount in minor units that is a multiple of one major unit.
 */
export function perNightAverageWhole(total: Money, nights: number): Money {
  const factor = 10 ** minorDigits(total.currency);
  return { amount: divideHalfUp(total.amount, safeNights(nights) * factor) * factor, currency: total.currency };
}

/**
 * The three amounts of a closet in whole units (amended 2026-11-22, whole-number prices). The total and the
 * taxes are each rounded to the nearest unit from their exact values, and the room price before tax is the
 * shown total minus the shown taxes, so the lines always add up on screen ("USD 11 = USD 5 + USD 6", never
 * "USD 11 = USD 6 + USD 6"). The room price can therefore sit one unit away from its own nearest unit; the
 * total, which is what the guest pays, is always the nearest unit of the exact total. The breakdown itself
 * is not changed.
 */
export function wholeClosetLines(breakdown: Pick<PriceBreakdown, "beforeTax" | "tax" | "total">): Pick<PriceBreakdown, "beforeTax" | "tax" | "total"> {
  const total = roundToWhole(breakdown.total);
  if (breakdown.tax === null) return { beforeTax: null, tax: null, total };
  const tax = roundToWhole(breakdown.tax);
  return { beforeTax: breakdown.beforeTax === null ? null : subtractMoney(total, tax), tax, total };
}

const lines = (values: readonly string[]): string[] => values.map((v) => v.trim()).filter((v) => v !== "");

/**
 * The due-at-hotel lines, in order: every mandatory fee line, then every optional fee line marked
 * "Optional: ", then one payment line when payment types are listed ("Payable at the hotel in USD by:
 * Credit card, Cash"; the types are payment methods, never amounts). The fee lines are the Worker's plain
 * text (it turns the partner's list markup into one line per item); they stay text and are never summed.
 * Blank lines are left out. Empty for a null property.
 */
export function dueAtHotelLines(property: FeeSource | null): string[] {
  if (property === null) return [];
  const copy = offerTermsCopy.closet;
  const out = [...lines(property.fees.mandatory), ...lines(property.fees.optional).map(copy.optionalLine)];
  const types = lines(property.onsitePayments.types);
  if (types.length > 0) out.push(copy.payableAt(property.onsitePayments.currency, types));
  return out;
}

/** True when the tax splits the total into two amounts that are both at least zero, in the same currency. */
function splits(total: Money, tax: Money | null): tax is Money {
  if (tax === null) return false;
  if (tax.currency.toUpperCase() !== total.currency.toUpperCase()) return false;
  return Number.isSafeInteger(tax.amount) && tax.amount >= 0 && tax.amount <= total.amount;
}

/**
 * The closet of one offer (P05.1, P05.2, P05.11, P05.12). With a tax amount, `beforeTax + tax = total`
 * exactly; without one (or with a tax the total cannot hold, which would make a negative line), both are
 * null and the closet says the provider gave no breakdown. A null property means the content could not be
 * read: `dueAtHotelUnavailable`, never "None reported".
 */
export function breakDown(offer: Pick<Offer, "total" | "tax">, property: FeeSource | null, nights: number): PriceBreakdown {
  const { total, tax } = offer;
  const dueAtHotel = dueAtHotelLines(property);
  const split = splits(total, tax);
  return {
    beforeTax: split ? subtractMoney(total, tax) : null,
    tax: split ? { amount: tax.amount, currency: total.currency } : null,
    total,
    perNightAverage: perNightAverage(total, nights),
    nights: safeNights(nights),
    dueAtHotel,
    dueAtHotelEmpty: property !== null && dueAtHotel.length === 0,
    dueAtHotelUnavailable: property === null,
  };
}
