// What the hall's three Buttons may do, and why not (R04.11.4, amended 2026-12-01). The Buttons are always
// rendered, so the tab order never changes under a guest while the hotels answer; only their state does.
import { hallCopy, notices } from "./copy";
import type { SearchStatus } from "./types";

export type HallReason = "first" | "last" | "none";

export interface HallControlInput {
  status: SearchStatus;
  doorCount: number;
  /** 0-based current door, null while the hall has no doors. */
  current: number | null;
  canShowMore: boolean;
  /** The search had filters, so the no-results line names them. */
  filtered: boolean;
}

export interface HallControlState {
  /** A real door is current. */
  hasCurrent: boolean;
  prev: { disabled: boolean; reason: HallReason | null };
  open: { disabled: boolean; reason: HallReason | null };
  next: { disabled: boolean; reason: HallReason | null };
  /** The text of the "none" reason: why the hall has no door to walk to or open. */
  noneText: string;
}

/** Why the hall has no door, by where the search stands. */
export function noDoorReason(status: SearchStatus, filtered: boolean): string {
  if (status === "idle" || status === "searching") return hallCopy.reasons.stillAnswering;
  if (status === "complete" || status === "empty") return (filtered ? notices.emptyFiltered : notices.empty).plain;
  return hallCopy.reasons.endedEmpty;
}

export function hallControlState({ status, doorCount, current, canShowMore, filtered }: HallControlInput): HallControlState {
  const hasCurrent = current !== null && Number.isInteger(current) && current >= 0 && current < doorCount;
  const atFirst = hasCurrent && current === 0;
  const atLast = hasCurrent && current === doorCount - 1;
  const none = hasCurrent ? null : ("none" as const);
  return {
    hasCurrent,
    prev: { disabled: !hasCurrent || atFirst, reason: none ?? (atFirst ? "first" : null) },
    open: { disabled: !hasCurrent, reason: none },
    next: { disabled: !hasCurrent || (atLast && !canShowMore), reason: none ?? (atLast && !canShowMore ? "last" : null) },
    noneText: noDoorReason(status, filtered),
  };
}
