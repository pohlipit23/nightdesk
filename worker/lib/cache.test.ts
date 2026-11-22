import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createClock } from "../../shared/testing/helpers";
import type { PartnerCallContext, PartnerClient } from "../partner/partner-client";
import { PartnerFailureError, type PartnerFailure, type PartnerPropertyResult } from "../partner/schemas";
import {
  PLACES_CACHE_VERSION,
  PLACES_FRESH_MS,
  PROPERTY_FRESH_MS,
  PROPERTY_MAX_AGE_MS,
  IMAGES_FRESH_MS,
  buildCacheKey,
  createCacheApiStore,
  decideFreshness,
  putCached,
  readFresh,
  resolveProperty,
  type CacheParams,
  type CacheStore,
  type StoredEntry,
} from "./cache";

const DAY = 24 * 3600 * 1000;
const ctx: PartnerCallContext = { language: "en-US" };

function memoryStore(): CacheStore & { entries: Map<string, StoredEntry>; puts: string[] } {
  const entries = new Map<string, StoredEntry>();
  const puts: string[] = [];
  return {
    entries,
    puts,
    async get(key) {
      return entries.get(key);
    },
    async put(key, entry) {
      puts.push(key);
      entries.set(key, entry);
    },
  };
}

describe("buildCacheKey", () => {
  it("sorts names, trims and lowercases q, and drops names that are not allowed", () => {
    const a = buildCacheKey("places", { q: "  Brindle Bay ", language: "en-US" });
    const b = buildCacheKey("places", { language: "en-US", q: "brindle bay", sessionId: "abc" } as CacheParams);
    expect(a).toBe(b);
    expect(a).toBe("https://nightdesk.cache.internal/places?language=en-US&q=brindle%20bay");
    expect(a).not.toContain("abc");
  });

  it("puts the places version and source in the key, so a new version or the other mode is a different entry", () => {
    const base = { q: "bangkok", language: "en-US" };
    const v2 = buildCacheKey("places", { ...base, version: 2, source: "fixture" });
    expect(v2).toBe("https://nightdesk.cache.internal/places?language=en-US&q=bangkok&source=fixture&version=2");
    expect(buildCacheKey("places", { ...base, version: 3, source: "fixture" })).not.toBe(v2);
    expect(buildCacheKey("places", { ...base, version: 2, source: "live" })).not.toBe(v2);
    expect(buildCacheKey("places", base)).not.toBe(v2);
    expect(PLACES_CACHE_VERSION).toBeGreaterThanOrEqual(2);
  });

  it("keeps id case, because ids are case-significant", () => {
    expect(buildCacheKey("property", { id: "AbC" })).not.toBe(buildCacheKey("property", { id: "abc" }));
  });
});

describe("decideFreshness", () => {
  it("uses the window for each kind", () => {
    expect(decideFreshness("places", PLACES_FRESH_MS - 1)).toBe("fresh");
    expect(decideFreshness("places", PLACES_FRESH_MS)).toBe("miss");
    expect(decideFreshness("images", IMAGES_FRESH_MS - 1)).toBe("fresh");
    expect(decideFreshness("images", IMAGES_FRESH_MS)).toBe("miss");
    expect(decideFreshness("property", PROPERTY_FRESH_MS - 1)).toBe("fresh");
    expect(decideFreshness("property", PROPERTY_FRESH_MS)).toBe("revalidate");
    expect(decideFreshness("property", PROPERTY_MAX_AGE_MS - 1)).toBe("revalidate");
    expect(decideFreshness("property", PROPERTY_MAX_AGE_MS)).toBe("miss");
    expect(decideFreshness("property", undefined)).toBe("miss");
  });
});

describe("cache store behaviour", () => {
  it("treats a throwing read as a miss and ignores a throwing write", async () => {
    const clock = createClock();
    const boom: CacheStore = {
      async get() {
        throw new Error("read failed");
      },
      async put() {
        throw new Error("write failed");
      },
    };
    await expect(readFresh(boom, "places", "k", clock)).resolves.toBeUndefined();
    await expect(putCached(boom, "places", "k", { body: "{}", fetchedAt: 0 })).resolves.toBeUndefined();
  });

  it("round-trips through the Cache API adapter", async () => {
    const store = createCacheApiStore(await caches.open("nd-cache-test"));
    const key = buildCacheKey("images", { id: "nd-h-1", page: 1, perPage: 20, language: "en-US" });
    await expect(store.get(key)).resolves.toBeUndefined();
    await store.put(key, { body: '{"a":1}', etag: '"e"', fetchedAt: 5 }, 60);
    await expect(store.get(key)).resolves.toEqual({ body: '{"a":1}', etag: '"e"', fetchedAt: 5 });
  });
});

describe("properties", () => {
  // Feature: partner-proxy, Property 8: Cache keys depend on exactly the meaningful parameters
  it("P03.8 cache keys depend on exactly the meaningful parameters", () => {
    const params = fc.record({
      id: fc.string({ minLength: 1, maxLength: 12 }),
      page: fc.integer({ min: 1, max: 50 }),
      perPage: fc.integer({ min: 1, max: 50 }),
      language: fc.constantFrom("en-US", "en-GB"),
      currency: fc.constantFrom("USD", "EUR", "GBP"),
      checkIn: fc.constantFrom("2026-12-10", "2026-12-11"),
      checkOut: fc.constantFrom("2026-12-12", "2026-12-13"),
      adults: fc.integer({ min: 1, max: 6 }),
      childAges: fc.array(fc.integer({ min: 0, max: 17 }), { maxLength: 4 }),
    });
    const kinds = fc.constantFrom("places", "property", "images");
    fc.assert(
      fc.property(
        params,
        kinds,
        fc.stringMatching(/^[a-z]{3,12}$/),
        fc.array(fc.boolean(), { minLength: 12, maxLength: 12 }),
        fc.nat(8),
        (p, kind, q, mask, pick) => {
          const base: CacheParams = { ...p, q };
          const key = buildCacheKey(kind, base);

          const reversed = Object.fromEntries(Object.entries(base).reverse());
          expect(buildCacheKey(kind, reversed)).toBe(key);

          const variant = [...q].map((ch, i) => (mask[i % mask.length] ? ch.toUpperCase() : ch)).join("");
          expect(buildCacheKey(kind, { ...base, q: `  ${variant}\t` })).toBe(key);

          expect(buildCacheKey(kind, { ...base, sessionId: "s", shoppingId: "x", guestName: "y" } as CacheParams)).toBe(key);

          const names = ["id", "page", "perPage", "language", "currency", "checkIn", "checkOut", "adults", "childAges", "q"] as const;
          const name = names[pick % names.length] as (typeof names)[number];
          const current = base[name];
          const changed =
            typeof current === "number"
              ? current + 1
              : Array.isArray(current)
                ? [...current, 1]
                : `${String(current)}x`;
          expect(buildCacheKey(kind, { ...base, [name]: changed })).not.toBe(key);

          const decoded = decodeURIComponent(key.split("?")[1] ?? "");
          expect(decoded).not.toMatch(/session|shopping|guest/i);
        },
      ),
      { numRuns: 200 },
    );
  });

  // Feature: partner-proxy, Property 6: Cached property content is never older than 7 days and never stale after success
  it("P03.6 cached property content is never older than 7 days and never stale after success", async () => {
    type Outcome = "200" | "304" | "timeout" | "5xx" | "404";
    const steps = fc.array(
      fc.record({
        advance: fc.oneof(fc.integer({ min: 0, max: 2 * DAY }), fc.integer({ min: 0, max: 10 * DAY })),
        outcome: fc.constantFrom<Outcome>("200", "304", "timeout", "5xx", "404"),
      }),
      { minLength: 1, maxLength: 25 },
    );
    await fc.assert(
      fc.asyncProperty(steps, async (sequence) => {
        const clock = createClock();
        const store = memoryStore();
        const key = buildCacheKey("property", { id: "p1", language: "en-US" });
        let version = 0;
        let calls = 0;
        let outcome: Outcome = "200";
        const client: Pick<PartnerClient, "property"> = {
          async property(id, _c, etag): Promise<PartnerPropertyResult> {
            calls += 1;
            const fail = (f: PartnerFailure): never => {
              throw new PartnerFailureError(f);
            };
            if (outcome === "timeout") return fail({ kind: "timeout" });
            if (outcome === "5xx") return fail({ kind: "http", status: 503 });
            if (outcome === "404") return fail({ kind: "http", status: 404 });
            if (outcome === "304" && etag) return { notModified: true, etag };
            version += 1;
            return { notModified: false, property: { id, name: `v${version}` }, etag: `"e${version}"` };
          },
        };

        let modelFetchedAt: number | undefined;
        let modelVersion = 0;
        for (const step of sequence) {
          clock.advance(step.advance);
          outcome = step.outcome;
          const before = calls;
          const age = modelFetchedAt === undefined ? undefined : clock.now() - modelFetchedAt;
          const usable = age !== undefined && age < PROPERTY_MAX_AGE_MS;
          const fresh = age !== undefined && age < PROPERTY_FRESH_MS;

          let served: { name: string; stale: boolean } | undefined;
          try {
            const r = await resolveProperty(store, client, key, clock, { id: "p1", ctx });
            served = { name: r.content.name, stale: r.stale };
          } catch {
            served = undefined;
          }
          expect(calls - before).toBeLessThanOrEqual(1);

          if (fresh) {
            expect(calls - before).toBe(0);
            expect(served).toEqual({ name: `v${modelVersion}`, stale: false });
            continue;
          }
          expect(calls - before).toBe(1);
          const revalidating = usable;
          if (step.outcome === "200" || (step.outcome === "304" && !revalidating)) {
            modelVersion = version;
            modelFetchedAt = clock.now();
            expect(served).toEqual({ name: `v${modelVersion}`, stale: false });
          } else if (step.outcome === "304") {
            modelFetchedAt = clock.now();
            expect(served).toEqual({ name: `v${modelVersion}`, stale: false });
          } else if (step.outcome === "404") {
            expect(served).toBeUndefined();
          } else if (revalidating) {
            expect(served).toEqual({ name: `v${modelVersion}`, stale: true });
          } else {
            expect(served).toBeUndefined();
          }
          if (served) {
            expect(modelFetchedAt).toBeDefined();
            expect(clock.now() - (modelFetchedAt as number)).toBeLessThan(PROPERTY_MAX_AGE_MS);
          }
        }
      }),
      { numRuns: 150 },
    );
  });

  it("P03.6 never creates an entry on 404", async () => {
    const clock = createClock();
    const store = memoryStore();
    const client: Pick<PartnerClient, "property"> = {
      async property() {
        throw new PartnerFailureError({ kind: "http", status: 404 });
      },
    };
    await expect(resolveProperty(store, client, "k", clock, { id: "p", ctx })).rejects.toBeInstanceOf(PartnerFailureError);
    expect(store.entries.size).toBe(0);
  });
});
