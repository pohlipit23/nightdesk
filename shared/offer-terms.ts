// The terms of one offer as the guest reads them: the price breakdown ("Skeletons in the closet") and the
// cancellation timeline ("The curse clause"). Built by `shared/price-breakdown.ts` and
// `shared/cancellation-timeline.ts`, rendered by `src/components/closet-breakdown.tsx` and
// `src/components/curse-clause.tsx` on the room door (brief 05) and the payment page (brief 06).
//
// The words of those two components and modules live here too, not in a feature's copy file, because
// `shared/` and `src/components/` may not import from a feature. `src/features/property/copy.ts`
// re-exports them. Voice: .kiro/steering/copy-voice.md. Money, dates and terms are never themed.
import type { Money } from "./schemas/search";

export interface PriceBreakdown {
  /** `total - tax` when the offer has a tax amount, else null. `beforeTax + tax = total` exactly. */
  beforeTax: Money | null;
  /** The offer's tax amount, or null when the provider gave none. */
  tax: Money | null;
  /** The total charged now, for the whole stay. */
  total: Money;
  /** `total / nights`, rounded half up to a whole minor unit (the one rounding rule, R05.4.7). */
  perNightAverage: Money;
  nights: number;
  /** Display lines, in order: mandatory fees, optional fees, the payment line. Never summed. */
  dueAtHotel: string[];
  /** True when the content was read and lists nothing: the closet says "None reported". */
  dueAtHotelEmpty: boolean;
  /**
   * True when there is no content to read (the content failed, or 06's `StayView.dueAtHotel` is null):
   * the closet says "Hotel fees could not be loaded..." and never "None reported". `dueAtHotel` is then
   * empty. Never true together with `dueAtHotelEmpty`.
   */
  dueAtHotelUnavailable: boolean;
}

export interface TimelineStep {
  /** At most one `free` step, and it comes first. */
  kind: "free" | "fee";
  /** Partner timestamp as sent; null for the free step. */
  from: string | null;
  /** Partner timestamp as sent; null for "until check-in". */
  to: string | null;
  /** Null for the free step; never above the offer total. */
  fee: Money | null;
  /** The full typeset line, for example "Free to cancel until 8 Dec 2026, 18:00 UTC". */
  text: string;
}

/** Props of `ClosetBreakdown` (`src/components/closet-breakdown.tsx`). Plain data, so brief 06 can pass its own. */
export interface ClosetBreakdownProps {
  breakdown: PriceBreakdown;
  /** Controlled: the closet keeps its state when another key is selected (R05.4.2). Closed by default. */
  open: boolean;
  onOpenChange(open: boolean): void;
  /** Base id for the panel that `aria-controls` names; a `useId()` value when absent. */
  id?: string;
  /**
   * Whole-unit amounts (amended 2026-11-22, whole-number prices). The room door sets it; the payment page
   * leaves it off and keeps exact cents. The total and the taxes are rounded from their exact values and the
   * room price is the shown total minus the shown taxes, so the three lines always add up on screen.
   */
  whole?: boolean;
}

/** Props of `CurseClause` (`src/components/curse-clause.tsx`). */
export interface CurseClauseProps {
  steps: TimelineStep[];
  /** The heading level of "The curse clause" in the caller's outline. */
  headingLevel?: 2 | 3;
  /** A plain line about terms that cannot be confirmed (`windowFaultNote`), shown above the steps. */
  note?: string | null;
}
/** The words of the closet and the curse clause. Amounts and times arrive already formatted. */
export const offerTermsCopy = {
  closet: {
    heading: { costume: "Skeletons in the closet", plain: "Taxes and fees" },
    beforeTax: "Room price before tax",
    taxes: "Taxes",
    totalNow: "Total charged now",
    noBreakdown: "Taxes are included; the provider gave no breakdown",
    dueHeading: "Due at the hotel (not included in the total)",
    noneReported: "None reported",
    unavailable: "Hotel fees could not be loaded. Ask the hotel before you travel.",
    /** "Optional: Parking is available for 15.00 per night." */
    optionalLine: (line: string): string => `Optional: ${line}`,
    /**
     * "Payable at the hotel in USD by: Credit card, Cash", or without "in <currency>" when the currency
     * is null (R05.4.5). `types` are payment methods, never amounts.
     */
    payableAt: (currency: string | null, types: readonly string[]): string =>
      `Payable at the hotel${currency === null ? "" : ` in ${currency}`} by: ${types.join(", ")}`,
  },
  curseClause: {
    heading: { costume: "The curse clause", plain: "Cancellation terms" },
    noTerms: "No cancellation terms were provided",
    /**
     * Beside the steps when the free window cannot be confirmed whatever the clock says (amended 2026-12-01,
     * bugfix cancellation-unconfirmed). Plain words: this is a term, so it is never themed.
     */
    unconfirmed: {
      unreadable: "The free cancellation deadline could not be read. Ask the hotel before you rely on it.",
      contradicted: "These terms disagree: a fee starts before the free cancellation deadline. Ask the hotel which applies.",
    },
    /** The free step: "Free to cancel until 8 Dec 2026, 18:00 UTC". */
    freeUntil: (deadline: string): string => `Free to cancel until ${deadline}`,
    /** A fee step: "From <start> to <end>: <fee>", or "From <start> until check-in: <fee>" when `to` is null. */
    feeStep: (from: string, to: string | null, fee: string): string =>
      to === null ? `From ${from} until check-in: ${fee}` : `From ${from} to ${to}: ${fee}`,
  },
} as const;
