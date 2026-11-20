// The curse clause as data: when cancelling stops being free, and what it costs after (R05.5). Built here,
// rendered by `src/components/curse-clause.tsx` on the room door (brief 05) and the payment page (brief 06).
// Pure, with no DOM, so the Worker may use it too.
import { formatMoney } from "./money";
import { offerTermsCopy } from "./offer-terms";
import type { TimelineStep } from "./offer-terms";
import { formatPartnerTime, partnerInstant } from "./partner-time";
import type { CancellationStep, Offer } from "./schemas/offer";

/** A start time that cannot be read sorts after every one that can. */
const rank = (raw: string | null): number => {
  if (raw === null) return Number.POSITIVE_INFINITY;
  return partnerInstant(raw) ?? Number.POSITIVE_INFINITY;
};

const isBlank = (s: string | null): boolean => s === null || s.trim() === "";

/**
 * The end of the free cancellation window, as the partner sent it: `freeCancellationDeadline` when present;
 * else the `to` of a zero-fee entry that starts no later than any other entry (R05.5.2), when that `to` is
 * not null; else null (no free window).
 */
export function freeWindowEnd(offer: Pick<Offer, "freeCancellationDeadline" | "cancellations">): string | null {
  if (!isBlank(offer.freeCancellationDeadline)) return offer.freeCancellationDeadline;
  const entries = offer.cancellations;
  if (entries.length === 0) return null;
  const earliest = Math.min(...entries.map((e) => rank(e.from)));
  if (!Number.isFinite(earliest)) return null;
  // Of the entries that start first, the zero-fee one in arrival order.
  const free = entries.find((e) => e.fee.amount === 0 && rank(e.from) === earliest);
  if (free === undefined || isBlank(free.to)) return null;
  return free.to;
}

let clampLogged = false;

function clampFee(fee: CancellationStep["fee"], total: Offer["total"]): CancellationStep["fee"] {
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
 * (`formatPartnerTime`, `formatMoney`); an empty list means "No cancellation terms were provided".
 */
export function toTimeline(offer: Pick<Offer, "freeCancellationDeadline" | "cancellations" | "total">): TimelineStep[] {
  const copy = offerTermsCopy.curseClause;
  const steps: TimelineStep[] = [];
  const end = freeWindowEnd(offer);
  if (end !== null) {
    steps.push({ kind: "free", from: null, to: end, fee: null, text: copy.freeUntil(formatPartnerTime(end)) });
  }
  const fees = offer.cancellations
    .map((entry, index) => ({ entry, index, from: rank(entry.from), to: rank(entry.to) }))
    .filter(({ entry }) => entry.fee.amount > 0)
    .sort((a, b) => a.from - b.from || a.to - b.to || a.entry.fee.amount - b.entry.fee.amount || a.index - b.index);
  for (const { entry } of fees) {
    const fee = clampFee(entry.fee, offer.total);
    const to = isBlank(entry.to) ? null : entry.to;
    steps.push({
      kind: "fee",
      from: entry.from,
      to,
      fee,
      text: copy.feeStep(formatPartnerTime(entry.from), to === null ? null : formatPartnerTime(to), formatMoney(fee)),
    });
  }
  return steps;
}
