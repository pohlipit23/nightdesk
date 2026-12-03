// The clock model of the last free minute: the span the terms cover, where the fee changes, the stops the
// clock offers, where it opens, and how a move between two settled instants reads (stamp, ink lift or
// nothing). Pure: "now" and check-in are arguments, so the room door passes the real clock and the gallery
// its fixed sample clock, and neither leaks into the other.
import { formatMoney, minorDigits, roundToWhole } from "../money";
import { partnerInstantRange } from "../partner-time";
import { feeClockCopy } from "./copy";
import { feeAt, policyIntervals } from "./fee-at-time";
import type { FeeAnswer, FeeTerms } from "./fee-at-time";

export const MINUTE_MS = 60_000;

export interface Span {
  startMs: number;
  endMs: number;
}

/** Every readable boundary of the terms, as its range of readings. */
function boundaryRanges(offer: FeeTerms) {
  const raws: string[] = [];
  for (const i of policyIntervals(offer)) {
    if (i.from !== null) raws.push(i.from);
    if (i.to !== null) raws.push(i.to);
  }
  return raws.map((raw) => partnerInstantRange(raw)).filter((r) => r !== null);
}

/**
 * From the earliest interval start (or now, whichever is later) to the end of the last interval. An
 * interval with no end runs to `checkInMs` when given, else to the last readable boundary. A span that
 * would end before it starts (the terms are over) is the single instant at its start.
 */
export function coveredSpan(offer: FeeTerms, nowMs: number, checkInMs?: number | null): Span {
  const intervals = policyIntervals(offer);
  if (intervals.length === 0) return { startMs: nowMs, endMs: nowMs };
  const ranges = boundaryRanges(offer);
  const lastBoundary = ranges.reduce((m, r) => Math.max(m, r.latest), Number.NEGATIVE_INFINITY);
  let earliest = Number.POSITIVE_INFINITY;
  let end = Number.NEGATIVE_INFINITY;
  for (const i of intervals) {
    if (i.from === null) earliest = Number.NEGATIVE_INFINITY;
    else {
      const r = partnerInstantRange(i.from);
      if (r !== null) earliest = Math.min(earliest, r.earliest);
    }
    if (i.to === null) {
      const open = checkInMs ?? lastBoundary;
      if (Number.isFinite(open)) end = Math.max(end, open);
    } else {
      const r = partnerInstantRange(i.to);
      if (r !== null) end = Math.max(end, r.latest);
    }
  }
  const startMs = Math.max(nowMs, Number.isFinite(earliest) ? earliest : nowMs);
  const endMs = Number.isFinite(end) ? Math.max(end, startMs) : startMs;
  return { startMs, endMs };
}

export function clampToSpan(span: Span, t: number): number {
  return Math.min(span.endMs, Math.max(span.startMs, t));
}

const sameFee = (a: FeeAnswer, b: FeeAnswer): boolean =>
  a.kind === "confirmed" && b.kind === "confirmed" && a.fee.amount === b.fee.amount && a.fee.currency === b.fee.currency;

/**
 * Instants inside the span where the confirmed fee changes, ascending. The answer can change only at a
 * boundary reading (or the millisecond after one, for fractions finer than a millisecond), so those are
 * the only candidates. An Unconfirmed stretch is not a change: the change is where the next confirmed fee
 * that differs from the last one begins.
 */
export function feeChanges(offer: FeeTerms, nowMs: number, checkInMs?: number | null): number[] {
  const span = coveredSpan(offer, nowMs, checkInMs);
  const candidates = new Set<number>();
  for (const r of boundaryRanges(offer)) {
    for (const t of [r.earliest, r.latest]) {
      candidates.add(t);
      if (r.beyondMs) candidates.add(t + 1);
    }
  }
  const sorted = [...candidates].filter((t) => t > span.startMs && t <= span.endMs).sort((a, b) => a - b);
  const changes: number[] = [];
  let last = feeAt(offer, span.startMs);
  for (const t of sorted) {
    const answer = feeAt(offer, t);
    if (answer.kind !== "confirmed") continue;
    if (last.kind === "confirmed" && !sameFee(last, answer)) changes.push(t);
    last = answer;
  }
  return changes;
}

const ascendingUnique = (values: number[]): number[] => [...new Set(values)].sort((a, b) => a - b);

/**
 * The stops the clock offers: the minute before each fee change and the change itself, the span start
 * and end, and now, all clamped into the span, ascending and de-duplicated.
 */
export function snapPoints(offer: FeeTerms, nowMs: number, checkInMs?: number | null): number[] {
  const span = coveredSpan(offer, nowMs, checkInMs);
  const raw = [span.startMs, span.endMs, nowMs];
  for (const c of feeChanges(offer, nowMs, checkInMs)) raw.push(c - MINUTE_MS, c);
  return ascendingUnique(raw.map((t) => clampToSpan(span, t)));
}

/**
 * One minute before the first fee change after now when that minute lies in the span; else now (held
 * inside the span, for terms that start later than now).
 */
export function startingPreview(offer: FeeTerms, nowMs: number, checkInMs?: number | null): number {
  const span = coveredSpan(offer, nowMs, checkInMs);
  const next = feeChanges(offer, nowMs, checkInMs).find((c) => c > nowMs);
  if (next !== undefined) {
    const before = next - MINUTE_MS;
    if (before >= nowMs && before >= span.startMs && before <= span.endMs) return before;
  }
  return clampToSpan(span, nowMs);
}

/** The snap point nearest `t`; a tie goes to the earlier point. `snaps` is ascending and not empty. */
export function nearestSnap(snaps: readonly number[], t: number): number {
  let best = snaps[0] as number;
  for (const s of snaps) if (Math.abs(s - t) < Math.abs(best - t)) best = s;
  return best;
}

/**
 * How the confirmed fee moved between two settled instants: `stamp` when it rose, `lift` when it fell,
 * `none` when it stayed, when either side is Unconfirmed, and for a reset (the same instant twice).
 */
export function crossing(offer: FeeTerms, fromMs: number, toMs: number): "stamp" | "lift" | "none" {
  if (fromMs === toMs) return "none";
  const a = feeAt(offer, fromMs);
  const b = feeAt(offer, toMs);
  if (a.kind !== "confirmed" || b.kind !== "confirmed") return "none";
  if (b.fee.amount > a.fee.amount) return "stamp";
  if (b.fee.amount < a.fee.amount) return "lift";
  return "none";
}

/**
 * The Cancellation fee text: the room door's whole units; "Less than USD 1" for a positive fee that rounds
 * to nothing; the fixed sentence for Unconfirmed, with the existing note kept beside it.
 */
export function feeDisplay(answer: FeeAnswer): { text: string; note: string | null } {
  if (answer.kind === "unconfirmed") return { text: feeClockCopy.unconfirmed, note: answer.note };
  const { fee } = answer;
  if (fee.amount > 0 && roundToWhole(fee).amount === 0) {
    const one = { amount: 10 ** minorDigits(fee.currency), currency: fee.currency };
    return { text: feeClockCopy.lessThan(formatMoney(one, { whole: true })), note: null };
  }
  return { text: formatMoney(fee, { whole: true }), note: null };
}

export interface PreviewZone {
  /** Minutes east of UTC the preview is written in. */
  offsetMinutes: number;
  /** "UTC" or "UTC+01:00"; null when the terms carry no offset, so the readout names no zone. */
  label: string | null;
}

function offsetLabel(minutes: number): string {
  if (minutes === 0) return "UTC";
  const sign = minutes < 0 ? "-" : "+";
  const abs = Math.abs(minutes);
  return `UTC${sign}${String(Math.floor(abs / 60)).padStart(2, "0")}:${String(abs % 60).padStart(2, "0")}`;
}

// The offset a readable partner time ends with, in minutes east of UTC; null when it has none.
function offsetOf(raw: string): number | null {
  const m = /(Z|[+-]\d{2}(?::?\d{2})?)$/.exec(raw.trim());
  if (m === null || m[1] === undefined) return null;
  if (m[1] === "Z") return 0;
  const sign = m[1].startsWith("-") ? -1 : 1;
  const digits = m[1].slice(1).replace(":", "");
  return sign * (Number(digits.slice(0, 2)) * 60 + (digits.length > 2 ? Number(digits.slice(2)) : 0));
}

/**
 * The zone the readout writes the preview in. The label is shown only when every readable boundary of the
 * terms carries an offset; the preview is then written in that offset when all agree, else in UTC. With
 * any boundary that has no offset, the preview is written in UTC digits with no zone named.
 */
export function previewZone(offer: FeeTerms): PreviewZone {
  const raws: string[] = [];
  for (const i of policyIntervals(offer)) {
    for (const raw of [i.from, i.to]) if (raw !== null && partnerInstantRange(raw) !== null) raws.push(raw);
  }
  const zoned = raws.length > 0 && raws.every((raw) => partnerInstantRange(raw)?.zoned === true);
  const offsets = new Set(raws.map(offsetOf).filter((o): o is number => o !== null));
  const offsetMinutes = offsets.size === 1 ? ([...offsets][0] as number) : 0;
  return { offsetMinutes, label: zoned ? offsetLabel(offsetMinutes) : null };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

/** "8 Dec 2026, 17:59 UTC", in the curse clause's own format; no zone named when the label is null. */
export function formatPreviewTime(ms: number, zone: PreviewZone): string {
  const d = new Date(ms + zone.offsetMinutes * MINUTE_MS);
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  const text = `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${String(d.getUTCFullYear()).padStart(4, "0")}, ${hh}:${mm}`;
  return zone.label === null ? text : `${text} ${zone.label}`;
}

/** Everything the clock needs for one offer and one "now", computed once. */
export interface ClockModel {
  span: Span;
  changes: number[];
  snaps: number[];
  start: number;
  nowMs: number;
  zone: PreviewZone;
}

export function clockModel(offer: FeeTerms, nowMs: number, checkInMs?: number | null): ClockModel {
  return {
    span: coveredSpan(offer, nowMs, checkInMs),
    changes: feeChanges(offer, nowMs, checkInMs),
    snaps: snapPoints(offer, nowMs, checkInMs),
    start: startingPreview(offer, nowMs, checkInMs),
    nowMs,
    zone: previewZone(offer),
  };
}

/** The first fee change at or after `t`, else the last one; 0 when there are none. */
export function targetIndexFor(model: ClockModel, t: number): number {
  const i = model.changes.findIndex((c) => c >= t);
  return i === -1 ? Math.max(0, model.changes.length - 1) : i;
}

/** Moves the target by `delta`, held to the list of changes. */
export function stepTarget(model: ClockModel, index: number, delta: number): number {
  if (model.changes.length === 0) return 0;
  return Math.min(model.changes.length - 1, Math.max(0, index + delta));
}

/** "Before deadline": the minute before the target change, never before now, inside the span. */
export function beforeDeadline(model: ClockModel, index: number): number | null {
  const c = model.changes[index];
  if (c === undefined) return null;
  return clampToSpan(model.span, Math.max(model.nowMs, c - MINUTE_MS));
}

/** "At deadline": the target change itself, inside the span. */
export function atDeadline(model: ClockModel, index: number): number | null {
  const c = model.changes[index];
  if (c === undefined) return null;
  return clampToSpan(model.span, c);
}

/** The last minute before the next fee change, and the change itself (amended 2026-12-03, owner). */
export interface LastMinute {
  /** One minute before `strikeAt`, never before now, inside the span. */
  lastAt: number;
  /** The first fee change after now: where the hands strike when the guest takes the key. */
  strikeAt: number;
}

/** The read-only clock's two instants; null when the fee does not change after now. */
export function lastMinute(model: ClockModel): LastMinute | null {
  const strikeAt = model.changes.find((c) => c > model.nowMs);
  if (strikeAt === undefined) return null;
  return { lastAt: clampToSpan(model.span, Math.max(model.nowMs, strikeAt - MINUTE_MS)), strikeAt };
}

/** Where a released minute hand settles: the snap point nearest the instant it pointed at. */
export function settleDrag(model: ClockModel, t: number): number {
  return nearestSnap(model.snaps, clampToSpan(model.span, t));
}
