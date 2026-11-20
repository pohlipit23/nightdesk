import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { SearchRequest } from "../../shared/schemas/search";
import type { PartnerSearchBody } from "../partner/schemas";
import { toPartnerBody } from "./search-request";
import { CHECK_IN, CHECK_OUT, fixtureClient, harness, searchBody } from "./test-utils";
import { createClock } from "../../shared/testing/helpers";

const base: SearchRequest = {
  location: { id: "nd-place-brindle", type: "place_id" },
  checkIn: CHECK_IN,
  checkOut: CHECK_OUT,
  rooms: [{ adults: 2, children: [] }],
};

describe("toPartnerBody filter", () => {
  it("sends priceMax under the partner key priceMax and never price_max", () => {
    const body = toPartnerBody({ ...base, filter: { priceMax: 800 } });
    expect(body.filter).toEqual({ priceMax: 800 });
  });
});

describe("POST /api/search request handling", () => {
  function recording() {
    const clock = createClock(Date.UTC(2026, 10, 20, 5));
    const bodies: PartnerSearchBody[] = [];
    const inner = fixtureClient(clock);
    const client = { ...inner, search: async (body: PartnerSearchBody, ctx: Parameters<typeof inner.search>[1]) => (bodies.push(body), inner.search(body, ctx)) };
    return { h: harness({ clock, client }), bodies };
  }

  it("accepts a check-in on the guest's local today west of UTC (05:00 UTC is still the 19th in UTC-8)", async () => {
    const { h, bodies } = recording();
    const res = await h.post("/api/search", searchBody("nd-place-brindle", { checkIn: "2026-11-19", checkOut: "2026-11-21" }));
    expect(res.status).toBe(200);
    expect(bodies[0]?.check_in_date).toBe("2026-11-19");
  });

  it("rejects a check-in before the earliest today anywhere, with no partner call", async () => {
    const { h, bodies } = recording();
    const res = await h.post("/api/search", searchBody("nd-place-brindle", { checkIn: "2026-11-18", checkOut: "2026-11-21" }));
    expect(res.status).toBe(400);
    expect(bodies).toEqual([]);
  });

  it("rejects location type property_id with no partner call", async () => {
    const { h, bodies } = recording();
    const res = await h.post("/api/search", { ...searchBody("nd-h-1001"), location: { id: "nd-h-1001", type: "property_id" } });
    expect(res.status).toBe(400);
    expect(bodies).toEqual([]);
  });

  it("passes priceMax to the partner unchanged", async () => {
    const { h, bodies } = recording();
    await h.post("/api/search", searchBody("nd-place-brindle", { filter: { priceMax: 412.5 } }));
    expect(bodies[0]?.filter).toEqual({ priceMax: 412.5 });
  });
});

describe("properties", () => {
  // Feature: partner-proxy, Property 21: the search filter reaches the partner under the documented keys, unchanged
  it("P03.21 every filter value is sent unchanged under the partner key of the same name", () => {
    const filter = fc.record(
      {
        priceMax: fc.double({ min: 0.01, max: 1_000_000, noNaN: true }),
        stars: fc.uniqueArray(fc.integer({ min: 1, max: 5 }), { minLength: 1, maxLength: 5 }),
        name: fc.stringMatching(/^[A-Za-z ]{1,40}$/),
      },
      { requiredKeys: [] },
    );
    fc.assert(
      fc.property(filter, (f) => {
        const body = toPartnerBody({ ...base, filter: f });
        if (Object.keys(f).length === 0) {
          expect(body.filter).toBeUndefined();
          return;
        }
        expect(body.filter).toEqual(f);
        expect(Object.keys(body.filter ?? {}).every((k) => ["priceMax", "stars", "name"].includes(k))).toBe(true);
      }),
      { numRuns: 100 },
    );
  });
});
