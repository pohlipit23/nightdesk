// Partner timestamps (cancellation deadlines and fee windows) as the guest reads them: the digits the
// partner sent, with the zone label from the timestamp's own offset, never converted to another zone
// (R05.5.5). Shared by the room door (brief 05), the payment page (brief 06) and the Worker, so it has no
// DOM and no locale dependency.

/**
 * The label of a timestamp that carries no offset. The partner's zone for such values is not documented
 * yet (design OQ2: verify on the developer portal), so the label says so instead of guessing one.
 */
export const UNZONED_LABEL = "(time zone not given)";

export interface PartnerTime {
  year: number;
  /** 1 to 12. */
  month: number;
  day: number;
  hour: number;
  minute: number;
  /** "Z", a normalised offset such as "+01:00" or "-05:30", or null when the string has none. */
  zone: string | null;
}

// YYYY-MM-DD, "T" or one space, HH:MM, optional :SS and fraction, optional zone (Z, +HH:MM, +HHMM, +HH).
const PARTNER_TIME =
  /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?(Z|[+-]\d{2}(?::?\d{2})?)?$/;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;
const MINUTE_MS = 60_000;
/** UTC+14 is the earliest offset in use: a time read in it is the earliest instant the digits can mean. */
const EARLIEST_OFFSET_MINUTES = 14 * 60;
/** UTC-12 is the latest offset in use: a time read in it is the latest instant the digits can mean. */
const LATEST_OFFSET_MINUTES = -12 * 60;

interface Parsed extends PartnerTime {
  second: number;
  millisecond: number;
  /** Fraction digits after the millisecond, trailing zeros removed ("" when none). */
  subMillisecond: string;
  /** Minutes east of UTC; null without a zone. */
  offsetMinutes: number | null;
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

function parseZone(raw: string | undefined): { zone: string | null; offsetMinutes: number | null } | null {
  if (raw === undefined) return { zone: null, offsetMinutes: null };
  if (raw === "Z") return { zone: "Z", offsetMinutes: 0 };
  const sign = raw.startsWith("-") ? -1 : 1;
  const digits = raw.slice(1).replace(":", "");
  const hours = Number(digits.slice(0, 2));
  const minutes = digits.length > 2 ? Number(digits.slice(2)) : 0;
  const offsetMinutes = sign * (hours * 60 + minutes);
  // Offsets in use run from UTC-12:00 to UTC+14:00; anything outside is not a real zone.
  if (minutes > 59 || offsetMinutes > EARLIEST_OFFSET_MINUTES || offsetMinutes < LATEST_OFFSET_MINUTES) return null;
  const hh = String(hours).padStart(2, "0");
  const mm = String(minutes).padStart(2, "0");
  return { zone: `${raw[0]}${hh}:${mm}`, offsetMinutes };
}

function parse(raw: string): Parsed | null {
  if (typeof raw !== "string") return null;
  const m = PARTNER_TIME.exec(raw.trim());
  if (!m) return null;
  const [year, month, day, hour, minute] = [m[1], m[2], m[3], m[4], m[5]].map(Number) as [number, number, number, number, number];
  const second = m[6] === undefined ? 0 : Number(m[6]);
  // Fractions beyond milliseconds are dropped from the instant, as Date.parse does, and kept apart for
  // ordering two times inside the same millisecond.
  const millisecond = m[7] === undefined ? 0 : Number(m[7].slice(0, 3).padEnd(3, "0"));
  const subMillisecond = m[7] === undefined ? "" : m[7].slice(3).replace(/0+$/, "");
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return null;
  if (hour > 23 || minute > 59 || second > 59) return null;
  const zone = parseZone(m[8]);
  if (zone === null) return null;
  return { year, month, day, hour, minute, second, millisecond, subMillisecond, ...zone };
}

/** The fields as written, with no `Date` conversion; null when the string is not an ISO-like timestamp. */
export function parsePartnerTime(raw: string): PartnerTime | null {
  const p = parse(raw);
  if (p === null) return null;
  return { year: p.year, month: p.month, day: p.day, hour: p.hour, minute: p.minute, zone: p.zone };
}

/** The zone label of a parsed time: "UTC" for Z, "UTC+01:00" for an offset, `UNZONED_LABEL` for none. */
function zoneLabel(zone: string | null): string {
  if (zone === null) return UNZONED_LABEL;
  return zone === "Z" ? "UTC" : `UTC${zone}`;
}

/**
 * "8 Dec 2026, 18:00 UTC", "8 Dec 2026, 18:00 UTC+01:00", or "8 Dec 2026, 18:00 (time zone not given)".
 * The digits are the partner's own. A string that cannot be read is returned as it is.
 */
export function formatPartnerTime(raw: string): string {
  const t = parsePartnerTime(raw);
  if (t === null) return raw;
  const hh = String(t.hour).padStart(2, "0");
  const mm = String(t.minute).padStart(2, "0");
  // The year as sent, four digits ("0099" stays "0099").
  const year = String(t.year).padStart(4, "0");
  return `${t.day} ${MONTHS[t.month - 1]} ${year}, ${hh}:${mm} ${zoneLabel(t.zone)}`;
}

/** The wall time of a parsed string read as UTC, in epoch ms. */
function wallAsUtc(p: Parsed): number {
  // setUTCFullYear keeps years below 100 as written (Date.UTC would read 0099 as 1999).
  const d = new Date(0);
  d.setUTCFullYear(p.year, p.month - 1, p.day);
  d.setUTCHours(p.hour, p.minute, p.second, p.millisecond);
  return d.getTime();
}

/**
 * The instant in epoch ms, for comparisons with the clock only (never for display). A string with no
 * offset is read as UTC+14, the earliest instant its digits can mean, so a free window is never thought
 * open for longer than it is. Null when the string cannot be read.
 */
export function partnerInstant(raw: string): number | null {
  return partnerInstantRange(raw)?.earliest ?? null;
}

/**
 * The instants a string can mean, in whole milliseconds: one instant (`earliest === latest`) when it has an
 * offset; for a string with none, from its reading at UTC+14 (earliest) to its reading at UTC-12 (latest).
 * `zoned` says which. `beyondMs` is true when fraction digits after the millisecond are not all zero, so
 * the real instants lie just after the whole milliseconds given. Null when the string cannot be read.
 */
export function partnerInstantRange(
  raw: string,
): { earliest: number; latest: number; zoned: boolean; beyondMs: boolean } | null {
  const p = parse(raw);
  if (p === null) return null;
  const wall = wallAsUtc(p);
  const beyondMs = p.subMillisecond !== "";
  if (p.offsetMinutes !== null) {
    const at = wall - p.offsetMinutes * MINUTE_MS;
    return { earliest: at, latest: at, zoned: true, beyondMs };
  }
  return {
    earliest: wall - EARLIEST_OFFSET_MINUTES * MINUTE_MS,
    latest: wall - LATEST_OFFSET_MINUTES * MINUTE_MS,
    zoned: false,
    beyondMs,
  };
}

/** True when the time is certainly after the whole-millisecond instant `nowMs` (every reading of it). */
export function certainlyAfter(raw: string, nowMs: number): boolean {
  const r = partnerInstantRange(raw);
  if (r === null) return false;
  return r.earliest > nowMs || (r.earliest === nowMs && r.beyondMs);
}

/** True when the time is certainly at or before the whole-millisecond instant `nowMs` (every reading of it). */
export function certainlyNotAfter(raw: string, nowMs: number): boolean {
  const r = partnerInstantRange(raw);
  if (r === null) return false;
  return r.latest < nowMs || (r.latest === nowMs && !r.beyondMs);
}

/** Compares two fraction digit strings after the millisecond ("" is zero). */
function compareFraction(a: string, b: string): number {
  const width = Math.max(a.length, b.length);
  const pa = a.padEnd(width, "0");
  const pb = b.padEnd(width, "0");
  if (pa === pb) return 0;
  return pa < pb ? -1 : 1;
}

/**
 * True when `a` is certainly at or after `b`, to the last fraction digit sent. Two strings with offsets
 * compare as instants. Two strings without one are read in the same unknown zone and compare as wall
 * times (OQ2; a daylight saving fall-back hour could reorder them, which is accepted until the partner's
 * zone is known). A mix is certain only when every reading of `a` is at or after every reading of `b`.
 * False when either cannot be read.
 */
export function certainlyNotBefore(a: string, b: string): boolean {
  const pa = parse(a);
  const pb = parse(b);
  const ra = partnerInstantRange(a);
  const rb = partnerInstantRange(b);
  if (pa === null || pb === null || ra === null || rb === null) return false;
  // Both zoned: the instants. Both unzoned: the wall times (earliest readings shift both alike).
  // Mixed: a's earliest reading against b's latest.
  const left = ra.earliest;
  const right = ra.zoned === rb.zoned ? rb.earliest : rb.latest;
  if (left !== right) return left > right;
  return compareFraction(pa.subMillisecond, pb.subMillisecond) >= 0;
}

/**
 * True when `a` is certainly before `b`: every reading of `a` is before every reading of `b`. Two strings
 * with offsets compare as instants, two without as wall times (as in `certainlyNotBefore`, where this is the
 * exact opposite). A mix is certain only when the latest reading of `a` is before the earliest reading of
 * `b`: a time without an offset can mean any instant from UTC+14 to UTC-12, so a zoned time that sits
 * inside that span is neither before nor after it, which is not a contradiction. False when either cannot
 * be read.
 */
export function certainlyBefore(a: string, b: string): boolean {
  const pa = parse(a);
  const pb = parse(b);
  const ra = partnerInstantRange(a);
  const rb = partnerInstantRange(b);
  if (pa === null || pb === null || ra === null || rb === null) return false;
  if (ra.zoned !== rb.zoned) return ra.latest < rb.earliest;
  if (ra.earliest !== rb.earliest) return ra.earliest < rb.earliest;
  return compareFraction(pa.subMillisecond, pb.subMillisecond) < 0;
}
