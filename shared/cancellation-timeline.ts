// The curse clause as data: when cancelling stops being free, and what it costs after (R05.5). Built here,
// rendered by `src/components/curse-clause.tsx` on the room door (brief 05) and the payment page (brief 06).
// Pure, with no DOM, so the Worker may use it too.
import { formatMoney } from "./money";
import type { FormatMoneyOptions } from "./money";
import { offerTermsCopy } from "./offer-terms";
import type { TimelineStep } from "./offer-terms";
import {
  certainlyAfter,
  certainlyNotAfter,
  certainlyNotBefore,
  formatPartnerTime,
  partnerInstant,
  partnerInstantRange,
} from "./partner-time";
import type { CancellationStep, Offer } from "./schemas/offer";

/** A start time that cannot be read sorts after every one that can. */
const rank = (raw: string | null): number => {
  if (raw === null) return Number.POSITIVE_INFINITY;
  return partnerInstant(raw) ?? Number.POSITIVE_INFINITY;
};

const isBlank = (s: string | null): boolean => s === null || s.trim() === "";

/** Ascending order of two ranks; two unreadable (infinite) ranks are equal. */
function compare(a: number, b: number): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

type Terms = Pick<Offer, "freeCancellationDeadline" | "cancellations">;

/**
 * The end of the free cancellation window, as the partner sent it: `freeCancellationDeadline` whenever it
 * is not null (even when it cannot be read: a deadline that was sent is never replaced by a guess); else
 * the `to` of a zero-fee entry whose interval reads in order (`to` not before `from`), that certainly starts
 * no later than any other entry (R05.5.2), and whose end no paid entry certainly falls inside (so the
 * window never claims a free period the partner also charges for); else null (no free window). The first
 * such entry in arrival order wins. "Certainly" matters for times without an offset (`certainlyNotBefore`).
 */
export function freeWindowEnd(offer: Terms): string | null {
  if (offer.freeCancellationDeadline !== null) return offer.freeCancellationDeadline;
  const entries = offer.cancellations;
  const paid = entries.filter((e) => e.fee.amount > 0);
  const free = entries.find(
    (f) =>
      f.fee.amount === 0 &&
      f.to !== null &&
      certainlyNotBefore(f.to, f.from) &&
      entries.every((e) => e === f || certainlyNotBefore(e.from, f.from)) &&
      paid.every((p) => certainlyNotBefore(p.from, f.to as string)),
  );
  return free === undefined ? null : free.to;
}

/**
 * Where the free window stands at `nowMs`, for the selection gate and the key's words (one source, so they
 * never disagree):
 * - `none`: the offer has no free window.
 * - `open`: it certainly ends after now (for a time without an offset, even at its earliest reading).
 * - `ended`: it certainly ended (for a time without an offset, even at its latest reading).
 * - `unconfirmed`: the end cannot be read, its readings straddle now, or a paid entry may start before it
 *   (contradictory terms). Treated as not bookable, and never described as open or ended.
 */
export type FreeWindowStatus =
  | { kind: "none" }
  | { kind: "open"; end: string }
  | { kind: "ended"; end: string }
  | { kind: "unconfirmed"; end: string };

export function freeWindowStatus(offer: Terms, nowMs: number): FreeWindowStatus {
  const end = freeWindowEnd(offer);
  if (end === null) return { kind: "none" };
  // Contradictory terms stay unconfirmed on both sides of the deadline: the window was never confirmed.
  if (!confirmedWindowEnd(offer, end)) return { kind: "unconfirmed", end };
  if (certainlyNotAfter(end, nowMs)) return { kind: "ended", end };
  if (certainlyAfter(end, nowMs)) return { kind: "open", end };
  return { kind: "unconfirmed", end };
}

/**
 * True when `end` can be read and no paid entry may start before it, so the free window it closes does not
 * contradict a fee the partner also lists.
 */
function confirmedWindowEnd(offer: Terms, end: string): boolean {
  if (partnerInstantRange(end) === null) return false;
  return offer.cancellations.every((e) => e.fee.amount <= 0 || certainlyNotBefore(e.from, end));
}

let clampLogged = false;

function clampFee(fee: CancellationStep["fee"], total: Offer["total"]): CancellationStep["fee"] {
  // A negative total is not a price; it caps nothing.
  if (total.amount < 0) return fee;
  if (fee.currency.toUpperCase() !== total.currency.toUpperCase() || fee.amount <= total.amount) return fee;
  // The partner should never charge more than the stay to cancel it; show at most the total.
  if (!clampLogged) {
    clampLogged = true;
    console.warn("cancellation-timeline: a cancellation fee above the offer total was shown as the total");
  }
  return { amount: total.amount, currency: fee.currency };
}

/**
 * The steps of the curse clause (P05.5): the free step first when there is a free window, then one step
 * per entry with a fee above zero, ordered by start, then end (null last), then fee, then arrival. Zero-fee
 * entries are folded into the free step. No fee is above the offer total. Every text is typeset as sent
 * (`formatPartnerTime`, `formatMoney`); an empty list means "No cancellation terms were provided". Fee
 * amounts are exact by default (the payment page) and in whole units with `{ whole: true }` (amended
 * 2026-11-22, whole-number prices); the `fee` field of a step is always the exact amount.
 */
export function toTimeline(
  offer: Pick<Offer, "freeCancellationDeadline" | "cancellations" | "total">,
  options: FormatMoneyOptions = {},
): TimelineStep[] {
  const copy = offerTermsCopy.curseClause;
  const steps: TimelineStep[] = [];
  const end = freeWindowEnd(offer);
  // A blank deadline says nothing to show, and a deadline a paid entry contradicts is not promised as free;
  // either way the offer is blocked (`freeWindowStatus`). An unreadable deadline is shown as sent.
  const contradicted = end !== null && partnerInstantRange(end) !== null && !confirmedWindowEnd(offer, end);
  if (end !== null && !isBlank(end) && !contradicted) {
    steps.push({ kind: "free", from: null, to: end, fee: null, text: copy.freeUntil(formatPartnerTime(end)) });
  }
  const fees = offer.cancellations
    .map((entry, index) => {
      const to = isBlank(entry.to) ? null : entry.to;
      // An entry with no end ("until check-in") sorts after every entry with one, readable or not.
      return { entry, index, to, from: rank(entry.from), open: to === null ? 1 : 0, toRank: rank(to) };
    })
    .filter(({ entry }) => entry.fee.amount > 0)
    .sort(
      (a, b) =>
        compare(a.from, b.from) ||
        a.open - b.open ||
        compare(a.toRank, b.toRank) ||
        a.entry.fee.amount - b.entry.fee.amount ||
        a.index - b.index,
    );
  for (const { entry, to } of fees) {
    const fee = clampFee(entry.fee, offer.total);
    steps.push({
      kind: "fee",
      from: entry.from,
      to,
      fee,
      text: copy.feeStep(formatPartnerTime(entry.from), to === null ? null : formatPartnerTime(to), formatMoney(fee, options)),
    });
  }
  return steps;
}
