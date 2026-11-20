import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { API_ERROR_CODES } from "../../shared/errors";
import { GUEST_MESSAGES, SHOPPING_ROUTES, contextFieldKey, contextFieldRef, mapPartnerFailure, mapShoppingFailure, parseRetryAfter, upstreamErrorOf } from "./errors";
import type { PartnerFailure } from "./schemas";

const genId = () => "generated-id";

const messageText = fc.stringMatching(/^[A-Za-z0-9 ]{8,60}$/).map((s) => `#${s}`);

const partnerError = fc.record(
  {
    errorId: fc.string(),
    httpStatus: fc.integer({ min: 100, max: 599 }),
    message: messageText,
    correlationId: fc.stringMatching(/^[a-f0-9]{8,40}$/),
  },
  { requiredKeys: [] },
);

const failure: fc.Arbitrary<PartnerFailure> = fc.oneof(
  fc.record({
    kind: fc.constant("http" as const),
    status: fc.integer({ min: 100, max: 599 }),
    retryAfterHeader: fc.option(fc.oneof(fc.string(), fc.integer({ min: -5, max: 5000 }).map(String)), { nil: undefined }),
    partnerError: fc.option(partnerError, { nil: undefined }),
    searchContext: fc.boolean(),
  }),
  fc.constant({ kind: "timeout" as const }),
  fc.constant({ kind: "network" as const }),
  fc.record({ kind: fc.constant("contract" as const), fieldPath: fc.string() }),
  fc.constant({ kind: "config" as const }),
  fc.record({ kind: fc.constant("fixture_missing" as const), name: fc.string() }),
);

describe("parseRetryAfter", () => {
  it("accepts whole seconds from 1 to 3600 and defaults otherwise", () => {
    expect(parseRetryAfter("8")).toBe(8);
    expect(parseRetryAfter("3600")).toBe(3600);
    expect(parseRetryAfter("0")).toBe(10);
    expect(parseRetryAfter("3601")).toBe(10);
    expect(parseRetryAfter("1.5")).toBe(10);
    expect(parseRetryAfter(null)).toBe(10);
  });
});

describe("mapPartnerFailure", () => {
  it("maps the documented statuses", () => {
    const http = (status: number, extra: Partial<Extract<PartnerFailure, { kind: "http" }>> = {}) =>
      mapPartnerFailure({ kind: "http", status, ...extra }, genId);
    expect(http(400).body.error.code).toBe("invalid_request");
    expect(http(404).body.error.code).toBe("not_found");
    expect(http(404, { searchContext: true })).toMatchObject({ status: 410 });
    expect(http(429, { retryAfterHeader: "8" })).toMatchObject({ status: 429, headers: { "Retry-After": "8" } });
    expect(http(503).body.error.code).toBe("partner_unavailable");
    expect(mapPartnerFailure({ kind: "timeout" }, genId)).toMatchObject({ status: 504 });
    expect(mapPartnerFailure({ kind: "config" }, genId)).toMatchObject({ status: 500 });
  });

  it("logs a rejected key once with route, status and correlation id only", () => {
    const logs: unknown[] = [];
    const out = mapPartnerFailure(
      { kind: "http", status: 401, partnerError: { message: "secret detail here", correlationId: "abc123" } },
      genId,
      { route: "places", log: (e) => logs.push(e) },
    );
    expect(out.status).toBe(502);
    expect(logs).toEqual([{ event: "partner_auth_rejected", route: "places", partnerStatus: 401, correlationId: "abc123" }]);
  });
});

describe("properties", () => {
  // Feature: partner-proxy, Property 2: Error mapping is total, safe and table-consistent
  it("P03.2 error mapping is total, safe and table-consistent", () => {
    fc.assert(
      fc.property(failure, (f) => {
        const logs: unknown[] = [];
        const out = mapPartnerFailure(f, genId, { route: "r", log: (e) => logs.push(e) });
        const error = out.body.error;
        expect(API_ERROR_CODES).toContain(error.code);
        expect(error.message).toBe(GUEST_MESSAGES[error.code]);
        expect(error.message.length).toBeGreaterThanOrEqual(1);
        expect(error.message.length).toBeLessThanOrEqual(200);
        expect(error.correlationId.length).toBeGreaterThanOrEqual(1);
        expect(error.correlationId.length).toBeLessThanOrEqual(64);
        if (f.kind === "http" && f.partnerError?.correlationId) {
          expect(error.correlationId).toBe(f.partnerError.correlationId);
        }
        if (error.code === "rate_limited") {
          const expected = f.kind === "http" ? parseRetryAfter(f.retryAfterHeader) : 10;
          expect(error.retryAfter).toBe(expected);
          expect(out.headers?.["Retry-After"]).toBe(String(expected));
        } else {
          expect(error.retryAfter).toBeUndefined();
        }
        const serialized = JSON.stringify(out) + JSON.stringify(logs);
        if (f.kind === "http" && f.partnerError?.message) {
          expect(serialized).not.toContain(f.partnerError.message.slice(0, 8));
        }
        expect(serialized).not.toMatch(/\bat .*:\d+:\d+/);
      }),
      { numRuns: 200 },
    );
  });
});

describe("contract failure logging", () => {
  it("logs route, field path and correlation id once, and nothing else", () => {
    const logs: unknown[] = [];
    const out = mapPartnerFailure({ kind: "contract", fieldPath: "results.0.price_info", correlationId: "cid-9" }, genId, {
      route: "search",
      log: (e) => logs.push(e),
    });
    expect(out).toMatchObject({ status: 502, body: { error: { code: "partner_contract", correlationId: "cid-9" } } });
    expect(logs).toEqual([
      { event: "partner_contract_failure", route: "search", fieldPath: "results.0.price_info", correlationId: "cid-9" },
    ]);
  });
});

describe("properties", () => {
  // Feature: partner-proxy, Property 15: a contract failure is logged with route, field path and correlation id only
  it("P03.15 a contract failure logs exactly route, field path and correlation id", () => {
    fc.assert(
      fc.property(
        fc.stringMatching(/^[a-z_]{1,12}$/),
        fc.stringMatching(/^[A-Za-z0-9_.]{1,30}$/),
        fc.option(fc.stringMatching(/^[a-f0-9]{8,40}$/), { nil: undefined }),
        (route, fieldPath, correlationId) => {
          const logs: Record<string, unknown>[] = [];
          const out = mapPartnerFailure(
            { kind: "contract", fieldPath, ...(correlationId ? { correlationId } : {}) },
            genId,
            { route, log: (e) => logs.push({ ...e }) },
          );
          expect(logs).toHaveLength(1);
          expect(Object.keys(logs[0] ?? {}).sort()).toEqual(["correlationId", "event", "fieldPath", "route"]);
          expect(logs[0]).toMatchObject({ route, fieldPath, correlationId: out.body.error.correlationId });
        },
      ),
      { numRuns: 100 },
    );
  });
});

describe("shopping failures", () => {
  it("maps the cart's OfferExpired on a 400 to 409 offer_unavailable and leaves the rest to the table", () => {
    const offerExpired: PartnerFailure = { kind: "http", status: 400, partnerError: { errorId: "BFF-UPSTREAM-0040", context: { upstream_error: "OfferExpired", upstream_status: 400 } } };
    expect(upstreamErrorOf(offerExpired)).toBe("OfferExpired");
    expect(mapShoppingFailure(offerExpired, genId, { route: "cart" })).toMatchObject({ status: 409, body: { error: { code: "offer_unavailable" } } });
    // A bare 404 or 410 does not say the offer is the missing resource: the proxy table answers.
    expect(mapShoppingFailure({ kind: "http", status: 404 }, genId, { route: "cart" }).status).toBe(404);
    expect(mapShoppingFailure({ kind: "http", status: 410 }, genId, { route: "cart" }).status).not.toBe(409);
    expect(mapShoppingFailure({ kind: "http", status: 400 }, genId, { route: "cart" }).body.error.code).toBe("invalid_request");
    expect(mapShoppingFailure({ kind: "http", status: 502, partnerError: { context: { upstream_error: "OfferExpired" } } }, genId, { route: "cart" }).status).toBe(502);
    // Only the cart has the rule.
    expect(mapShoppingFailure(offerExpired, genId, { route: "prebook" }).status).toBe(400);
    expect(mapShoppingFailure({ kind: "http", status: 429, retryAfterHeader: "8" }, genId, { route: "prebook" })).toMatchObject({ status: 429, headers: { "Retry-After": "8" } });
    expect(mapShoppingFailure({ kind: "timeout" }, genId, { route: "options" }).status).toBe(504);
    expect(SHOPPING_ROUTES).toEqual(["cart", "options", "travelers", "contact", "prebook"]);
  });

  it("finds a known field key in a rejection's context structure, never in its message", () => {
    const known = ["postcode", "email", "first_name"];
    const http = (context: unknown, message = "postcode email"): PartnerFailure => ({ kind: "http", status: 422, partnerError: { message, context } });
    expect(contextFieldKey(http({ field: "postcode" }), known)).toBe("postcode");
    expect(contextFieldKey(http({ fields: ["nope", "contact.email"] }), known)).toBe("email");
    expect(contextFieldKey(http({ errors: { first_name: ["too long"] } }), known)).toBe("first_name");
    expect(contextFieldKey(http({ invalid_fields: [{ key: "postcode" }] }), known)).toBe("postcode");
    expect(contextFieldKey(http({ field: "favourite_colour" }), known)).toBeUndefined();
    expect(contextFieldKey(http({}), known)).toBeUndefined();
    expect(contextFieldKey(http(undefined), known)).toBeUndefined();
    expect(contextFieldKey({ kind: "timeout" }, known)).toBeUndefined();
  });
});

describe("properties", () => {
  // Feature: partner-proxy, Property 2: Error mapping is total, safe and table-consistent (shopping routes)
  it("P03.2 shopping mapping stays total and safe for every route", () => {
    fc.assert(
      fc.property(failure, fc.constantFrom(...SHOPPING_ROUTES), (f, route) => {
        const out = mapShoppingFailure(f, genId, { route, log: () => undefined });
        expect(API_ERROR_CODES).toContain(out.body.error.code);
        expect(out.body.error.message).toBe(GUEST_MESSAGES[out.body.error.code]);
        if (f.kind === "http" && f.partnerError?.message) expect(JSON.stringify(out)).not.toContain(f.partnerError.message.slice(0, 8));
      }),
      { numRuns: 200 },
    );
  });

  it("contextFieldKey answers only keys from the stored list", () => {
    fc.assert(
      fc.property(fc.anything(), fc.array(fc.stringMatching(/^[a-z][a-z_]{0,10}$/), { maxLength: 6 }), (context, known) => {
        const key = contextFieldKey({ kind: "http", status: 422, partnerError: { context } }, known);
        if (key !== undefined) expect(known).toContain(key);
      }),
      { numRuns: 300 },
    );
  });
});

describe("shopping failure details", () => {
  it("keeps a cart 429 a rate limit even when it names OfferExpired", () => {
    const f: PartnerFailure = { kind: "http", status: 429, retryAfterHeader: "9", partnerError: { context: { upstream_error: "OfferExpired" } } };
    expect(mapShoppingFailure(f, genId, { route: "cart" })).toMatchObject({ status: 429, body: { error: { code: "rate_limited", retryAfter: 9 } } });
    const f422: PartnerFailure = { kind: "http", status: 422, partnerError: { context: { upstream_error: "OfferExpired" } } };
    expect(mapShoppingFailure(f422, genId, { route: "cart" }).status).not.toBe(409);
  });

  it("keeps the traveler position a structured path names", () => {
    const http = (context: unknown): PartnerFailure => ({ kind: "http", status: 422, partnerError: { context } });
    expect(contextFieldRef(http({ field: "travelers.1.first_name" }), ["first_name"], "traveler")).toEqual({ key: "first_name", index: 1 });
    expect(contextFieldRef(http({ fields: ["contact.email"] }), ["email"], "contact")).toEqual({ key: "email" });
    expect(contextFieldRef(http({ field: "first_name" }), ["first_name"], "traveler")).toEqual({ key: "first_name" });
    // A path outside the scope names nothing; an indexed path wins over a bare key.
    expect(contextFieldRef(http({ field: "rooms.1.first_name" }), ["first_name"], "traveler")).toBeUndefined();
    expect(contextFieldRef(http({ field: "contact.first_name" }), ["first_name"], "traveler")).toBeUndefined();
    expect(contextFieldRef(http({ field: "travelers.0.email" }), ["email"], "contact")).toBeUndefined();
    expect(contextFieldRef(http({ field: "first_name", fields: ["travelers.1.first_name"] }), ["first_name"], "traveler")).toEqual({ key: "first_name", index: 1 });
  });
});

describe("context review round 3", () => {
  it("reads a field-keyed map sent as the context itself, and skips traveler positions outside the list", () => {
    const http = (context: unknown): PartnerFailure => ({ kind: "http", status: 422, partnerError: { context } });
    expect(contextFieldRef(http({ "contact.postcode": ["bad"] }), ["postcode"], "contact")).toEqual({ key: "postcode" });
    expect(contextFieldRef(http({ fields: ["travelers.5.first_name", "travelers.1.first_name"] }), ["first_name"], "traveler", 2)).toEqual({ key: "first_name", index: 1 });
  });
});
