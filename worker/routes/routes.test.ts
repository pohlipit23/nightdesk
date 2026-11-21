import { describe, expect, it } from "vitest";
import type { ApiErrorBody } from "../../shared/errors";
import { RoomsResponseSchema } from "../../shared/schemas/offer";
import { PlacesResponseSchema } from "../../shared/schemas/place";
import { ImagesResponseSchema, PropertyContentSchema } from "../../shared/schemas/property";
import { SearchPageSchema, StreamFrameSchema } from "../../shared/schemas/search";
import { PLACES_CACHE_VERSION } from "../lib/cache";
import { bindSearchId } from "../lib/search-binding";
import { COOKIE_NAME, signSession } from "../lib/session";
import { EMPTY_DESTINATION, RESERVED_DESTINATIONS, UNKNOWN_PROPERTY_ID } from "../partner/fixtures";
import { PartnerFailureError } from "../partner/schemas";
import { buildOpenApiDocument } from "./openapi";
import { CHECK_IN, CHECK_OUT, EXPIRED_BOUND_ID, SEARCH_ID_0001, SECRET, SID, deny, fixtureClient, harness, searchBody, stubEnv, throwingStore } from "./test-utils";

const errorOf = async (res: Response) => ((await res.json()) as ApiErrorBody).error;

describe("GET /api/places", () => {
  it.each(["", "ab", "  ab  ", "x".repeat(81)])("rejects q %j with 400 and makes no partner call", async (q) => {
    const h = harness();
    const res = await h.get(`/api/places?q=${encodeURIComponent(q)}`);
    expect(res.status).toBe(400);
    expect((await errorOf(res)).code).toBe("invalid_request");
    expect(h.client.calls).toEqual([]);
  });

  it("rejects a missing q", async () => {
    const h = harness();
    expect((await h.get("/api/places")).status).toBe(400);
  });

  it("accepts 3 and 80 characters after trimming and serves the second call from cache", async () => {
    const h = harness();
    const first = await h.get(`/api/places?q=${encodeURIComponent("  par  ")}`);
    expect(first.status).toBe(200);
    expect(first.headers.get("X-Night-Desk-Fixture")).toBe("1");
    const body = PlacesResponseSchema.parse(((await first.json()) as { data: unknown }).data);
    expect(body.places.length).toBeGreaterThan(0);
    const second = await h.get("/api/places?q=PAR");
    expect(second.status).toBe(200);
    expect(h.client.calls).toEqual(["places"]);
    expect((await h.get(`/api/places?q=${"x".repeat(80)}`)).status).toBe(200);
  });

  it("drops rows that cannot be mapped and returns empty lists when nothing matches", async () => {
    const base = fixtureClient(harness().clock);
    const h = harness({
      client: {
        ...base,
        places: async () => ({
          places: [
            { id: "a", code: null, type: "airport", name: "No code airport" },
            { id: "b", code: "BBB", type: "city", name: "Bee" },
          ],
          properties: [],
        }),
      },
    });
    const body = PlacesResponseSchema.parse(((await (await h.get("/api/places?q=bee")).json()) as { data: unknown }).data);
    expect(body.places).toEqual([{ id: "BBB", name: "Bee", locationType: "city_code" }]);
    expect(body).not.toHaveProperty("properties");
  });

    const placesFor = async (q: string, h = harness()) => PlacesResponseSchema.parse(((await (await h.get(`/api/places?q=${encodeURIComponent(q)}`)).json()) as { data: unknown }).data).places;

    it("lists one row for Kuala Lumpur: the city, with its own id and type, and not its airport, territory or points of interest", async () => {
      expect(await placesFor("Kuala Lumpur")).toEqual([
        { id: "180008", name: "Kuala Lumpur, Federal Territory of Kuala Lumpur, Malaysia", locationType: "place_id" },
      ]);
    });

    it("lists Bangkok and its province, with no districts, golf clubs, hospitals or city hall", async () => {
      expect((await placesFor("Bangkok")).map((p) => p.name)).toEqual(["Bangkok, Bangkok Province, Thailand", "Bangkok Province, Thailand"]);
    });

    it("lists Singapore once: the city-state, with the country of the same name folded into it, and no zoo, expo or river", async () => {
      expect(await placesFor("Singapore")).toEqual([{ id: "3168", name: "Singapore, Singapore", locationType: "place_id" }]);
    });

    it("lists each London apart and folds the airports into their cities", async () => {
      const places = await placesFor("London");
      expect(places.map((p) => p.name)).toEqual([
        "London, England, United Kingdom",
        "London, Arkansas, United States of America",
        "London, Ontario, Canada",
        "London, Ohio, United States of America",
        "London, Kentucky, United States of America",
      ]);
      expect(places.some((p) => p.locationType === "airport_code")).toBe(false);
    });

    it.each(["Kuala Lumpur", "Bangkok", "London", "Singapore"])("every place listed for %s can be searched by its own key", async (q) => {
      const h = harness();
      for (const place of await placesFor(q, h)) {
        const res = await h.post("/api/search", { ...searchBody(place.id), location: { id: place.id, type: place.locationType } });
        expect(res.status, place.name).toBe(200);
        const page = SearchPageSchema.parse(((await res.json()) as { data: unknown }).data);
        expect(page.results.length, place.name).toBeGreaterThan(0);
      }
    });

    it("keys the places cache on a version and on live or fixture mode, so an older or live answer is not served", async () => {
      const h = harness();
      await h.get(`/api/places?q=${encodeURIComponent("Kuala Lumpur")}`);
      const key = h.store.puts[0] ?? "";
      expect(key).toContain(`version=${PLACES_CACHE_VERSION}`);
      expect(key).toContain("source=fixture");
    });

  it("stores nothing when the partner fails", async () => {
    const h = harness({
      client: {
        ...fixtureClient(harness().clock),
        places: async () => {
          throw new PartnerFailureError({ kind: "timeout" });
        },
      },
    });
    const res = await h.get("/api/places?q=park");
    expect(res.status).toBe(504);
    expect((await errorOf(res)).code).toBe("partner_timeout");
    expect(h.store.puts).toEqual([]);
  });
});

describe("POST /api/search", () => {
  it("returns a no-store search page", async () => {
    const h = harness();
    const res = await h.post("/api/search", searchBody());
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    const page = SearchPageSchema.parse(((await res.json()) as { data: unknown }).data);
    expect(page.results.length).toBe(8);
    expect(page.progress).toBe(1);
    expect(h.store.puts).toEqual([]);
  });

  it("returns success with zero results for an empty destination", async () => {
    const h = harness();
    const res = await h.post("/api/search", searchBody(EMPTY_DESTINATION));
    const page = SearchPageSchema.parse(((await res.json()) as { data: unknown }).data);
    expect(res.status).toBe(200);
    expect(page.results).toEqual([]);
    expect(page.progress).toBe(1);
  });

  it.each([
    ["unknown field", { ...searchBody(), extra: 1 }, "Unknown field: extra"],
    ["check-out before check-in", { ...searchBody(), checkOut: "2026-12-09" }, "Invalid field: checkOut"],
    ["past check-in", { ...searchBody(), checkIn: "2026-11-01" }, "Invalid field: checkIn"],
    ["five rooms", { ...searchBody(), rooms: Array.from({ length: 5 }, () => ({ adults: 1, children: [] })) }, "Invalid field: rooms"],
  ])("rejects %s with 400, no-store and no partner call", async (_label, body, message) => {
    const h = harness();
    const res = await h.post("/api/search", body);
    expect(res.status).toBe(400);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect((await errorOf(res)).message).toBe(message);
    expect(h.client.calls).toEqual([]);
  });

  it("rejects a body that is not JSON", async () => {
    const h = harness();
    const res = await h.app.request(
      "https://example.com/api/search",
      { method: "POST", headers: { Cookie: await h.cookie() }, body: "not json" },
      stubEnv(),
    );
    expect(res.status).toBe(400);
  });

  it("maps a partner 429 to rate_limited with equal header and field, and no-store", async () => {
    const res = await harness().post("/api/search", searchBody(RESERVED_DESTINATIONS.rateLimited));
    const error = await errorOf(res);
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe(String(error.retryAfter));
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it("maps a partner 500 to partner_unavailable without partner text", async () => {
    const res = await harness().post("/api/search", searchBody(RESERVED_DESTINATIONS.upstreamFailure));
    expect(res.status).toBe(502);
    expect(JSON.stringify(await res.json())).not.toContain("Fixture error");
  });
});

async function readFrames(res: Response): Promise<unknown[]> {
  const text = await res.text();
  return text
    .split("\n\n")
    .filter((b) => b.startsWith("event:"))
    .map((b) => JSON.parse(b.split("\n").find((l) => l.startsWith("data:"))?.slice(5).trim() ?? "null"));
}

describe("POST /api/search/stream", () => {
  it("streams frames in order and closes after done", async () => {
    const h = harness();
    const res = await h.post("/api/search/stream", searchBody());
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("text/event-stream");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(res.headers.get("X-Night-Desk-Fixture")).toBe("1");
    const frames = (await readFrames(res)).map((f) => StreamFrameSchema.parse(f));
    expect(frames[0]?.type).toBe("meta");
    expect(frames.at(-1)?.type).toBe("done");
    expect(frames.filter((f) => f.type === "results").length).toBeGreaterThanOrEqual(2);
    expect(h.store.puts).toEqual([]);
  });

  it("returns a JSON error when the upstream fails before the first frame", async () => {
    const res = await harness().post("/api/search/stream", searchBody(RESERVED_DESTINATIONS.upstreamFailure));
    expect(res.status).toBe(502);
    expect(res.headers.get("Content-Type")).toContain("application/json");
    expect((await errorOf(res)).code).toBe("partner_unavailable");
  });

  it("returns a JSON error for an invalid request without a partner call", async () => {
    const h = harness();
    const res = await h.post("/api/search/stream", { ...searchBody(), perPage: 51 });
    expect(res.status).toBe(400);
    expect(h.client.calls).toEqual([]);
  });
});

describe("GET /api/properties/:id", () => {
  it("returns content and caches it", async () => {
    const h = harness();
    const res = await h.get("/api/properties/nd-h-1001");
    expect(res.status).toBe(200);
    expect(res.headers.get("X-Night-Desk-Stale")).toBeNull();
    PropertyContentSchema.parse(((await res.json()) as { data: unknown }).data);
    await h.get("/api/properties/nd-h-1001");
    expect(h.client.calls).toEqual(["property"]);
  });

  it("returns 404 not_found and stores nothing for an unknown property", async () => {
    const h = harness();
    const res = await h.get(`/api/properties/${UNKNOWN_PROPERTY_ID}`);
    expect(res.status).toBe(404);
    expect((await errorOf(res)).code).toBe("not_found");
    expect(h.store.puts).toEqual([]);
  });

  it("revalidates after 24 hours without the stale header on 304", async () => {
    const h = harness();
    await h.get("/api/properties/nd-h-1001");
    h.clock.advance(25 * 3600_000);
    const res = await h.get("/api/properties/nd-h-1001");
    expect(res.status).toBe(200);
    expect(res.headers.get("X-Night-Desk-Stale")).toBeNull();
    expect(h.client.calls).toEqual(["property", "property"]);
  });

  it("serves a stale copy with the header when revalidation times out", async () => {
    const clock = harness().clock;
    const base = fixtureClient(clock);
    let failing = false;
    const h = harness({
      clock,
      client: {
        ...base,
        property: async (...args) => {
          if (failing) throw new PartnerFailureError({ kind: "timeout" });
          return base.property(...args);
        },
      },
    });
    await h.get("/api/properties/nd-h-1001");
    clock.advance(25 * 3600_000);
    failing = true;
    const res = await h.get("/api/properties/nd-h-1001");
    expect(res.status).toBe(200);
    expect(res.headers.get("X-Night-Desk-Stale")).toBe("1");
  });
});

describe("GET /api/properties/:id/images", () => {
  it("returns a page and caches it per page key", async () => {
    const h = harness();
    const res = await h.get("/api/properties/nd-h-1001/images?page=1&perPage=20");
    const body = ImagesResponseSchema.parse(((await res.json()) as { data: unknown }).data);
    expect(body.images.length).toBe(6);
    await h.get("/api/properties/nd-h-1001/images?perPage=20");
    expect(h.client.calls).toEqual(["images"]);
  });

  it("returns an empty page beyond the last page", async () => {
    const res = await harness().get("/api/properties/nd-h-1001/images?page=9");
    const body = ImagesResponseSchema.parse(((await res.json()) as { data: unknown }).data);
    expect(body.images).toEqual([]);
    expect(body.hasMore).toBe(false);
  });

  it.each(["page=0", "perPage=51", "page=abc", "perPage=0"])("rejects %s", async (q) => {
    const h = harness();
    const res = await h.get(`/api/properties/nd-h-1001/images?${q}`);
    expect(res.status).toBe(400);
    expect(h.client.calls).toEqual([]);
  });

  it("returns 404 for an unknown property", async () => {
    const h = harness();
    const res = await h.get(`/api/properties/${UNKNOWN_PROPERTY_ID}/images`);
    expect(res.status).toBe(404);
    expect(h.store.puts).toEqual([]);
  });
});

describe("GET /api/search/:searchId/rooms", () => {
  it("returns offers with no-store and writes no cache entry", async () => {
    const h = harness();
    const res = await h.get(`/api/search/${SEARCH_ID_0001}/rooms?propertyId=nd-h-1001`);
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    const body = RoomsResponseSchema.parse(((await res.json()) as { data: unknown }).data);
    expect(body.offers.length).toBe(3);
    expect(body.offers.some((o) => !o.refundable)).toBe(true);
    expect(h.store.puts).toEqual([]);
  });

  it("returns 410 search_expired for an expired search", async () => {
    const res = await harness().get(`/api/search/${EXPIRED_BOUND_ID}/rooms?propertyId=nd-h-1001`);
    expect(res.status).toBe(410);
    expect((await errorOf(res)).code).toBe("search_expired");
  });

  it("returns an empty offers array with the same headers when there are none", async () => {
    const clock = harness().clock;
    const h = harness({ clock, client: { ...fixtureClient(clock), rooms: async () => ({ data: [], meta: null }) } });
    const res = await h.get(`/api/search/${SEARCH_ID_0001}/rooms?propertyId=nd-h-1001`);
    const body = RoomsResponseSchema.parse(((await res.json()) as { data: unknown }).data);
    expect(res.status).toBe(200);
    expect(body.offers).toEqual([]);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it.each(["", "?propertyId=", `?propertyId=${"x".repeat(129)}`])(
    "rejects query %j without a partner call",
    async (q) => {
      const h = harness();
      const res = await h.get(`/api/search/${SEARCH_ID_0001}/rooms${q}`);
      expect(res.status).toBe(400);
      expect(h.client.calls).toEqual([]);
    },
  );
});

describe("cache faults", () => {
  it("still returns 200 when the cache store throws on read and write", async () => {
    const h = harness({ store: throwingStore });
    for (const path of ["/api/places?q=park", "/api/properties/nd-h-1001", "/api/properties/nd-h-1001/images"]) {
      expect((await h.get(path)).status).toBe(200);
    }
  });
});

describe("partner call budget", () => {
  it("makes at most 2 partner calls per request", async () => {
    const h = harness();
    const run = async (fn: () => Promise<Response>) => {
      const before = h.client.calls.length;
      await (await fn()).text();
      expect(h.client.calls.length - before).toBeLessThanOrEqual(2);
    };
    await run(() => h.get("/api/places?q=park"));
    await run(() => h.post("/api/search", searchBody()));
    await run(() => h.post("/api/search/stream", searchBody()));
    await run(() => h.get("/api/properties/nd-h-1001"));
    h.clock.advance(25 * 3600_000);
    await run(() => h.get("/api/properties/nd-h-1001"));
    await run(() => h.get("/api/properties/nd-h-1001/images"));
    await run(() => h.get(`/api/search/${SEARCH_ID_0001}/rooms?propertyId=nd-h-1001`));
  });
});

describe("session and rate limit", () => {
  const paths: [string, string][] = [
    ["GET", "/api/places?q=park"],
    ["POST", "/api/search"],
    ["POST", "/api/search/stream"],
    ["GET", "/api/properties/nd-h-1001"],
    ["GET", "/api/properties/nd-h-1001/images"],
    ["GET", `/api/search/${SEARCH_ID_0001}/rooms?propertyId=nd-h-1001`],
  ];

  it("makes zero partner calls without a cookie or with a bad cookie", async () => {
    const h = harness();
    const bad = `${COOKIE_NAME}=${await signSession({ sid: SID, iat: h.nowSec }, "another-secret-0123456789abcdef")}`;
    for (const cookie of [undefined, bad]) {
      for (const [method, path] of paths) {
        const res = await h.app.request(
          `https://example.com${path}`,
          { method, headers: cookie ? { Cookie: cookie, "content-type": "application/json" } : {}, ...(method === "POST" ? { body: JSON.stringify(searchBody()) } : {}) },
          stubEnv(),
        );
        expect(res.status).toBe(401);
        expect((await errorOf(res)).code).toBe("session_required");
      }
    }
    expect(h.client.calls).toEqual([]);
  });

  it("returns whole-second retryAfter before any partner call when the route bucket denies", async () => {
    const h = harness();
    for (const [method, path] of paths) {
      const res = await h.app.request(
        `https://example.com${path}`,
        { method, headers: { Cookie: await h.cookie(), "content-type": "application/json" }, ...(method === "POST" ? { body: JSON.stringify(searchBody()) } : {}) },
        stubEnv({ RL_SEARCH: deny, RL_PLACES: deny, RL_GENERAL: deny }),
      );
      const error = await errorOf(res);
      expect(res.status).toBe(429);
      expect(Number.isInteger(error.retryAfter)).toBe(true);
      expect(res.headers.get("Retry-After")).toBe(String(error.retryAfter));
    }
    expect(h.client.calls).toEqual([]);
  });
});

describe("GET /api/openapi.json", () => {
  const owned = [
    "/api/places",
    "/api/search",
    "/api/search/stream",
    "/api/properties/{id}",
    "/api/properties/{id}/images",
    "/api/search/{searchId}/rooms",
  ];

  it("needs no session and lists every owned route", async () => {
    const h = harness();
    const res = await h.app.request("https://example.com/api/openapi.json", {}, stubEnv());
    expect(res.status).toBe(200);
    const doc = (await res.json()) as { paths: Record<string, unknown> };
    for (const path of owned) expect(Object.keys(doc.paths)).toContain(path);
    expect(h.client.calls).toEqual([]);
  });

  it("is rate limited per IP in the general bucket and sets a short public cache", async () => {
    const h = harness();
    const seen: string[] = [];
    const spy: RateLimit = { limit: async ({ key }) => (seen.push(key ?? ""), { success: true }) };
    const ok = await h.app.request(
      "https://example.com/api/openapi.json",
      { headers: { "CF-Connecting-IP": "203.0.113.9" } },
      stubEnv({ RL_GENERAL: spy }),
    );
    expect(ok.headers.get("Cache-Control")).toBe("public, max-age=300");
    expect(seen).toEqual(["ip:203.0.113.9"]);
    const res = await h.app.request("https://example.com/api/openapi.json", {}, stubEnv({ RL_GENERAL: deny }));
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("10");
    const body = (await res.json()) as ApiErrorBody;
    expect(body.error).toMatchObject({ code: "rate_limited", retryAfter: 10 });
  });

  it("serializes to identical bytes on every build", async () => {
    const h = harness();
    const a = await (await h.app.request("https://example.com/api/openapi.json", {}, stubEnv())).text();
    const b = await (await h.app.request("https://example.com/api/openapi.json", {}, stubEnv())).text();
    expect(a).toBe(b);
    expect(JSON.stringify(buildOpenApiDocument())).toBe(JSON.stringify(buildOpenApiDocument()));
  });
});

describe("search id binding", () => {
  const roomsPath = (id: string) => `/api/search/${id}/rooms?propertyId=nd-h-1001`;
  const idOf = async (res: Response) => ((await res.json()) as { data: { searchId: string } }).data.searchId;

  it("hands out a search id that the same session can use for rooms", async () => {
    const h = harness();
    const searchId = await idOf(await h.post("/api/search", searchBody()));
    expect(searchId).not.toBe("nd-search-0001");
    expect((await h.get(roomsPath(searchId))).status).toBe(200);
  });

  it("answers 410 search_expired, with no partner call, for a search id from another session", async () => {
    const h = harness();
    const searchId = await idOf(await h.post("/api/search", searchBody()));
    const other = harness();
    const callsBefore = other.client.calls.length;
    const res = await other.app.request(
      `https://example.com${roomsPath(searchId)}`,
      { headers: { Cookie: `${COOKIE_NAME}=${await signSession({ sid: "cd".repeat(16), iat: other.nowSec }, SECRET)}` } },
      stubEnv(),
    );
    expect(res.status).toBe(410);
    expect((await errorOf(res)).code).toBe("search_expired");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(other.client.calls.length).toBe(callsBefore);
  });

  it("answers 410 search_expired for a bare partner search id", async () => {
    const h = harness();
    const res = await h.get(roomsPath("nd-search-0001"));
    expect(res.status).toBe(410);
    expect(h.client.calls).toEqual([]);
  });
});

describe("no-store on errors from middleware and the error handler", () => {
  it("sends no-store on 401, 429 and 500", async () => {
    const h = harness();
    const unauthenticated = await h.app.request("https://example.com/api/places?q=park", {}, stubEnv());
    expect(unauthenticated.status).toBe(401);
    expect(unauthenticated.headers.get("Cache-Control")).toBe("no-store");

    const limited = await h.get("/api/places?q=park", { RL_PLACES: deny });
    expect(limited.status).toBe(429);
    expect(limited.headers.get("Cache-Control")).toBe("no-store");

    const clock = h.clock;
    const broken = harness({
      clock,
      client: {
        ...fixtureClient(clock),
        places: async () => {
          throw new Error("unexpected");
        },
      },
    });
    const failed = await broken.get("/api/places?q=park");
    expect(failed.status).toBe(500);
    expect(failed.headers.get("Cache-Control")).toBe("no-store");
  });
});

describe("OpenAPI accuracy", () => {
  type Op = { responses: Record<string, { headers?: Record<string, { $ref: string }> }> };
  const doc = buildOpenApiDocument() as unknown as {
    paths: Record<string, Record<string, Op>>;
    components: { headers: Record<string, unknown> };
  };
  const ops = Object.entries(doc.paths).flatMap(([path, methods]) => Object.values(methods).map((op) => ({ path, op })));

  it("does not list 410 for POST /api/search, which never returns it", () => {
    expect(doc.paths["/api/search"]?.post?.responses).not.toHaveProperty("410");
    expect(doc.paths["/api/search/{searchId}/rooms"]?.get?.responses).toHaveProperty("410");
  });

  it("lists 500, and Retry-After on 429, for every route", () => {
    for (const { op } of ops) {
      expect(op.responses).toHaveProperty("500");
      expect(op.responses["429"]?.headers?.["Retry-After"]).toEqual({ $ref: "#/components/headers/RetryAfter" });
    }
  });

  it("documents the fixture header on every success and the stale header on property content", () => {
    // POST /api/stays answers 201; every other route answers 200.
    for (const { op } of ops) expect((op.responses["200"] ?? op.responses["201"])?.headers).toHaveProperty("X-Night-Desk-Fixture");
    expect(doc.paths["/api/properties/{id}"]?.get?.responses["200"]?.headers).toHaveProperty("X-Night-Desk-Stale");
  });

  it("resolves every header reference", () => {
    const refs = JSON.stringify(doc).match(/#\/components\/headers\/[A-Za-z]+/g) ?? [];
    for (const r of refs) expect(doc.components.headers).toHaveProperty(r.split("/").pop() ?? "");
  });
});

describe("criteria-bound search ids on the rooms route", () => {
  it("refuses a search id whose criteria tag was changed with 410 and no partner call", async () => {
    const h = harness();
    const criteria = { checkIn: CHECK_IN, checkOut: CHECK_OUT, rooms: [{ adults: 2, children: [] }], currency: "USD" };
    const bound = await bindSearchId("nd-search-0001", SID, SECRET, criteria);
    const ok = await h.get(`/api/search/${encodeURIComponent(bound)}/rooms?propertyId=nd-h-1001`);
    expect(ok.status).toBe(200);
    const [partner, , session] = bound.split(".");
    const otherTag = (await bindSearchId("nd-search-0001", SID, SECRET, { ...criteria, currency: "EUR" })).split(".")[1];
    const before = h.client.calls.length;
    const res = await h.get(`/api/search/${encodeURIComponent(`${partner}.${otherTag}.${session}`)}/rooms?propertyId=nd-h-1001`);
    expect(res.status).toBe(410);
    expect(h.client.calls.length).toBe(before);
  });
});
