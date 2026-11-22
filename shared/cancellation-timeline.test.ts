import fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";
import { freeWindowEnd, freeWindowStatus, toTimeline } from "./cancellation-timeline";
import { formatMoney } from "./money";
import type { Money } from "./money";
import { formatPartnerTime, partnerInstant } from "./partner-time";
import type { CancellationStep, Offer } from "./schemas/offer";

type Terms = Pick<Offer, "freeCancellationDeadline" | "cancellations" | "total">;

const usd = (amount: number): Money => ({ amount, currency: "USD" });
const NBSP = "\u00a0";

// nd-offer-1 of fixtures/partner/rooms.refundable.json after the Worker's normalisation, with the
// cancellation entries in the order the fixture sends them (unordered, the zero-fee entry last).
const FIXTURE_OFFER_1: Terms = {
  total: usd(48600),
  freeCancellationDeadline: "2026-12-08T18:00:00Z",
  cancellations: [
    { from: "2026-12-08T18:00:00Z", to: "2026-12-09T18:00:00Z", fee: usd(16200) },
    { from: "2026-12-09T18:00:00Z", to: "2026-12-10T15:00:00Z", fee: usd(48600) },
    { from: "2026-11-20T00:00:00Z", to: "2026-12-08T18:00:00Z", fee: usd(0) },
  ],
};

// nd-offer-2 of the same fixture: a fee step that runs until check-in (`to` null).
const FIXTURE_OFFER_2: Terms = {
  total: usd(55200),
  freeCancellationDeadline: "2026-12-09T12:00:00Z",
  cancellations: [
    { from: "2026-11-20T00:00:00Z", to: "2026-12-09T12:00:00Z", fee: usd(0) },
    { from: "2026-12-09T12:00:00Z", to: null, fee: usd(18400) },
  ],
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("freeWindowEnd", () => {
  it("is the free cancellation deadline when the offer has one", () => {
    expect(freeWindowEnd(FIXTURE_OFFER_1)).toBe("2026-12-08T18:00:00Z");
  });

  it("is the end of the zero-fee entry that starts first when there is no deadline", () => {
    expect(freeWindowEnd({ ...FIXTURE_OFFER_1, freeCancellationDeadline: null })).toBe("2026-12-08T18:00:00Z");
  });

  it("is null when a fee entry starts before every zero-fee entry", () => {
    expect(
      freeWindowEnd({
        freeCancellationDeadline: null,
        cancellations: [
          { from: "2026-12-01T00:00:00Z", to: "2026-12-05T00:00:00Z", fee: usd(0) },
          { from: "2026-11-20T00:00:00Z", to: "2026-12-01T00:00:00Z", fee: usd(100) },
        ],
      }),
    ).toBeNull();
  });

  it("is null when the zero-fee entry has no end, or there are no entries", () => {
    expect(
      freeWindowEnd({ freeCancellationDeadline: null, cancellations: [{ from: "2026-11-20T00:00:00Z", to: null, fee: usd(0) }] }),
    ).toBeNull();
    expect(freeWindowEnd({ freeCancellationDeadline: null, cancellations: [] })).toBeNull();
  });

  it("takes the tied zero-fee entry that has an end, whatever the arrival order", () => {
    const from = "2026-11-20T00:00:00Z";
    const open = { from, to: null, fee: usd(0) };
    const ended = { from, to: "2026-12-08T18:00:00Z", fee: usd(0) };
    expect(freeWindowEnd({ freeCancellationDeadline: null, cancellations: [open, ended] })).toBe(ended.to);
    expect(freeWindowEnd({ freeCancellationDeadline: null, cancellations: [ended, open] })).toBe(ended.to);
  });

  it("claims no window when a paid entry starts inside it", () => {
    expect(
      freeWindowEnd({
        freeCancellationDeadline: null,
        cancellations: [
          { from: "2026-12-01T00:00:00Z", to: "2026-12-10T00:00:00Z", fee: usd(0) },
          { from: "2026-12-05T00:00:00Z", to: null, fee: usd(100) },
        ],
      }),
    ).toBeNull();
  });

  it("claims no window when a start without an offset may not come first", () => {
    expect(
      freeWindowEnd({
        freeCancellationDeadline: null,
        cancellations: [
          { from: "2026-12-08T18:00:00", to: "2026-12-09T00:00:00Z", fee: usd(0) },
          { from: "2026-12-08T12:00:00Z", to: null, fee: usd(100) },
        ],
      }),
    ).toBeNull();
  });

  it("claims no window from a zero-fee entry that ends before it starts or cannot be read", () => {
    const one = (from: string, to: string) => ({ freeCancellationDeadline: null, cancellations: [{ from, to, fee: usd(0) }] });
    expect(freeWindowEnd(one("2026-12-10T00:00:00Z", "2026-12-08T00:00:00Z"))).toBeNull();
    expect(freeWindowEnd(one("2026-12-01T00:00:00Z", "soon"))).toBeNull();
  });

  it("keeps a deadline that was sent, even one it cannot read", () => {
    expect(freeWindowEnd({ freeCancellationDeadline: "", cancellations: FIXTURE_OFFER_1.cancellations })).toBe("");
  });
});

describe("freeWindowStatus", () => {
  const now = Date.UTC(2026, 10, 20);
  it("is open, ended, unconfirmed or none", () => {
    expect(freeWindowStatus(FIXTURE_OFFER_1, now)).toEqual({ kind: "open", end: "2026-12-08T18:00:00Z" });
    expect(freeWindowStatus(FIXTURE_OFFER_1, Date.UTC(2026, 11, 8, 18))).toEqual({ kind: "ended", end: "2026-12-08T18:00:00Z" });
    expect(freeWindowStatus({ freeCancellationDeadline: "soon", cancellations: [] }, now).kind).toBe("unconfirmed");
    expect(freeWindowStatus({ freeCancellationDeadline: null, cancellations: [] }, now).kind).toBe("none");
  });

  it("is unconfirmed when a paid entry may start before the deadline", () => {
    const contradicted = {
      freeCancellationDeadline: "2026-12-10T00:00:00Z",
      cancellations: [{ from: "2026-12-08T00:00:00Z", to: null, fee: usd(100) }],
    };
    expect(freeWindowStatus(contradicted, now).kind).toBe("unconfirmed");
    // Still unconfirmed after the deadline: the window was never confirmed, so it never "ended".
    expect(freeWindowStatus(contradicted, Date.UTC(2026, 11, 11)).kind).toBe("unconfirmed");
  });

  it("compares the deadline with the clock to the last fraction digit", () => {
    const terms = { freeCancellationDeadline: "2026-12-08T18:00:00.1239Z", cancellations: [] };
    expect(freeWindowStatus(terms, Date.UTC(2026, 11, 8, 18, 0, 0, 123)).kind).toBe("open");
    expect(freeWindowStatus(terms, Date.UTC(2026, 11, 8, 18, 0, 0, 124)).kind).toBe("ended");
  });
});

describe("toTimeline", () => {
  it("orders the fixture's unordered entries and folds the zero-fee entry into one free step first", () => {
    expect(toTimeline(FIXTURE_OFFER_1)).toEqual([
      {
        kind: "free",
        from: null,
        to: "2026-12-08T18:00:00Z",
        fee: null,
        text: "Free to cancel until 8 Dec 2026, 18:00 UTC",
      },
      {
        kind: "fee",
        from: "2026-12-08T18:00:00Z",
        to: "2026-12-09T18:00:00Z",
        fee: usd(16200),
        text: `From 8 Dec 2026, 18:00 UTC to 9 Dec 2026, 18:00 UTC: ${formatMoney(usd(16200))}`,
      },
      {
        kind: "fee",
        from: "2026-12-09T18:00:00Z",
        to: "2026-12-10T15:00:00Z",
        fee: usd(48600),
        text: `From 9 Dec 2026, 18:00 UTC to 10 Dec 2026, 15:00 UTC: ${formatMoney(usd(48600))}`,
      },
    ]);
  });

  it("writes the fee in whole units with { whole: true }, and exact cents by default (payment page)", () => {
    const offer = {
      total: usd(100000),
      freeCancellationDeadline: null,
      cancellations: [{ from: "2026-12-08T18:00:00Z", to: null, fee: usd(16250) }],
    };
    const exact = toTimeline(offer);
    const whole = toTimeline(offer, { whole: true });
    expect(exact[0]?.text).toBe(`From 8 Dec 2026, 18:00 UTC until check-in: USD${NBSP}162.50`);
    expect(whole[0]?.text).toBe(`From 8 Dec 2026, 18:00 UTC until check-in: USD${NBSP}163`);
    // The data behind the text is never rounded.
    expect(whole[0]?.fee).toEqual(usd(16250));
  });

  it("writes a step with no end as running until check-in", () => {
    const steps = toTimeline(FIXTURE_OFFER_2);
    expect(steps).toHaveLength(2);
    expect(steps[1]).toEqual({
      kind: "fee",
      from: "2026-12-09T12:00:00Z",
      to: null,
      fee: usd(18400),
      text: `From 9 Dec 2026, 12:00 UTC until check-in: ${formatMoney(usd(18400))}`,
    });
  });

  it("orders equal starts by end (no end last), then fee, then arrival", () => {
    const from = "2026-12-08T18:00:00Z";
    const steps = toTimeline({
      total: usd(100000),
      freeCancellationDeadline: null,
      cancellations: [
        { from, to: null, fee: usd(500) },
        { from, to: "2026-12-10T00:00:00Z", fee: usd(900) },
        { from, to: "2026-12-09T00:00:00Z", fee: usd(700) },
        { from, to: "2026-12-09T00:00:00Z", fee: usd(300) },
      ],
    });
    expect(steps.map((s) => s.fee?.amount)).toEqual([300, 700, 900, 500]);
  });

  it("puts a step with no end after one whose end cannot be read", () => {
    const from = "2026-12-08T18:00:00Z";
    const steps = toTimeline({
      total: usd(100000),
      freeCancellationDeadline: null,
      cancellations: [
        { from, to: null, fee: usd(100) },
        { from, to: "at check-in", fee: usd(900) },
      ],
    });
    expect(steps.map((s) => s.to)).toEqual(["at check-in", null]);
  });

  it("shows a fee above the total as the total, and says so once in the log", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const steps = toTimeline({
      total: usd(1000),
      freeCancellationDeadline: null,
      cancellations: [{ from: "2026-12-08T18:00:00Z", to: null, fee: usd(5000) }],
    });
    expect(steps[0]?.fee).toEqual(usd(1000));
    expect(steps[0]?.text).toContain(formatMoney(usd(1000)));
    toTimeline({ total: usd(1), freeCancellationDeadline: null, cancellations: [{ from: "2026-12-08T18:00:00Z", to: null, fee: usd(2) }] });
    expect(warn.mock.calls.length).toBeLessThanOrEqual(1);
  });

  it("keeps a time it cannot read as sent, and puts that step last", () => {
    const steps = toTimeline({
      total: usd(1000),
      freeCancellationDeadline: null,
      cancellations: [
        { from: "on arrival", to: null, fee: usd(200) },
        { from: "2026-12-08T18:00:00Z", to: null, fee: usd(100) },
      ],
    });
    expect(steps.map((s) => s.from)).toEqual(["2026-12-08T18:00:00Z", "on arrival"]);
    expect(steps[1]?.text).toBe(`From on arrival until check-in: ${formatMoney(usd(200))}`);
  });

  it("is empty when the offer has no terms", () => {
    expect(toTimeline({ total: usd(1000), freeCancellationDeadline: null, cancellations: [] })).toEqual([]);
  });

  it("shows no free step for a deadline that a paid entry contradicts", () => {
    const steps = toTimeline({
      total: usd(1000),
      freeCancellationDeadline: "2026-12-10T00:00:00Z",
      cancellations: [{ from: "2026-12-08T00:00:00Z", to: null, fee: usd(100) }],
    });
    expect(steps.map((s) => s.kind)).toEqual(["fee"]);
  });

  it("infers a window from a lone zero-fee entry without offsets", () => {
    const terms = {
      freeCancellationDeadline: null,
      cancellations: [{ from: "2026-12-08T08:00:00", to: "2026-12-08T18:00:00", fee: usd(0) }],
    };
    expect(freeWindowEnd(terms)).toBe("2026-12-08T18:00:00");
    expect(freeWindowStatus(terms, Date.UTC(2026, 11, 7)).kind).toBe("open");
  });

  it("shows no free step for a blank deadline", () => {
    expect(toTimeline({ total: usd(1000), freeCancellationDeadline: " ", cancellations: [] })).toEqual([]);
  });

  it("caps nothing with a negative total", () => {
    const steps = toTimeline({
      total: usd(-500),
      freeCancellationDeadline: null,
      cancellations: [{ from: "2026-12-08T18:00:00Z", to: null, fee: usd(1000) }],
    });
    expect(steps[0]?.fee).toEqual(usd(1000));
  });
});

describe("properties", () => {
  const pad = (n: number) => String(n).padStart(2, "0");
  const timestamp = fc
    .record({
      day: fc.integer({ min: 1, max: 28 }),
      hour: fc.integer({ min: 0, max: 23 }),
      zone: fc.constantFrom("Z", "+01:00", "-05:00", ""),
    })
    .map(({ day, hour, zone }) => `2026-12-${pad(day)}T${pad(hour)}:00:00${zone}`);

  const terms = fc.integer({ min: 0, max: 1_000_000 }).chain((total) =>
    fc.record({
      total: fc.constant(usd(total)),
      freeCancellationDeadline: fc.option(timestamp, { nil: null }),
      cancellations: fc.array(
        fc.record({
          from: timestamp,
          to: fc.option(timestamp, { nil: null }),
          fee: fc.oneof(fc.constant(0), fc.integer({ min: 1, max: 2_000_000 })).map(usd),
        }) as fc.Arbitrary<CancellationStep>,
        { maxLength: 8 },
      ),
    }),
  );

  // Feature: property-and-key-rack, Property 5: Timeline steps are ordered, one free step first, no fee above the total
  it("P05.5: steps are ordered by start, one free step first, and no fee is above the total", () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    fc.assert(
      fc.property(terms, (offer) => {
        const steps = toTimeline(offer);
        const free = steps.filter((s) => s.kind === "free");
        expect(free.length).toBeLessThanOrEqual(1);
        if (free.length === 1) expect(steps[0]?.kind).toBe("free");
        const starts = steps.filter((s) => s.kind === "fee").map((s) => partnerInstant(s.from as string) as number);
        for (let i = 1; i < starts.length; i++) expect(starts[i]).toBeGreaterThanOrEqual(starts[i - 1] as number);
        for (const s of steps) {
          if (s.fee !== null) {
            expect(s.fee.amount).toBeGreaterThanOrEqual(0);
            expect(s.fee.amount).toBeLessThanOrEqual(offer.total.amount);
          }
        }
      }),
      {
        numRuns: 300,
        // A fee on a zero total is shown clamped to zero, not above it (seed 1820651220).
        examples: [
          [{ total: usd(0), freeCancellationDeadline: null, cancellations: [{ from: "2026-12-01T00:00:00Z", to: null, fee: usd(1) }] }],
        ],
      },
    );
  });

  // Feature: property-and-key-rack, Property 5: Timeline steps are ordered, one free step first, no fee above the total
  it("P05.5: there is one step per entry with a fee, plus one when a free window exists that no fee contradicts", () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    fc.assert(
      fc.property(terms, (offer) => {
        const steps = toTimeline(offer);
        const paid = offer.cancellations.filter((c) => c.fee.amount > 0).length;
        const end = freeWindowEnd(offer);
        // At the start of time every readable, uncontradicted window is still open.
        const free = end !== null && freeWindowStatus(offer, 0).kind === "open";
        expect(steps).toHaveLength(paid + (free ? 1 : 0));
        if (free) expect(steps[0]?.text).toBe(`Free to cancel until ${formatPartnerTime(end)}`);
      }),
      { numRuns: 200 },
    );
  });
});
