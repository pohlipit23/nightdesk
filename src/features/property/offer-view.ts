// One offer as one key: whether it can be taken, why not, and its full accessible label (R05.3.2, R05.3.4).
// Pure; the clock arrives as `nowMs`.
import { freeWindowStatus } from "../../../shared/cancellation-timeline";
import type { UnconfirmedWhy } from "../../../shared/cancellation-timeline";
import { formatMoney, WHOLE } from "../../../shared/money";
import { formatPartnerTime } from "../../../shared/partner-time";
import type { Offer, OfferRoom } from "../../../shared/schemas/offer";
import { joinWithAnd, keyLabel, labelPhrases } from "./copy";
import type { BlockedReason, OfferView } from "./types";

export type { BlockedReason, OfferView };

/** The offer's rooms in `idx` order (stable for equal indexes). */
export const roomsInOrder = (rooms: readonly OfferRoom[]): OfferRoom[] => [...rooms].sort((a, b) => a.idx - b.idx);

const present = (s: string | null | undefined): s is string => typeof s === "string" && s.trim() !== "";

/**
 * Why the offer cannot be taken, or null when it can (P05.3). Only an expired offer is blocked: on staging
 * every rate can be booked, so non-refundable rates and closed free windows are bookable too (owner,
 * 2026-11-21). Their terms still read plainly in the label and the curse clause. The other reasons stay in
 * `BlockedReason` for their copy.
 */
export function blockedReasonOf(_offer: Offer, _nowMs: number, expired: boolean): BlockedReason | null {
  return expired ? "expired" : null;
}
/**
 * What the key's fob says about the cancellation terms when they are not an open free window, or null when
 * they are. First match wins: `no_terms` (no deadline and no entries), `non_refundable`, `no_free_window`,
 * `deadline_passed` (a window that is not certainly open now: ended, unreadable, or contradicted by a paid
 * entry; `freeWindowStatus`). Information only: none of these blocks the key.
 */
export function termsNoteOf(offer: Offer, nowMs: number): Exclude<BlockedReason, "expired"> | null {
  if (offer.freeCancellationDeadline === null && offer.cancellations.length === 0) return "no_terms";
  if (!offer.refundable) return "non_refundable";
  const status = freeWindowStatus(offer, nowMs);
  if (status.kind === "none") return "no_free_window";
  if (status.kind !== "open") return "deadline_passed";
  return null;
}

/** The board basis of one room: its own text, else the label of its board code, else null. */
export function boardOf(room: OfferRoom, boardLabels: Record<string, string>): string | null {
  if (present(room.boardBasis)) return room.boardBasis.trim();
  const code = room.boardCode;
  // Own keys only: a code such as "constructor" must not read a prototype member.
  if (code !== null && Object.hasOwn(boardLabels, code)) {
    const label = boardLabels[code];
    if (present(label)) return label.trim();
  }
  return null;
}

/** The board of the whole offer: each room's board in `idx` order, distinct values joined with " and ". */
export function offerBoard(offer: Offer, boardLabels: Record<string, string>): string | null {
  const boards = roomsInOrder(offer.rooms)
    .map((room) => boardOf(room, boardLabels))
    .filter((b): b is string => b !== null);
  const joined = joinWithAnd([...new Set(boards)]);
  return joined === "" ? null : joined;
}

/** Every room's beds in `idx` order joined with " and "; null when no room lists a bed. */
export function bedSummary(rooms: OfferRoom[]): string | null {
  const joined = joinWithAnd(roomsInOrder(rooms).flatMap((room) => room.beds));
  return joined === "" ? null : joined;
}

/** The room group name: the room names in `idx` order joined with " and ". */
export function groupNameOf(offer: Offer): string {
  return joinWithAnd(roomsInOrder(offer.rooms).map((room) => room.name));
}

/**
 * The formatted deadline to pass to `blockedReasonText` for a `deadline_passed` key: the deadline when the
 * window certainly ended, else null ("could not be confirmed"), so the key's reason line and its label
 * always agree.
 */
export function endedDeadlineOf(offer: Offer, nowMs: number): string | null {
  const status = freeWindowStatus(offer, nowMs);
  return status.kind === "ended" ? formatPartnerTime(status.end) : null;
}

/** Why the free window is not confirmed at `nowMs`, or null when it is confirmed (open, ended or none). */
export function unconfirmedWhyOf(offer: Offer, nowMs: number): UnconfirmedWhy | null {
  const status = freeWindowStatus(offer, nowMs);
  return status.kind === "unconfirmed" ? status.why : null;
}

/** The cancellation phrase of the label (R05.3.2 criterion 4), from the terms and the clock. */
function cancellationPhrase(offer: Offer, nowMs: number): string {
  if (!offer.refundable) return labelPhrases.nonRefundable;
  const status = freeWindowStatus(offer, nowMs);
  switch (status.kind) {
    case "none":
      return labelPhrases.noFreeWindow;
    case "open":
      return labelPhrases.freeUntil(formatPartnerTime(status.end));
    case "ended":
      return labelPhrases.freeEnded(formatPartnerTime(status.end));
    case "unconfirmed":
      return labelPhrases.deadlineUnconfirmed(status.why);
  }
}

function labelOf(offer: Offer, groupName: string, board: string | null, nowMs: number): string {
  return keyLabel([
    groupName,
    board,
    bedSummary(offer.rooms),
    cancellationPhrase(offer, nowMs),
    labelPhrases.total(formatMoney(offer.total, WHOLE)),
  ]);
}

/**
 * The full accessible label of a key (R05.3.2, P05.6): group name, board, beds, cancellation phrase and
 * "<total> total", separated by commas, leaving out the parts the offer does not have.
 */
export function offerLabel(offer: Offer, groupName: string, nowMs: number, boardLabels: Record<string, string>): string {
  return labelOf(offer, groupName, offerBoard(offer, boardLabels), nowMs);
}

/** One key's view of an offer. `expired` is true while the offers are Expired (R05.7.2). */
export function toOfferView(offer: Offer, nowMs: number, expired: boolean, boardLabels: Record<string, string>): OfferView {
  const blockedReason = blockedReasonOf(offer, nowMs, expired);
  const termsNote = termsNoteOf(offer, nowMs);
  const groupName = groupNameOf(offer);
  const board = offerBoard(offer, boardLabels);
  return {
    offer,
    selectable: blockedReason === null,
    blockedReason,
    termsNote,
    label: labelOf(offer, groupName, board, nowMs),
    board,
    groupName,
    endedDeadline: termsNote === "deadline_passed" ? endedDeadlineOf(offer, nowMs) : null,
    unconfirmedWhy: termsNote === "deadline_passed" ? unconfirmedWhyOf(offer, nowMs) : null,
  };
}
