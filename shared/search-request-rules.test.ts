import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { earliestTodayIso, validateSearchRequest } from "./search-request-rules";
import type { SearchRequest } from "./schemas/search";

const DAY_MS = 86_400_000;
const TODAY = "2026-11-20";
const TODAY_MS = Date.UTC(2026, 10, 20);

function iso(dayOffset: number): string {
  return new Date(TODAY_MS + dayOffset * DAY_MS).toISOString().slice(0, 10);
}

type Rules = Pick<SearchRequest, "checkIn" | "checkOut" | "rooms" | "page" | "perPage">;

interface Generated {
  inOffset: number;
  nights: number;
  rooms: { adults: number; children: number[] }[];
  page: number | undefined;
  perPage: number | undefined;
}

function toRequest(g: Generated): Rules {
  return {
    checkIn: iso(g.inOffset),
    checkOut: iso(g.inOffset + g.nights),
    rooms: g.rooms,
    page: g.page,
    perPage: g.perPage,
  };
}

function reference(g: Generated): boolean {
  return (
    g.inOffset >= 0 &&
    g.nights >= 1 &&
    g.nights <= 30 &&
    g.rooms.length >= 1 &&
    g.rooms.length <= 4 &&
    g.rooms.every(
      (r) =>
        r.adults >= 1 &&
        r.adults <= 6 &&
        r.children.length <= 4 &&
        r.children.every((a) => a >= 0 && a <= 17),
    ) &&
    (g.page === undefined || g.page >= 1) &&
    (g.perPage === undefined || (g.perPage >= 1 && g.perPage <= 50))
  );
}

const generated: fc.Arbitrary<Generated> = fc.record({
  inOffset: fc.integer({ min: -3, max: 5 }),
  nights: fc.integer({ min: -2, max: 40 }),
  rooms: fc.array(
    fc.record({
      adults: fc.integer({ min: 0, max: 7 }),
      children: fc.array(fc.integer({ min: -1, max: 18 }), { maxLength: 5 }),
    }),
    { maxLength: 5 },
  ),
  page: fc.option(fc.integer({ min: 0, max: 5 }), { nil: undefined }),
  perPage: fc.option(fc.integer({ min: 0, max: 60 }), { nil: undefined }),
});

const validBase: Generated = {
  inOffset: 0,
  nights: 1,
  rooms: [{ adults: 2, children: [] }],
  page: undefined,
  perPage: undefined,
};

describe("validateSearchRequest", () => {
  it("accepts a plain valid request", () => {
    expect(validateSearchRequest(toRequest(validBase), TODAY)).toEqual({ ok: true });
  });

  it("rejects a malformed date with the field path", () => {
    const result = validateSearchRequest({ ...toRequest(validBase), checkIn: "2026-02-30" }, TODAY);
    expect(result).toEqual({ ok: false, path: ["checkIn"], rule: "date" });
  });
});

describe("properties", () => {
  it("P03.3 accepts exactly the valid requests", () => {
    // Feature: partner-proxy, Property 3: Search request validation accepts exactly the valid requests
    fc.assert(
      fc.property(generated, (g) => {
        const result = validateSearchRequest(toRequest(g), TODAY);
        expect(result.ok).toBe(reference(g));
      }),
      { numRuns: 500 },
    );
  });

  it("P03.3 accepted requests always have check-out after check-in", () => {
    // Feature: partner-proxy, Property 3: Search request validation accepts exactly the valid requests
    fc.assert(
      fc.property(generated, (g) => {
        const req = toRequest(g);
        if (validateSearchRequest(req, TODAY).ok) {
          expect(Date.parse(req.checkOut)).toBeGreaterThan(Date.parse(req.checkIn));
        }
      }),
      { numRuns: 200 },
    );
  });
});

describe("earliestTodayIso", () => {
  it("is the UTC-12 date, one day behind UTC until noon UTC", () => {
    expect(earliestTodayIso(Date.UTC(2026, 10, 20, 5))).toBe("2026-11-19");
    expect(earliestTodayIso(Date.UTC(2026, 10, 20, 11, 59))).toBe("2026-11-19");
    expect(earliestTodayIso(Date.UTC(2026, 10, 20, 12))).toBe("2026-11-20");
  });
});

describe("properties", () => {
  // Feature: partner-proxy, Property 19: a check-in on the guest's local today is accepted in every time zone
  it("P03.19 for any instant and any offset from UTC-12 to UTC+14, the local date is accepted and yesterday at UTC-12 is not", () => {
    const instant = fc.integer({ min: Date.UTC(2026, 0, 1), max: Date.UTC(2030, 11, 31) });
    const offsetMinutes = fc.integer({ min: -12 * 60, max: 14 * 60 });
    fc.assert(
      fc.property(instant, offsetMinutes, (now, offset) => {
        const localToday = new Date(now + offset * 60_000).toISOString().slice(0, 10);
        const checkOut = new Date(Date.parse(localToday) + 2 * DAY_MS).toISOString().slice(0, 10);
        const rooms = [{ adults: 2, children: [] }];
        const today = earliestTodayIso(now);
        expect(validateSearchRequest({ checkIn: localToday, checkOut, rooms, page: undefined, perPage: undefined }, today)).toEqual({ ok: true });
        const beforeEarliest = new Date(Date.parse(today) - DAY_MS).toISOString().slice(0, 10);
        expect(validateSearchRequest({ checkIn: beforeEarliest, checkOut, rooms, page: undefined, perPage: undefined }, today).ok).toBe(false);
        expect(Date.parse(new Date(now).toISOString().slice(0, 10)) - Date.parse(today)).toBeLessThanOrEqual(DAY_MS);
      }),
      { numRuns: 200 },
    );
  });
});