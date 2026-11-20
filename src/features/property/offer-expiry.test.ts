import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { SEARCH_LIFETIME_MS } from "../../../shared/search-lifetime";
import { createClock } from "../../../shared/testing/helpers";
import type { Offer } from "../../../shared/schemas/offer";
import { isExpired, loadStartOf, msUntilExpiry } from "./offer-expiry";
import { toOfferView } from "./offer-view";

const LIFETIME = SEARCH_LIFETIME_MS;
// Far beyond any generated clock, so only expiry can block this offer.
const DEADLINE_MS = Date.UTC(9999, 0, 1);
const OPEN_OFFER: Offer = {
  id: "o",
  total: { amount: 1000, currency: "USD" },
  tax: null,
  refundable: true,
  freeCancellation: true,
  freeCancellationDeadline: "9999-01-01T00:00:00Z",
  cancellations: [],
  valueAdds: [],
  rooms: [],
};

describe("isExpired and msUntilExpiry", () => {
  it("expire strictly after the lifetime, by the injected clock", () => {
    const clock = createClock();
    const started = clock.now();
    expect(isExpired(clock.now(), started, false, LIFETIME)).toBe(false);
    expect(msUntilExpiry(clock.now(), started, LIFETIME)).toBe(LIFETIME + 1);
    clock.advance(LIFETIME);
    expect(isExpired(clock.now(), started, false, LIFETIME)).toBe(false);
    expect(msUntilExpiry(clock.now(), started, LIFETIME)).toBe(1);
    clock.advance(1);
    expect(isExpired(clock.now(), started, false, LIFETIME)).toBe(true);
    expect(msUntilExpiry(clock.now(), started, LIFETIME)).toBe(0);
  });

  it("expire at once on a 410", () => {
    expect(isExpired(1000, 1000, true, LIFETIME)).toBe(true);
  });

  it("treat a start time in the future as now", () => {
    const now = Date.UTC(2026, 10, 20);
    expect(isExpired(now, now + 60_000, false, LIFETIME)).toBe(false);
    expect(msUntilExpiry(now, now + 60_000, LIFETIME)).toBe(LIFETIME + 1);
  });

  it("treat a time that cannot be read as expired", () => {
    expect(isExpired(Number.NaN, 0, false, LIFETIME)).toBe(true);
    expect(msUntilExpiry(Number.NaN, 0, LIFETIME)).toBe(0);
    expect(isExpired(1000, Number.POSITIVE_INFINITY, false, LIFETIME)).toBe(true);
    expect(msUntilExpiry(1000, Number.POSITIVE_INFINITY, LIFETIME)).toBe(0);
    // Through the per-load start too.
    const start = loadStartOf(1000, Number.POSITIVE_INFINITY);
    expect(isExpired(1000, start, false, LIFETIME)).toBe(true);
    expect(msUntilExpiry(1000, start, LIFETIME)).toBe(0);
  });

  it("fix a future start at now once per load, so the timer lands on expiry", () => {
    const clock = createClock();
    const start = loadStartOf(clock.now(), clock.now() + 60_000);
    expect(start).toBe(clock.now());
    const delay = msUntilExpiry(clock.now(), start, LIFETIME);
    clock.advance(delay);
    expect(isExpired(clock.now(), start, false, LIFETIME)).toBe(true);
  });
});

describe("properties", () => {
  const time = fc.integer({ min: 0, max: 4_000_000_000_000 });
  const lifetime = fc.integer({ min: 0, max: 3_600_000 });
  // Pairs near the boundary, so "exactly at the lifetime" is exercised often.
  const nearBoundary = fc
    .record({ start: time, lifetime, delta: fc.integer({ min: -3, max: 3 }) })
    .map(({ start, lifetime: l, delta }) => ({ start, now: start + l + delta, lifetime: l }));
  const anyPair = fc.record({ start: time, now: time, lifetime });

  // Feature: property-and-key-rack, Property 14: Expired exactly on a 410 or after the lifetime
  it("P05.14: expired exactly when a 410 was seen or now minus start exceeds the lifetime", () => {
    fc.assert(
      fc.property(fc.oneof(nearBoundary, anyPair), fc.boolean(), ({ start, now, lifetime: l }, saw410) => {
        const clock = createClock(now);
        const byTime = clock.now() - Math.min(start, clock.now()) > l;
        const expired = isExpired(clock.now(), start, saw410, l);
        expect(expired).toBe(saw410 || byTime);
        // While Expired no key can be taken.
        const view = toOfferView(OPEN_OFFER, Math.min(clock.now(), DEADLINE_MS - 1), expired, {});
        expect(view.selectable).toBe(!expired);
      }),
      { numRuns: 300 },
    );
  });

  // Feature: property-and-key-rack, Property 14: Expired exactly on a 410 or after the lifetime
  it("P05.14: msUntilExpiry is never negative, is 0 exactly when expired by time, and lands on expiry", () => {
    fc.assert(
      fc.property(fc.oneof(nearBoundary, anyPair), ({ start, now, lifetime: l }) => {
        const ms = msUntilExpiry(now, start, l);
        expect(ms).toBeGreaterThanOrEqual(0);
        expect(ms === 0).toBe(isExpired(now, start, false, l));
        // The page fixes the start once per load; with that start, the timer fires at the first instant the
        // offers are expired, never later and never earlier, and never later than the lifetime from now.
        const loadStart = loadStartOf(now, start);
        const delay = msUntilExpiry(now, loadStart, l);
        expect(delay).toBe(ms);
        expect(delay).toBeLessThanOrEqual(l + 1);
        if (delay > 0) {
          expect(isExpired(now + delay, loadStart, false, l)).toBe(true);
          expect(isExpired(now + delay - 1, loadStart, false, l)).toBe(false);
        }
      }),
      {
        numRuns: 300,
        // A start 60 s ahead of the clock: the timer must still land on expiry (review finding).
        examples: [[{ start: 1_000_060_000, now: 1_000_000_000, lifetime: LIFETIME }]],
      },
    );
  });
});
