// The Fee_Calculator of the last free minute: what cancelling costs at one instant, and whether the
// supplied terms establish it. Pure (no clock, no I/O, no randomness), so the Worker may use it too.
// It reads the offer's own intervals and free window and never the output of `toTimeline`.
import { capFee, freeWindowEnd, windowFaultNote } from "../cancellation-timeline";
import type { Money } from "../money";
import { certainlyAfter, certainlyNotAfter } from "../partner-time";
import type { Offer } from "../schemas/offer";

export type FeeTerms = Pick<Offer, "freeCancellationDeadline" | "cancellations" | "total">;

export type FeeAnswer =
  | { kind: "confirmed"; fee: Money }
  | { kind: "unconfirmed"; note: string | null };

/**
 * One Policy_Interval. `from` null means "from the start" (only the free window sent as a deadline alone);
 * `to` null means "until check-in". Start inclusive, end exclusive.
 */
export interface PolicyInterval {
  from: string | null;
  to: string | null;
  fee: Money;
  /** True for the free window read from `freeWindowEnd`, listed or added. */
  free: boolean;
}

/**
 * The offer's intervals plus, when the free window was sent only as a deadline, a zero-fee interval that
 * ends at it, so the deadline is honoured either way.
 */
export function policyIntervals(offer: FeeTerms): PolicyInterval[] {
  const end = freeWindowEnd(offer);
  const listed: PolicyInterval[] = offer.cancellations.map((c) => ({
    from: c.from,
    to: c.to === null || c.to.trim() === "" ? null : c.to,
    fee: c.fee,
    free: end !== null && c.fee.amount === 0 && c.to === end,
  }));
  if (end === null || listed.some((i) => i.free)) return listed;
  return [{ from: null, to: end, fee: { amount: 0, currency: offer.total.currency }, free: true }, ...listed];
}

function startedCertainly(i: PolicyInterval, t: number): boolean {
  return i.from === null || certainlyNotAfter(i.from, t);
}
function startedMaybe(i: PolicyInterval, t: number): boolean {
  return i.from === null || !certainlyAfter(i.from, t);
}
function runningCertainly(i: PolicyInterval, t: number): boolean {
  return i.to === null || certainlyAfter(i.to, t);
}
function runningMaybe(i: PolicyInterval, t: number): boolean {
  return i.to === null || !certainlyNotAfter(i.to, t);
}

/** The interval may cover `t`: some reading of its boundaries puts `t` inside it. Unreadable means may. */
export function mayCover(i: PolicyInterval, t: number): boolean {
  return startedMaybe(i, t) && runningMaybe(i, t);
}
/** The interval covers `t` under every reading of its boundaries. */
export function certainlyCovers(i: PolicyInterval, t: number): boolean {
  return startedCertainly(i, t) && runningCertainly(i, t);
}

/**
 * True when a chain of intervals that meet on the same boundary text (one's `to` is the next one's `from`)
 * covers `t` under every reading: the chain certainly started and certainly has not ended. A boundary
 * without an offset then moves both sides together, so it leaves no gap.
 */
function chainCovers(candidates: PolicyInterval[], t: number): boolean {
  const visit = (i: PolicyInterval, seen: Set<PolicyInterval>): boolean => {
    if (runningCertainly(i, t)) return true;
    if (i.to === null) return false;
    for (const next of candidates) {
      if (!seen.has(next) && next.from === i.to) {
        seen.add(next);
        if (visit(next, seen)) return true;
      }
    }
    return false;
  };
  return candidates.some((i) => startedCertainly(i, t) && visit(i, new Set([i])));
}

const sameMoney = (a: Money, b: Money): boolean =>
  a.amount === b.amount && a.currency.toUpperCase() === b.currency.toUpperCase();

/**
 * The cancellation fee the supplied terms establish for `instantMs` (whole epoch ms), capped at the offer
 * total, or Unconfirmed. A fault in the free window (unreadable or contradicted) makes every instant the
 * window may cover Unconfirmed with the existing note. Otherwise the fee is confirmed only when every
 * interval that may cover the instant carries one fee and the instant is certainly covered; a gap, a
 * conflict or a boundary without an offset whose readings straddle the instant with differing fees is not.
 */
export function feeAt(offer: FeeTerms, instantMs: number): FeeAnswer {
  const intervals = policyIntervals(offer);
  const note = windowFaultNote(offer);
  if (note !== null && intervals.some((i) => i.free && mayCover(i, instantMs))) return { kind: "unconfirmed", note };
  const possible = intervals.filter((i) => mayCover(i, instantMs));
  if (possible.length === 0) return { kind: "unconfirmed", note: null };
  const fees = possible.map((i) => capFee(i.fee, offer.total));
  const first = fees[0] as Money;
  if (!fees.every((f) => sameMoney(f, first))) return { kind: "unconfirmed", note: null };
  if (!possible.some((i) => certainlyCovers(i, instantMs)) && !chainCovers(possible, instantMs)) {
    return { kind: "unconfirmed", note: null };
  }
  return { kind: "confirmed", fee: { amount: first.amount, currency: first.currency } };
}
