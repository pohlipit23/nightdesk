import { formatMoney } from "./money";
import type { Money } from "./schemas/search";

export type MoneyDirection = "up" | "down" | "same";

export interface MoneyDiff {
  direction: MoneyDirection;
  /** The absolute difference, never negative, in the currency of both totals. */
  amount: Money;
}

/** Same currency (case-insensitive code) and the same integer amount in minor units. */
export function moneyEquals(a: Money, b: Money): boolean {
  return a.currency.toUpperCase() === b.currency.toUpperCase() && a.amount === b.amount;
}

/**
 * How `next` differs from `prev`. Both must be in one currency: a stay never changes currency, so a mismatch is a
 * programming error and throws instead of producing a meaningless difference.
 */
export function moneyDiff(next: Money, prev: Money): MoneyDiff {
  if (next.currency.toUpperCase() !== prev.currency.toUpperCase()) throw new Error("currency_mismatch");
  const delta = next.amount - prev.amount;
  const amount = { amount: Math.abs(delta), currency: next.currency };
  if (delta > 0) return { direction: "up", amount };
  if (delta < 0) return { direction: "down", amount };
  return { direction: "same", amount };
}

/** The signed difference in minor units: previous + signedAmount(diff) = next. */
export function signedAmount(diff: MoneyDiff): number {
  if (diff.direction === "down") return -diff.amount.amount;
  return diff.amount.amount;
}

/** Every stay amount is written by brief 05's formatMoney ("USD 412", "EUR 24.50"), so the pages agree. */
export function formatStayMoney(money: Money): string {
  return formatMoney(money);
}

/** The difference line of the price shift dialog (R06.7.6): "Up USD 24.00", "Down USD 12.00, a saving". */
export function describeDiff(diff: MoneyDiff): string {
  if (diff.direction === "same") return "No change";
  const amount = formatStayMoney(diff.amount);
  return diff.direction === "up" ? `Up ${amount}` : `Down ${amount}, a saving`;
}
