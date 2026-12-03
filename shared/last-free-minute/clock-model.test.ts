import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { formatMoney } from "../money";
import { partnerInstantRange } from "../partner-time";
import {
  MINUTE_MS,
  atDeadline,
  beforeDeadline,
  clampToSpan,
  clockModel,
  coveredSpan,
  crossing,
  feeChanges,
  feeDisplay,
  formatPreviewTime,
  lastMinute,
  nearestSnap,
  previewZone,
  settleDrag,
  snapPoints,
  startingPreview,
  stepTarget,
  targetIndexFor,
} from "./clock-model";
import { feeClockCopy } from "./copy";
import { feeAt } from "./fee-at-time";
import type { FeeTerms } from "./fee-at-time";
import { SAMPLE_NOW_MS, SAMPLE_OFFER } from "./sample";
import { ALL_ZONES, BASE, HOUR, MIN, TOTAL, instantArb, termsArb, usd } from "./test-arbitraries";

const at = (iso: string): number => Date.parse(iso);
const NBSP = "\u00a0";

const terms = (cancellations: FeeTerms["cancellations"], deadline: string | null = null): FeeTerms => ({
  total: TOTAL,
  freeCancellationDeadline: deadline,
  cancellations,
});

describe("clock model", () => {
  it("spans the sample from the sample clock to the end of its last interval", () => {
    expect(coveredSpan(SAMPLE_OFFER, SAMPLE_NOW_MS)).toEqual({
      startMs: SAMPLE_NOW_MS,
      endMs: at("2026-12-10T15:00:00Z"),
    });
  });

  it("finds the sample's fee changes and opens one minute before the first", () => {
    expect(feeChanges(SAMPLE_OFFER, SAMPLE_NOW_MS)).toEqual([at("2026-12-08T18:00:00Z"), at("2026-12-09T18:00:00Z")]);
    expect(startingPreview(SAMPLE_OFFER, SAMPLE_NOW_MS)).toBe(at("2026-12-08T17:59:00Z"));
    expect(snapPoints(SAMPLE_OFFER, SAMPLE_NOW_MS)).toEqual([
      at("2026-12-08T17:59:00Z"),
      at("2026-12-08T18:00:00Z"),
      at("2026-12-09T17:59:00Z"),
      at("2026-12-09T18:00:00Z"),
      at("2026-12-10T15:00:00Z"),
    ]);
  });

  it("walks the six gallery cases with the controls", () => {
    const m = clockModel(SAMPLE_OFFER, SAMPLE_NOW_MS);
    const show = (t: number) => feeDisplay(feeAt(SAMPLE_OFFER, t)).text;
    expect(m.start).toBe(at("2026-12-08T17:59:00Z"));
    expect(show(m.start)).toBe(`USD${NBSP}0`);
    let target = targetIndexFor(m, m.start);
    const first = atDeadline(m, target) as number;
    expect(first).toBe(at("2026-12-08T18:00:00Z"));
    expect(show(first)).toBe(`USD${NBSP}162`);
    expect(crossing(SAMPLE_OFFER, m.start, first)).toBe("stamp");
    target = stepTarget(m, target, 1);
    expect(beforeDeadline(m, target)).toBe(at("2026-12-09T17:59:00Z"));
    expect(show(beforeDeadline(m, target) as number)).toBe(`USD${NBSP}162`);
    const second = atDeadline(m, target) as number;
    expect(show(second)).toBe(`USD${NBSP}486`);
    expect(crossing(SAMPLE_OFFER, second, m.start)).toBe("lift");
    expect(show(m.start)).toBe(`USD${NBSP}0`);
    expect(settleDrag(m, at("2027-06-01T00:00:00Z"))).toBe(at("2026-12-10T15:00:00Z"));
    expect(stepTarget(m, target, 1)).toBe(target);
  });

  it("behaves the same whatever the real clock reads", () => {
    expect(clockModel(SAMPLE_OFFER, SAMPLE_NOW_MS)).toEqual(clockModel(SAMPLE_OFFER, SAMPLE_NOW_MS));
  });

  it("shows a flat fee at now with no deadline", () => {
    const flat = terms([{ from: "2026-12-01T00:00:00Z", to: null, fee: usd(2500) }]);
    const now = at("2026-12-03T10:00:00Z");
    const m = clockModel(flat, now, at("2026-12-20T00:00:00Z"));
    expect(m.changes).toEqual([]);
    expect(m.start).toBe(now);
    expect(atDeadline(m, 0)).toBeNull();
    expect(beforeDeadline(m, 0)).toBeNull();
    expect(feeDisplay(feeAt(flat, m.start)).text).toBe(`USD${NBSP}25`);
  });

  it("opens at now when the minute before the next change has passed", () => {
    expect(startingPreview(SAMPLE_OFFER, at("2026-12-08T17:59:30Z"))).toBe(at("2026-12-08T17:59:30Z"));
  });

  it("ends an interval with no end at check-in", () => {
    const open = terms([
      { from: "2026-12-01T00:00:00Z", to: "2026-12-09T12:00:00Z", fee: usd(0) },
      { from: "2026-12-09T12:00:00Z", to: null, fee: usd(18400) },
    ]);
    expect(coveredSpan(open, BASE, at("2026-12-12T15:00:00Z")).endMs).toBe(at("2026-12-12T15:00:00Z"));
    expect(coveredSpan(open, BASE).endMs).toBe(at("2026-12-09T12:00:00Z"));
  });

  it("says 'Less than USD 1' for a positive fee that rounds to nothing", () => {
    expect(feeDisplay({ kind: "confirmed", fee: usd(49) }).text).toBe(`Less than USD${NBSP}1`);
    expect(feeDisplay({ kind: "confirmed", fee: usd(50) }).text).toBe(`USD${NBSP}1`);
    expect(feeDisplay({ kind: "confirmed", fee: usd(0) }).text).toBe(`USD${NBSP}0`);
  });

  it("gives the fixed sentence and keeps the note for an Unconfirmed fee", () => {
    expect(feeDisplay({ kind: "unconfirmed", note: "A note." })).toEqual({ text: feeClockCopy.unconfirmed, note: "A note." });
  });

  it("names the zone only when every boundary carries an offset", () => {
    expect(previewZone(SAMPLE_OFFER)).toEqual({ offsetMinutes: 0, label: "UTC" });
    const plus = terms([{ from: "2026-12-01T00:00:00+01:00", to: "2026-12-05T19:00:00+01:00", fee: usd(1) }]);
    expect(previewZone(plus)).toEqual({ offsetMinutes: 60, label: "UTC+01:00" });
    expect(formatPreviewTime(at("2026-12-05T17:59:00Z"), previewZone(plus))).toBe("5 Dec 2026, 18:59 UTC+01:00");
    const mixed = terms([{ from: "2026-12-01T00:00:00Z", to: "2026-12-05T19:00:00", fee: usd(1) }]);
    expect(previewZone(mixed).label).toBeNull();
    expect(formatPreviewTime(at("2026-12-05T17:59:00Z"), previewZone(mixed))).toBe("5 Dec 2026, 17:59");
    expect(formatPreviewTime(at("2026-12-08T17:59:00Z"), previewZone(SAMPLE_OFFER))).toBe("8 Dec 2026, 17:59 UTC");
  });

  it("names the new date when the preview crosses a day", () => {
    const z = previewZone(SAMPLE_OFFER);
    expect(formatPreviewTime(at("2026-12-09T17:59:00Z"), z)).toBe("9 Dec 2026, 17:59 UTC");
  });
});

const nowArb = fc.integer({ min: -2 * 24 * 60, max: 12 * 24 * 60 }).map((m) => BASE + m * MIN);
const checkInArb = fc.option(fc.integer({ min: 0, max: 20 * 24 }).map((h) => BASE + h * HOUR), { nil: undefined });
const action = fc.oneof(
  fc.record({ kind: fc.constant("before" as const) }),
  fc.record({ kind: fc.constant("at" as const) }),
  fc.record({ kind: fc.constant("step" as const), delta: fc.constantFrom(-1, 1) }),
  fc.record({ kind: fc.constant("drag" as const), t: instantArb }),
);

describe("properties", () => {
  // Feature: last-free-minute, Property 7: A fractional fee shows "Less than"
  it("P7 shows 'Less than' one whole unit for a positive fee that rounds to zero", () => {
    fc.assert(
      fc.property(fc.constantFrom("USD", "EUR", "GBP", "KWD", "BHD"), fc.integer({ min: 1, max: 1_000_000 }), (currency, n) => {
        const factor = currency === "KWD" || currency === "BHD" ? 1000 : 100;
        const amount = 1 + (n % (Math.ceil(factor / 2) - 1));
        const one = formatMoney({ amount: factor, currency }, { whole: true });
        expect(feeDisplay({ kind: "confirmed", fee: { amount, currency } }).text).toBe(`Less than ${one}`);
      }),
      { numRuns: 200 },
    );
  });

  // Feature: last-free-minute, Property 8: Starting Preview_Time
  it("P8 opens one minute before the next change when that minute is ahead, else at now, always in the span", () => {
    fc.assert(
      fc.property(termsArb({ deadline: true }), nowArb, checkInArb, (t, now, checkIn) => {
        const span = coveredSpan(t, now, checkIn);
        const next = feeChanges(t, now, checkIn).find((c) => c > now);
        const minute = next === undefined ? null : next - MINUTE_MS;
        const ok = minute !== null && minute >= now && minute >= span.startMs && minute <= span.endMs;
        const start = startingPreview(t, now, checkIn);
        expect(start).toBe(ok ? minute : clampToSpan(span, now));
        expect(start).toBeGreaterThanOrEqual(span.startMs);
        expect(start).toBeLessThanOrEqual(span.endMs);
      }),
      { numRuns: 200 },
    );
  });

  // Feature: last-free-minute, Property 16: The read-only clock stands at the last minute before the next change
  it("P16 strikes the first change after now and stands at most one minute before it, never before now", () => {
    fc.assert(
      fc.property(termsArb({ deadline: true }), nowArb, checkInArb, (t, now, checkIn) => {
        const m = clockModel(t, now, checkIn);
        const minute = lastMinute(m);
        const next = m.changes.find((c) => c > now);
        if (next === undefined) {
          expect(minute).toBeNull();
          return;
        }
        expect(minute).not.toBeNull();
        const { lastAt, strikeAt } = minute as NonNullable<typeof minute>;
        expect(strikeAt).toBe(next);
        expect(lastAt).toBeGreaterThanOrEqual(Math.min(now, m.span.endMs));
        expect(lastAt).toBeGreaterThanOrEqual(m.span.startMs);
        expect(lastAt).toBeLessThanOrEqual(m.span.endMs);
        expect(lastAt).toBeLessThanOrEqual(strikeAt);
        expect(strikeAt - lastAt).toBeLessThanOrEqual(MINUTE_MS);
        expect(m.changes.some((c) => c > lastAt && c < strikeAt)).toBe(false);
      }),
      { numRuns: 200 },
    );
  });

  it("stands the sample at 8 Dec 2026 17:59 UTC and strikes 18:00", () => {
    expect(lastMinute(clockModel(SAMPLE_OFFER, SAMPLE_NOW_MS))).toEqual({ lastAt: Date.parse("2026-12-08T17:59:00Z"), strikeAt: Date.parse("2026-12-08T18:00:00Z") });
  });

  // Feature: last-free-minute, Property 9: Preview stays within [now, spanEnd] under any control sequence
  it("P9 never moves the preview before now or past the span end", () => {
    fc.assert(
      fc.property(termsArb({ deadline: true }), nowArb, checkInArb, fc.array(action, { maxLength: 12 }), (t, now, checkIn, actions) => {
        const m = clockModel(t, now, checkIn);
        let preview = m.start;
        let target = targetIndexFor(m, preview);
        const check = () => {
          expect(preview).toBeGreaterThanOrEqual(now);
          expect(preview).toBeLessThanOrEqual(m.span.endMs);
        };
        check();
        for (const a of actions) {
          if (a.kind === "before") preview = beforeDeadline(m, target) ?? preview;
          else if (a.kind === "at") preview = atDeadline(m, target) ?? preview;
          else if (a.kind === "step") target = stepTarget(m, target, a.delta);
          else preview = settleDrag(m, a.t);
          check();
        }
      }),
      { numRuns: 200 },
    );
  });

  // Feature: last-free-minute, Property 10: Snap points are ordered and within the Covered_Span
  it("P10 keeps snap points ascending, unique, inside the span and complete", () => {
    fc.assert(
      fc.property(termsArb({ deadline: true, fractions: true }), nowArb, checkInArb, (t, now, checkIn) => {
        const span = coveredSpan(t, now, checkIn);
        const snaps = snapPoints(t, now, checkIn);
        for (let i = 1; i < snaps.length; i++) expect(snaps[i] as number).toBeGreaterThan(snaps[i - 1] as number);
        for (const s of snaps) {
          expect(s).toBeGreaterThanOrEqual(span.startMs);
          expect(s).toBeLessThanOrEqual(span.endMs);
        }
        const expected = [span.startMs, span.endMs, now];
        for (const c of feeChanges(t, now, checkIn)) expected.push(c, c - MINUTE_MS);
        for (const e of expected) expect(snaps).toContain(clampToSpan(span, e));
      }),
      { numRuns: 200 },
    );
  });

  // Feature: last-free-minute, Property 11: A control press and a drag land on a snap point
  it("P11 settles every press and every drag on a snap point", () => {
    fc.assert(
      fc.property(termsArb({ deadline: true }), nowArb, checkInArb, fc.nat(), instantArb, (t, now, checkIn, n, pointer) => {
        const m = clockModel(t, now, checkIn);
        if (m.changes.length > 0) {
          const index = n % m.changes.length;
          const change = m.changes[index] as number;
          const before = beforeDeadline(m, index) as number;
          const atChange = atDeadline(m, index) as number;
          expect(before).toBe(clampToSpan(m.span, Math.max(now, change - MINUTE_MS)));
          expect(atChange).toBe(clampToSpan(m.span, change));
          expect(m.snaps).toContain(before);
          expect(m.snaps).toContain(atChange);
        }
        const settled = settleDrag(m, pointer);
        expect(m.snaps).toContain(settled);
        const clamped = clampToSpan(m.span, pointer);
        const best = Math.min(...m.snaps.map((s) => Math.abs(s - clamped)));
        expect(Math.abs(settled - clamped)).toBe(best);
        expect(nearestSnap(m.snaps, clamped)).toBe(m.snaps.find((s) => Math.abs(s - clamped) === best));
      }),
      { numRuns: 200 },
    );
  });

  // Feature: last-free-minute, Property 12: Rewind returns the same answer and text
  it("P12 returns the same answer and text after winding forward and back", () => {
    fc.assert(
      fc.property(termsArb({ deadline: true, fractions: true }), nowArb, fc.nat(), fc.nat(), (t, now, i, j) => {
        const m = clockModel(t, now);
        const a = m.snaps[i % m.snaps.length] as number;
        const b = m.snaps[j % m.snaps.length] as number;
        const first = feeAt(t, a);
        const firstText = feeDisplay(first);
        feeAt(t, b);
        expect(feeAt(t, a)).toEqual(first);
        expect(feeDisplay(feeAt(t, a))).toEqual(firstText);
      }),
      { numRuns: 200 },
    );
  });

  // Feature: last-free-minute, Property 13: Crossing direction drives stamp and ink lift, and a reset never stamps
  it("P13 stamps only on a rise, lifts only on a fall, and never on a reset", () => {
    fc.assert(
      fc.property(termsArb({ deadline: true }), instantArb, instantArb, (t, x, y) => {
        const a = feeAt(t, x);
        const b = feeAt(t, y);
        let expected: "stamp" | "lift" | "none" = "none";
        if (x !== y && a.kind === "confirmed" && b.kind === "confirmed") {
          if (b.fee.amount > a.fee.amount) expected = "stamp";
          else if (b.fee.amount < a.fee.amount) expected = "lift";
        }
        expect(crossing(t, x, y)).toBe(expected);
        expect(crossing(t, x, x)).toBe("none");
      }),
      { numRuns: 300 },
    );
  });

  // Feature: last-free-minute, Property 14: Zone label follows the boundaries
  it("P14 names a zone exactly when every boundary carries an offset", () => {
    fc.assert(
      fc.property(termsArb({ zones: ALL_ZONES, deadline: true }), (t) => {
        const raws = [t.freeCancellationDeadline, ...t.cancellations.flatMap((c) => [c.from, c.to])].filter(
          (r): r is string => r !== null && partnerInstantRange(r) !== null,
        );
        const zoned = raws.length > 0 && raws.every((r) => partnerInstantRange(r)?.zoned === true);
        const label = previewZone(t).label;
        expect(label !== null).toBe(zoned);
      }),
      { numRuns: 300 },
    );
  });

  // Feature: last-free-minute, Property 15: Gallery sample cases
  it("P15 returns the gallery sample's fees and span end", () => {
    const cases: [string, number][] = [
      ["2026-12-08T17:59:00Z", 0],
      ["2026-12-08T17:59:59.999Z", 0],
      ["2026-12-08T18:00:00Z", 16200],
      ["2026-12-09T17:59:59.999Z", 16200],
      ["2026-12-09T18:00:00Z", 48600],
    ];
    for (const [iso, amount] of cases) {
      expect(feeAt(SAMPLE_OFFER, at(iso))).toEqual({ kind: "confirmed", fee: { amount, currency: "USD" } });
    }
    expect(coveredSpan(SAMPLE_OFFER, SAMPLE_NOW_MS).endMs).toBe(at("2026-12-10T15:00:00Z"));
  });
});
