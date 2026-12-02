// Generators for the last free minute property tests (`fee-at-time.test.ts`, `clock-model.test.ts`).
// Test code only: nothing in the app imports this file.
import fc from "fast-check";
import type { Money } from "../money";
import type { CancellationStep } from "../schemas/offer";
import type { FeeTerms } from "./fee-at-time";

export const MIN = 60_000;
export const HOUR = 60 * MIN;
/** 1 Dec 2026 00:00 UTC: the generated terms sit around it. */
export const BASE = Date.UTC(2026, 11, 1);

/** A zone a generated boundary is written in: "Z", a fixed offset, or none. */
export type GenZone = "Z" | "+05:30" | "-03:00" | "+14:00" | null;
export const ZONED: readonly GenZone[] = ["Z", "+05:30", "-03:00", "+14:00"];
export const ALL_ZONES: readonly GenZone[] = [...ZONED, null];

const offsetMinutes = (zone: GenZone): number => {
  if (zone === null || zone === "Z") return 0;
  const sign = zone.startsWith("-") ? -1 : 1;
  return sign * (Number(zone.slice(1, 3)) * 60 + Number(zone.slice(4, 6)));
};

/**
 * The partner string for instant `ms` written in `zone` (the same instant for every zone with an offset).
 * Without an offset the digits are the UTC wall time, so the string can mean anything from 14 hours before
 * to 12 hours after `ms`. `fraction` adds sub-second digits as sent ("" for none).
 */
export function partnerString(ms: number, zone: GenZone, fraction = ""): string {
  const d = new Date(ms + offsetMinutes(zone) * MIN);
  const p = (n: number, w = 2) => String(n).padStart(w, "0");
  const wall = `${p(d.getUTCFullYear(), 4)}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}T${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}`;
  const ms3 = d.getUTCMilliseconds();
  const frac = fraction !== "" ? `.${fraction}` : ms3 !== 0 ? `.${p(ms3, 3)}` : "";
  return `${wall}${frac}${zone ?? ""}`;
}

export const usd = (amount: number): Money => ({ amount, currency: "USD" });

/** Fees, sometimes zero, sometimes above a 50000 total. */
export const feeArb = fc.oneof(
  { weight: 2, arbitrary: fc.constant(0) },
  { weight: 6, arbitrary: fc.integer({ min: 1, max: 50_000 }) },
  { weight: 1, arbitrary: fc.integer({ min: 50_001, max: 90_000 }) },
);
export const TOTAL = usd(50_000);

/** An instant on a minute, a second or a millisecond, within about ten days of BASE. */
export const instantArb = fc.oneof(
  fc.integer({ min: 0, max: 14_400 }).map((m) => BASE + m * MIN),
  fc.integer({ min: 0, max: 864_000 }).map((s) => BASE + s * 1000),
  fc.integer({ min: 0, max: 864_000_000 }).map((ms) => BASE + ms),
);

export interface GenOptions {
  zones?: readonly GenZone[];
  fees?: fc.Arbitrary<number>;
  /** Allow a `freeCancellationDeadline` (sometimes unreadable). */
  deadline?: boolean;
  /** Allow sub-millisecond fraction digits. */
  fractions?: boolean;
}

/**
 * Terms with 0 to 4 intervals: some chained end to start, some overlapping, some with gaps, some open to
 * check-in, with boundaries in the given zones.
 */
export function termsArb(options: GenOptions = {}): fc.Arbitrary<FeeTerms> {
  const zones = options.zones ?? ALL_ZONES;
  const zone = fc.constantFrom(...zones);
  const fraction = options.fractions === true ? fc.constantFrom("", "", "", "5", "0001", "250") : fc.constant("");
  const boundary = fc.record({ at: instantArb, zone, fraction });
  const write = (b: { at: number; zone: GenZone; fraction: string }) => partnerString(b.at, b.zone, b.fraction);
  const interval = fc.record({
    from: boundary,
    length: fc.oneof(fc.integer({ min: 1, max: 4 * 24 * 60 }).map((m) => m * MIN), fc.constant(null)),
    toZone: zone,
    fee: options.fees ?? feeArb,
    chain: fc.boolean(),
  });
  const deadline =
    options.deadline === true
      ? fc.oneof(
          { weight: 3, arbitrary: fc.constant(null) },
          { weight: 2, arbitrary: boundary.map(write) },
          { weight: 1, arbitrary: fc.constant("not a time") },
        )
      : fc.constant(null);
  return fc.record({ list: fc.array(interval, { maxLength: 4 }), deadline }).map(({ list, deadline }) => {
    const cancellations: CancellationStep[] = [];
    let previousTo: string | null = null;
    for (const i of list) {
      const from = i.chain && previousTo !== null ? previousTo : write(i.from);
      const fromAt = i.from.at;
      const to = i.length === null ? null : partnerString(fromAt + i.length, i.toZone);
      cancellations.push({ from, to, fee: usd(i.fee) });
      previousTo = to;
    }
    return { total: TOTAL, freeCancellationDeadline: deadline, cancellations };
  });
}

/**
 * A chain of intervals written with offsets only, each ending where the next starts, with adjacent
 * capped fees that differ. Returns the boundaries as instants too.
 */
export function zonedChainArb(): fc.Arbitrary<{ terms: FeeTerms; boundaries: number[]; fees: number[] }> {
  return fc
    .record({
      start: fc.integer({ min: 0, max: 14_400 }).map((m) => BASE + m * MIN),
      lengths: fc.array(fc.integer({ min: 1, max: 3 * 24 * 3600 * 1000 }), { minLength: 2, maxLength: 4 }),
      fees: fc.array(fc.integer({ min: 0, max: 60_000 }), { minLength: 2, maxLength: 4 }),
      zones: fc.array(fc.constantFrom(...ZONED), { minLength: 5, maxLength: 5 }),
    })
    .filter(({ lengths, fees }) => lengths.length === fees.length)
    .map(({ start, lengths, fees, zones }) => {
      const capped = fees.map((f) => Math.min(f, TOTAL.amount));
      const boundaries = [start];
      for (const l of lengths) boundaries.push((boundaries.at(-1) as number) + l);
      const written = boundaries.map((b, i) => partnerString(b, zones[i] as GenZone));
      const cancellations = fees.map((f, i) => ({ from: written[i] as string, to: written[i + 1] as string, fee: usd(f) }));
      return { terms: { total: TOTAL, freeCancellationDeadline: null, cancellations }, boundaries, fees: capped };
    })
    .filter(({ fees }) => fees.every((f, i) => i === 0 || f !== fees[i - 1]));
}
