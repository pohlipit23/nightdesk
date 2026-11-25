// Fixture dates follow the fixture client's clock, so fixture mode (every e2e run and the dev Worker) keeps its
// meaning on any day: free cancellation open, fees after the deadline, a cart held about 20 minutes ahead.
import fc from "fast-check";
import { beforeEach, describe, expect, it } from "vitest";
import { freeWindowStatus } from "../../shared/cancellation-timeline";
import { createClock, createSleep } from "../../shared/testing/helpers";
import { FIXTURE_PAY_OFFER_PREFIX } from "../payment/fixture-gateway";
import {
  FIXTURE_ANCHOR_MS,
  FIXTURE_SCENARIOS,
  TRIALS_DESTINATION,
  TRIALS_HOTEL_ID,
  TRIALS_SEARCH_ID,
  bundledFixtureLoader,
  createFixtureClient,
  fixtureDayShift,
  shiftFixtureDates,
} from "./fixtures";
import { normalizeHotels, normalizeRooms } from "./normalize";
import type { PartnerCallContext, PartnerClient } from "./partner-client";
import { PartnerHotelResultSchema, type PartnerSearchBody } from "./schemas";

const DAY_MS = 86_400_000;
const ctx: PartnerCallContext = { language: "en-US", currency: "USD" };
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

describe("shiftFixtureDates", () => {
  it("moves dates and date-times by whole days and keeps the rest of each string as written", () => {
    expect(shiftFixtureDates("2026-12-08T18:00:00Z", 1)).toBe("2026-12-09T18:00:00Z");
    expect(shiftFixtureDates("2026-12-10", 52)).toBe("2027-01-31");
    expect(shiftFixtureDates("2026-11-21T04:39:32.123000+00:00", 100)).toBe("2027-03-01T04:39:32.123000+00:00");
    expect(shiftFixtureDates("2028-02-28T23:30-05:00", 1)).toBe("2028-02-29T23:30-05:00");
    expect(shiftFixtureDates("2026-12-08T18:00:00Z", -3)).toBe("2026-12-05T18:00:00Z");
    // Every form the partner-time reader accepts: a space, an hour-only offset, a long fraction.
    expect(shiftFixtureDates("2026-12-08 18:00+09", 2)).toBe("2026-12-10 18:00+09");
    expect(shiftFixtureDates("2026-12-08T18:00:00.1234567890Z", 1)).toBe("2026-12-09T18:00:00.1234567890Z");
    expect(shiftFixtureDates("0099-12-31", 1)).toBe("0100-01-01");
  });

  it("leaves everything that is not a whole real calendar date alone", () => {
    for (const s of ["nd-offer-1", "+PT20M", "2026-02-30T12:00Z", "2026-13-01", "on 2026-12-08", "2026-12-08T99:00:00Z", "2026-12-08T18:00+25:00", ""]) {
      expect(shiftFixtureDates(s, 30)).toBe(s);
    }
    // Past the calendar, or an unreadable clock: left alone rather than thrown on.
    expect(shiftFixtureDates("9999-12-31", 1)).toBe("9999-12-31");
    expect(shiftFixtureDates("2026-12-08", Number.NaN)).toBe("2026-12-08");
    expect(shiftFixtureDates("2026-12-08", 1e12)).toBe("2026-12-08");
    expect(shiftFixtureDates({ a: [1, null, true, "2026-12-08"] }, 2)).toEqual({ a: [1, null, true, "2026-12-10"] });
  });

  it("returns the fixture itself when there is nothing to move", () => {
    const fixture = bundledFixtureLoader("rooms.trials.json");
    expect(shiftFixtureDates(fixture, 0)).toBe(fixture);
    expect(fixtureDayShift(FIXTURE_ANCHOR_MS)).toBe(0);
    expect(fixtureDayShift(FIXTURE_ANCHOR_MS + DAY_MS - 1)).toBe(0);
    expect(fixtureDayShift(FIXTURE_ANCHOR_MS - 1)).toBe(-1);
  });

  it("moves every instant by exactly the days asked, and back again", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: Date.UTC(2000, 0, 1), max: Date.UTC(2100, 0, 1) }),
        fc.integer({ min: -3650, max: 3650 }),
        fc.constantFrom("Z", "+00:00", "-05:30", ".123000+01:00"),
        (ms, days, zone) => {
          const text = `${new Date(ms).toISOString().slice(0, 19)}${zone}`;
          const moved = shiftFixtureDates(text, days) as string;
          expect(Date.parse(moved) - Date.parse(text)).toBe(days * DAY_MS);
          expect(shiftFixtureDates(moved, -days)).toBe(text);
        },
      ),
      { numRuns: 200 },
    );
  });
});

const body = (destination: string, now: number): PartnerSearchBody => ({
  location_id: destination,
  location_type: "place_id",
  check_in_date: isoDay(now + 20 * DAY_MS),
  check_out_date: isoDay(now + 22 * DAY_MS),
  rooms: [{ adults: 2 }],
});

async function streamText(stream: ReadableStream<Uint8Array>): Promise<string> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let text = "";
  for (;;) {
    const r = await reader.read();
    if (r.done) return text;
    text += decoder.decode(r.value);
  }
}

// The judging window ends on 2027-01-29; 2027-06-01 is well past it. Each day is read at its first and last moment.
const RUN_DAYS = ["2027-01-29", "2027-06-01"];
const MOMENTS = RUN_DAYS.flatMap((day) => [Date.parse(`${day}T00:00:00.000Z`), Date.parse(`${day}T12:00:00.000Z`), Date.parse(`${day}T23:59:59.999Z`)]);

describe.each(MOMENTS.map((ms) => [new Date(ms).toISOString(), ms] as const))("fixture mode with the clock at %s", (_label, now) => {
  // A fresh clock per test: the stream replay advances it.
  let client: PartnerClient;
  beforeEach(() => {
    const clock = createClock(now);
    client = createFixtureClient(bundledFixtureLoader, clock, createSleep(clock));
  });

  it("lists hotels for check-in 20 days on, each still free to cancel", async () => {
    let withDeadline = 0;
    for (const destination of ["nd-place-brindle", TRIALS_DESTINATION]) {
      const page = await client.search(body(destination, now), ctx);
      expect(page.results.length).toBeGreaterThan(0);
      for (const raw of page.results) {
        const hotel = PartnerHotelResultSchema.parse(raw);
        expect(hotel.checkin_date).toBe(isoDay(now + 20 * DAY_MS));
        const [summary] = normalizeHotels([raw], { currency: "USD" });
        // Some hotels list no deadline in the search; every one that does is still open.
        if (summary?.freeCancellationDeadline == null) continue;
        withDeadline += 1;
        const deadline = Date.parse(summary.freeCancellationDeadline);
        expect(deadline).toBeGreaterThan(now);
        expect(deadline).toBeLessThan(Date.parse(`${hotel.checkin_date}T00:00:00Z`));
      }
    }
    expect(withDeadline).toBe(5);
    const streamed = await streamText((await client.searchStream(body("nd-place-brindle", now), ctx)).body);
    for (const m of streamed.matchAll(/"free_cancellation_deadline":"([^"]+)"/g)) expect(Date.parse(m[1] ?? "")).toBeGreaterThan(now);
    expect(streamed).toContain(`"checkin_date":"${isoDay(now + 20 * DAY_MS)}"`);
  });

  it("offers rooms whose free window is open now, with every fee after it and every free entry already begun", async () => {
    const searches: [string, string][] = [
      ...["nd-h-1001", "nd-h-1004", "nd-h-1008"].map((id): [string, string] => ["nd-search-0001", id]),
      [TRIALS_SEARCH_ID, TRIALS_HOTEL_ID],
    ];
    for (const [searchId, propertyId] of searches) {
      const { offers } = normalizeRooms(await client.rooms(searchId, propertyId, ctx), "USD");
      expect(offers.length).toBeGreaterThan(0);
      for (const offer of offers) {
        if (!offer.refundable) {
          expect(freeWindowStatus(offer, now).kind).toBe("none");
          continue;
        }
        const status = freeWindowStatus(offer, now);
        expect(status.kind, `${propertyId} ${offer.id}`).toBe("open");
        const end = Date.parse(status.kind === "open" ? status.end : "");
        // Still open at the end of a long e2e run.
        expect(end - now).toBeGreaterThan(DAY_MS);
        for (const step of offer.cancellations) {
          if (step.fee.amount > 0) expect(Date.parse(step.from)).toBeGreaterThanOrEqual(end);
          else expect(Date.parse(step.from)).toBeLessThanOrEqual(now);
        }
      }
    }
  });

  it("serves every trials scenario offer", async () => {
    const { offers } = normalizeRooms(await client.rooms(TRIALS_SEARCH_ID, TRIALS_HOTEL_ID, ctx), "USD");
    expect(offers.map((o) => o.id)).toEqual([
      "nd-trials-offer-1",
      ...FIXTURE_SCENARIOS.map((s) => `nd-fixture-offer-${s}`),
      ...["cancelled", "expired", "unpaid"].map((s) => `${FIXTURE_PAY_OFFER_PREFIX}${s}`),
    ]);
    expect(offers.every((o) => freeWindowStatus(o, now).kind === "open")).toBe(true);
  });

  it("holds a cart about 20 minutes ahead, with microseconds and a numeric offset as on staging", async () => {
    const cart = await client.openCart(TRIALS_HOTEL_ID, { searchId: TRIALS_SEARCH_ID, offerId: "nd-trials-offer-1" }, ctx);
    expect(cart.expiresAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}\+00:00$/);
    expect(Date.parse(cart.expiresAt ?? "")).toBe(now + 20 * 60_000);
  });
});
