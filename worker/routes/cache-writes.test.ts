import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { EMPTY_DESTINATION, RESERVED_DESTINATIONS, UNKNOWN_PROPERTY_ID } from "../partner/fixtures";
import { EXPIRED_BOUND_ID, SEARCH_ID_0001, harness, searchBody, type Harness } from "./test-utils";

const CACHE_ORIGIN = "https://nightdesk.cache.internal/";
const ALLOWED_KINDS = ["places", "property", "images"];

type Op = { name: string; run: (h: Harness) => Promise<Response>; writes: boolean };

const ops: Op[] = [
  { name: "places ok", run: (h) => h.get("/api/places?q=brindle"), writes: true },
  { name: "places invalid", run: (h) => h.get("/api/places?q=a"), writes: false },
  { name: "search ok", run: (h) => h.post("/api/search", searchBody()), writes: false },
  { name: "search empty", run: (h) => h.post("/api/search", searchBody(EMPTY_DESTINATION)), writes: false },
  { name: "search 429", run: (h) => h.post("/api/search", searchBody(RESERVED_DESTINATIONS.rateLimited)), writes: false },
  { name: "search 500", run: (h) => h.post("/api/search", searchBody(RESERVED_DESTINATIONS.upstreamFailure)), writes: false },
  { name: "stream ok", run: (h) => h.post("/api/search/stream", searchBody()), writes: false },
  { name: "stream 500", run: (h) => h.post("/api/search/stream", searchBody(RESERVED_DESTINATIONS.upstreamFailure)), writes: false },
  { name: "property ok", run: (h) => h.get("/api/properties/nd-h-1001"), writes: true },
  { name: "property 404", run: (h) => h.get(`/api/properties/${UNKNOWN_PROPERTY_ID}`), writes: false },
  { name: "images ok", run: (h) => h.get("/api/properties/nd-h-1001/images"), writes: true },
  { name: "images 404", run: (h) => h.get(`/api/properties/${UNKNOWN_PROPERTY_ID}/images`), writes: false },
  { name: "rooms ok", run: (h) => h.get(`/api/search/${SEARCH_ID_0001}/rooms?propertyId=nd-h-1001`), writes: false },
  { name: "rooms expired", run: (h) => h.get(`/api/search/${EXPIRED_BOUND_ID}/rooms?propertyId=nd-h-1001`), writes: false },
];

describe("cache writes", () => {
  it("writes nothing for search, stream, rooms or any failing request", async () => {
    for (const op of ops.filter((o) => !o.writes)) {
      const h = harness();
      await (await op.run(h)).text();
      expect(h.store.puts, op.name).toEqual([]);
    }
  });

  describe("properties", () => {
    // Feature: partner-proxy, Property 7: Only places, property content and images are written to the cache
    it("P03.7 only places, property and images keys are ever written", async () => {
      await fc.assert(
        fc.asyncProperty(fc.array(fc.nat({ max: ops.length - 1 }), { minLength: 1, maxLength: 12 }), async (picks) => {
          const h = harness();
          let allowedWrites = 0;
          for (const i of picks) {
            const op = ops[i];
            if (!op) continue;
            const before = h.store.puts.length;
            await (await op.run(h)).text();
            const added = h.store.puts.length - before;
            if (!op.writes) expect(added).toBe(0);
            allowedWrites += added;
          }
          expect(h.store.puts.length).toBe(allowedWrites);
          for (const key of h.store.puts) {
            expect(key.startsWith(CACHE_ORIGIN)).toBe(true);
            const kind = key.slice(CACHE_ORIGIN.length).split("?")[0] ?? "";
            expect(ALLOWED_KINDS).toContain(kind);
            expect(key).not.toMatch(/sid|session|shopping|search/i);
          }
        }),
        { numRuns: 100 },
      );
    });
  });
});
