import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { capFee, toTimeline, windowFaultNote } from "../cancellation-timeline";
import { offerTermsCopy } from "../offer-terms";
import { partnerInstantRange } from "../partner-time";
import { feeAt } from "./fee-at-time";
import type { FeeAnswer, FeeTerms } from "./fee-at-time";
import { SAMPLE_OFFER } from "./sample";
import { HOUR, MIN, TOTAL, ZONED, instantArb, partnerString, termsArb, usd, zonedChainArb } from "./test-arbitraries";
import type { GenZone } from "./test-arbitraries";

const at = (iso: string): number => Date.parse(iso);
const confirmed = (amount: number, currency = "USD"): FeeAnswer => ({ kind: "confirmed", fee: { amount, currency } });
const GAP: FeeAnswer = { kind: "unconfirmed", note: null };

const terms = (cancellations: FeeTerms["cancellations"], deadline: string | null = null, total = TOTAL): FeeTerms => ({
  total,
  freeCancellationDeadline: deadline,
  cancellations,
});

describe("feeAt", () => {
  it("reads a start as inclusive and an end as exclusive at exact boundaries", () => {
    expect(feeAt(SAMPLE_OFFER, at("2026-12-08T17:59:59.999Z"))).toEqual(confirmed(0));
    expect(feeAt(SAMPLE_OFFER, at("2026-12-08T18:00:00.000Z"))).toEqual(confirmed(16200));
    expect(feeAt(SAMPLE_OFFER, at("2026-12-09T17:59:59.999Z"))).toEqual(confirmed(16200));
    expect(feeAt(SAMPLE_OFFER, at("2026-12-09T18:00:00.000Z"))).toEqual(confirmed(48600));
  });

  it("honours an offset on a boundary", () => {
    const t = terms([
      { from: "2026-12-01T00:00:00+01:00", to: "2026-12-05T19:00:00+01:00", fee: usd(0) },
      { from: "2026-12-05T19:00:00+01:00", to: "2026-12-07T00:00:00+01:00", fee: usd(1000) },
    ]);
    expect(feeAt(t, at("2026-12-05T17:59:59.999Z"))).toEqual(confirmed(0));
    expect(feeAt(t, at("2026-12-05T18:00:00Z"))).toEqual(confirmed(1000));
  });

  it("honours fractional seconds, including digits finer than a millisecond", () => {
    const t = terms([
      { from: "2026-12-01T00:00:00Z", to: "2026-12-05T18:00:00.5Z", fee: usd(0) },
      { from: "2026-12-05T18:00:00.5Z", to: "2026-12-06T18:00:00.0001Z", fee: usd(700) },
      { from: "2026-12-06T18:00:00.0001Z", to: "2026-12-07T00:00:00Z", fee: usd(900) },
    ]);
    expect(feeAt(t, at("2026-12-05T18:00:00.499Z"))).toEqual(confirmed(0));
    expect(feeAt(t, at("2026-12-05T18:00:00.500Z"))).toEqual(confirmed(700));
    // 18:00:00.0001 lies just after the whole millisecond 18:00:00.000, so that millisecond is still the 700 fee.
    expect(feeAt(t, at("2026-12-06T18:00:00.000Z"))).toEqual(confirmed(700));
    expect(feeAt(t, at("2026-12-06T18:00:00.001Z"))).toEqual(confirmed(900));
  });

  it("is Unconfirmed only inside the readings of a boundary without an offset", () => {
    const t = terms([
      { from: "2026-12-01T00:00:00Z", to: "2026-12-08T18:00:00", fee: usd(0) },
      { from: "2026-12-08T18:00:00", to: "2026-12-12T00:00:00Z", fee: usd(5000) },
    ]);
    // Read at UTC+14 the boundary is 04:00Z; at UTC-12 it is 06:00Z on the 9th.
    expect(feeAt(t, at("2026-12-08T03:59:59.999Z"))).toEqual(confirmed(0));
    expect(feeAt(t, at("2026-12-08T04:00:00Z"))).toEqual(GAP);
    expect(feeAt(t, at("2026-12-09T05:59:59.999Z"))).toEqual(GAP);
    expect(feeAt(t, at("2026-12-09T06:00:00Z"))).toEqual(confirmed(5000));
  });

  it("stays confirmed across a boundary without an offset when both sides carry the same fee", () => {
    const t = terms([
      { from: "2026-12-01T00:00:00Z", to: "2026-12-08T18:00:00", fee: usd(300) },
      { from: "2026-12-08T18:00:00", to: "2026-12-12T00:00:00Z", fee: usd(300) },
    ]);
    expect(feeAt(t, at("2026-12-08T12:00:00Z"))).toEqual(confirmed(300));
  });

  it("is Unconfirmed where two intervals with different fees overlap", () => {
    const t = terms([
      { from: "2026-12-01T00:00:00Z", to: "2026-12-05T00:00:00Z", fee: usd(100) },
      { from: "2026-12-04T00:00:00Z", to: "2026-12-06T00:00:00Z", fee: usd(200) },
    ]);
    expect(feeAt(t, at("2026-12-03T23:59:59.999Z"))).toEqual(confirmed(100));
    expect(feeAt(t, at("2026-12-04T12:00:00Z"))).toEqual(GAP);
    expect(feeAt(t, at("2026-12-05T00:00:00Z"))).toEqual(confirmed(200));
  });

  it("is Unconfirmed in a gap between intervals", () => {
    const t = terms([
      { from: "2026-12-01T00:00:00Z", to: "2026-12-04T00:00:00Z", fee: usd(100) },
      { from: "2026-12-05T00:00:00Z", to: "2026-12-06T00:00:00Z", fee: usd(200) },
    ]);
    expect(feeAt(t, at("2026-12-04T12:00:00Z"))).toEqual(GAP);
  });

  it("is Unconfirmed when the offer carries no terms", () => {
    expect(feeAt(terms([]), at("2026-12-04T12:00:00Z"))).toEqual(GAP);
  });

  it("runs an interval with no end until check-in", () => {
    const t = terms([
      { from: "2026-12-01T00:00:00Z", to: "2026-12-09T12:00:00Z", fee: usd(0) },
      { from: "2026-12-09T12:00:00Z", to: null, fee: usd(18400) },
    ]);
    expect(feeAt(t, at("2027-01-01T00:00:00Z"))).toEqual(confirmed(18400));
  });

  it("honours a free window sent only as a deadline", () => {
    const t = terms([{ from: "2026-12-08T18:00:00Z", to: "2026-12-10T00:00:00Z", fee: usd(900) }], "2026-12-08T18:00:00Z");
    expect(feeAt(t, at("2026-12-02T00:00:00Z"))).toEqual(confirmed(0));
    expect(feeAt(t, at("2026-12-08T18:00:00Z"))).toEqual(confirmed(900));
  });

  it("carries the existing note for an unreadable free window", () => {
    const t = terms([{ from: "2026-12-08T18:00:00Z", to: "2026-12-10T00:00:00Z", fee: usd(900) }], "soon");
    const note = offerTermsCopy.curseClause.unconfirmed.unreadable;
    expect(windowFaultNote(t)).toBe(note);
    expect(feeAt(t, at("2026-12-09T00:00:00Z"))).toEqual({ kind: "unconfirmed", note });
  });

  it("carries the existing note for a contradicted free window, and confirms the fee after it", () => {
    const t = terms(
      [{ from: "2026-12-07T00:00:00Z", to: "2026-12-10T00:00:00Z", fee: usd(900) }],
      "2026-12-08T18:00:00Z",
    );
    const note = offerTermsCopy.curseClause.unconfirmed.contradicted;
    expect(feeAt(t, at("2026-12-07T12:00:00Z"))).toEqual({ kind: "unconfirmed", note });
    expect(feeAt(t, at("2026-12-09T00:00:00Z"))).toEqual(confirmed(900));
  });

  it("caps a fee above the total at the total", () => {
    const t = terms([{ from: "2026-12-01T00:00:00Z", to: "2026-12-10T00:00:00Z", fee: usd(99_999) }]);
    expect(feeAt(t, at("2026-12-02T00:00:00Z"))).toEqual(confirmed(TOTAL.amount));
  });

  it("does not read the curse clause timeline", () => {
    // The timeline folds zero-fee entries into one free step; the calculator reads the intervals themselves.
    expect(toTimeline(SAMPLE_OFFER)).toHaveLength(3);
    expect(feeAt({ ...SAMPLE_OFFER, freeCancellationDeadline: null }, at("2026-12-01T00:00:00Z"))).toEqual(confirmed(0));
  });

  it("returns the gallery sample cases", () => {
    expect(feeAt(SAMPLE_OFFER, at("2026-12-08T17:59:00Z"))).toEqual(confirmed(0));
    expect(feeAt(SAMPLE_OFFER, at("2026-12-08T17:59:59.999Z"))).toEqual(confirmed(0));
    expect(feeAt(SAMPLE_OFFER, at("2026-12-08T18:00:00Z"))).toEqual(confirmed(16200));
    expect(feeAt(SAMPLE_OFFER, at("2026-12-09T17:59:59.999Z"))).toEqual(confirmed(16200));
    expect(feeAt(SAMPLE_OFFER, at("2026-12-09T18:00:00Z"))).toEqual(confirmed(48600));
  });
});

/** Every instant at which some boundary's coverage can flip (a reading, or the millisecond after one). */
function flipPoints(t: FeeTerms): number[] {
  const raws = [t.freeCancellationDeadline, ...t.cancellations.flatMap((c) => [c.from, c.to])];
  const points: number[] = [];
  for (const raw of raws) {
    if (raw === null) continue;
    const r = partnerInstantRange(raw);
    if (r === null) continue;
    points.push(r.earliest, r.latest, r.earliest + 1, r.latest + 1);
  }
  return points;
}

describe("properties", () => {
  // Feature: last-free-minute, Property 1: Exact boundaries, start inclusive and end exclusive
  it("P1 reads each boundary start inclusive and end exclusive", () => {
    fc.assert(
      fc.property(zonedChainArb(), ({ terms: t, boundaries, fees }) => {
        for (let i = 1; i < boundaries.length - 1; i++) {
          const b = boundaries[i] as number;
          expect(feeAt(t, b)).toEqual(confirmed(fees[i] as number));
          expect(feeAt(t, b - 1)).toEqual(confirmed(fees[i - 1] as number));
        }
      }),
      { numRuns: 200 },
    );
  });

  // Feature: last-free-minute, Property 2: Constant inside one interval
  it("P2 gives one answer for two instants no boundary reading separates", () => {
    fc.assert(
      fc.property(termsArb({ deadline: true, fractions: true }), instantArb, fc.integer({ min: 0, max: 6 * HOUR }), (t, a, d) => {
        const points = flipPoints(t);
        const next = points.filter((p) => p > a).reduce((m, p) => Math.min(m, p), Number.POSITIVE_INFINITY);
        const b = Math.min(a + d, next - 1);
        if (b < a) return;
        expect(feeAt(t, b)).toEqual(feeAt(t, a));
      }),
      { numRuns: 300 },
    );
  });

  // Feature: last-free-minute, Property 3: Offset equivalence and determinism
  it("P3 gives the same answer when every boundary is written in another offset, and the same answer twice", () => {
    const zone = fc.constantFrom(...ZONED);
    fc.assert(
      fc.property(termsArb({ zones: ["Z"], deadline: true }), zone, instantArb, (t, z, instant) => {
        const rewrite = (raw: string | null): string | null => {
          if (raw === null) return null;
          const ms = Date.parse(raw);
          return Number.isNaN(ms) ? raw : partnerString(ms, z as GenZone);
        };
        const shifted: FeeTerms = {
          ...t,
          freeCancellationDeadline: rewrite(t.freeCancellationDeadline),
          cancellations: t.cancellations.map((c) => ({ ...c, from: rewrite(c.from) as string, to: rewrite(c.to) })),
        };
        expect(feeAt(shifted, instant)).toEqual(feeAt(t, instant));
        expect(feeAt(t, instant)).toEqual(feeAt(t, instant));
      }),
      { numRuns: 200 },
    );
  });

  // Feature: last-free-minute, Property 4: Unzoned ambiguity is local to the straddled boundary
  it("P4 is Unconfirmed exactly inside the readings of a boundary without an offset whose sides differ", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 10 * 24 * 60 }).map((m) => Date.UTC(2026, 11, 5) + m * MIN),
        fc.integer({ min: 0, max: 40_000 }),
        fc.integer({ min: 0, max: 40_000 }),
        fc.integer({ min: -3 * 24 * 60, max: 3 * 24 * 60 }).map((m) => m * MIN),
        fc.integer({ min: -2, max: 2 }),
        (wall, a, b, offset, nudge) => {
          const u = partnerString(wall, null);
          const t = terms([
            { from: partnerString(wall - 4 * 24 * HOUR, "Z"), to: u, fee: usd(a) },
            { from: u, to: partnerString(wall + 4 * 24 * HOUR, "Z"), fee: usd(b) },
          ]);
          const r = partnerInstantRange(u);
          if (r === null) throw new Error("unreadable");
          const instants = [wall + offset, r.earliest + nudge, r.latest + nudge];
          for (const instant of instants) {
            const inside = instant >= r.earliest && instant < r.latest;
            const expected = !inside ? confirmed(instant < r.earliest ? a : b) : a === b ? confirmed(a) : GAP;
            expect(feeAt(t, instant)).toEqual(expected);
          }
        },
      ),
      { numRuns: 300 },
    );
  });

  // Feature: last-free-minute, Property 5: Gaps and conflicts are Unconfirmed
  it("P5 confirms a fee only when the covering intervals agree, and never in a gap", () => {
    fc.assert(
      fc.property(
        termsArb({ zones: ZONED, fees: fc.integer({ min: 1, max: 90_000 }) }),
        instantArb,
        (t, instant) => {
          // An independent statement of the rule for intervals with offsets: start inclusive, end exclusive.
          const covering = t.cancellations.filter(
            (c) => Date.parse(c.from) <= instant && (c.to === null || instant < Date.parse(c.to)),
          );
          const fees = new Set(covering.map((c) => capFee(c.fee, t.total).amount));
          const expected = covering.length === 0 || fees.size > 1 ? GAP : confirmed([...fees][0] as number);
          expect(feeAt(t, instant)).toEqual(expected);
        },
      ),
      { numRuns: 300 },
    );
  });

  // Feature: last-free-minute, Property 6: Fee cap and integer minor units
  it("P6 confirms only integer fees no larger than the total", () => {
    fc.assert(
      fc.property(termsArb({ deadline: true, fractions: true }), instantArb, (t, instant) => {
        const answer = feeAt(t, instant);
        if (answer.kind !== "confirmed") return;
        expect(Number.isInteger(answer.fee.amount)).toBe(true);
        expect(answer.fee.amount).toBeLessThanOrEqual(t.total.amount);
        expect(answer.fee.amount).toBeGreaterThanOrEqual(0);
      }),
      { numRuns: 300 },
    );
  });
});
