import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { API_ERROR_CODES } from "../../shared/errors";
import {
  BOOK_MESSAGES,
  GUEST_MESSAGES,
  SHOPPING_ROUTES,
  bookingCodeOf,
  classifyBookFailure,
  contextFieldKey,
  contextFieldRef,
  mapBookFailure,
  mapPartnerFailure,
  mapShoppingFailure,
  parseRetryAfter,
  upstreamErrorOf,
} from "./errors";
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

describe("book failures", () => {
  const http = (status: number, partnerError: Extract<PartnerFailure, { kind: "http" }>["partnerError"]): PartnerFailure => ({ kind: "http", status, partnerError });
  const insufficient = http(402, {
    errorId: "BFF-PAY-INSUFFICIENT",
    message: "App/agent balance does not cover the booking amount",
    correlationId: "corr-402",
    context: { available: 120, payable: 512.4, currency: "USD", scope_type: "Agent", scope_id: "scope-secret" },
  });
  const refused = http(502, { errorId: "BFF-UPSTREAM-0070", message: "supplier said no", context: { booking_code: "NDX-1", upstream_error: "BookingFailed" } });
  const unconfirmed = http(502, { errorId: "BFF-UPSTREAM-0070", message: "flights.book: 504", context: { booking_code: "NDX-1", upstream_error: "ShoppingError" } });

  it("sorts a 402, BookingFailed and a booking-bearing 502, and nothing else", () => {
    expect(classifyBookFailure(insufficient)).toEqual({ kind: "insufficient" });
    expect(classifyBookFailure(http(402, undefined))).toEqual({ kind: "insufficient" });
    expect(classifyBookFailure(http(402, { errorId: "BFF-OTHER-0001" }))).toBeUndefined();
    expect(classifyBookFailure(refused)).toEqual({ kind: "booking_failed", bookingCode: "NDX-1" });
    expect(classifyBookFailure(http(502, { context: { upstream_error: "BookingFailed" } }))).toEqual({ kind: "booking_failed" });
    expect(classifyBookFailure(unconfirmed)).toEqual({ kind: "booking_unconfirmed", bookingCode: "NDX-1" });
    // A booking code that cannot go in a path is not a booking code.
    expect(classifyBookFailure(http(502, { context: { booking_code: "..", upstream_error: "ShoppingError" } }))).toBeUndefined();
    // Only a 502 with a code is "unconfirmed"; a 502 without one, other statuses, and non-http failures are unclear.
    expect(classifyBookFailure(http(502, { context: { upstream_error: "ShoppingError" } }))).toBeUndefined();
    expect(classifyBookFailure(http(500, { context: { booking_code: "NDX-1" } }))).toBeUndefined();
    expect(classifyBookFailure(http(429, undefined))).toBeUndefined();
    for (const f of [{ kind: "timeout" }, { kind: "network" }, { kind: "contract", fieldPath: "x" }, { kind: "config" }] satisfies PartnerFailure[]) {
      expect(classifyBookFailure(f)).toBeUndefined();
    }
    expect(bookingCodeOf(unconfirmed)).toBe("NDX-1");
    expect(bookingCodeOf(insufficient)).toBeUndefined();
  });

  it("maps each of the three to partner_unavailable with its own guest-safe message", () => {
    const logs: unknown[] = [];
    const log = (e: unknown) => logs.push(e);
    const a = mapBookFailure(insufficient, genId, { log });
    expect(a).toMatchObject({ status: 502, body: { error: { code: "partner_unavailable", message: BOOK_MESSAGES.insufficient, correlationId: "corr-402" } } });
    expect(a.body.error.message).toMatch(/Nothing was charged/);
    const b = mapBookFailure(refused, genId, { log });
    expect(b).toMatchObject({ status: 502, body: { error: { code: "partner_unavailable", message: BOOK_MESSAGES.booking_failed } } });
    const c = mapBookFailure(unconfirmed, genId, { log });
    expect(c).toMatchObject({ status: 502, body: { error: { code: "partner_unavailable", message: BOOK_MESSAGES.booking_unconfirmed } } });
    // Only the two that make no claim about money avoid the word "charged".
    expect(b.body.error.message + c.body.error.message).not.toMatch(/charged|refund/i);
    for (const out of [a, b, c]) {
      expect(API_ERROR_CODES).toContain(out.body.error.code);
      expect(out.body.error.retryAfter).toBeUndefined();
      expect(out.body.error.message.length).toBeLessThanOrEqual(200);
    }
    expect(logs).toEqual([
      { event: "partner_balance_insufficient", route: "book", partnerStatus: 402, correlationId: "corr-402" },
      { event: "partner_book_booking_failed", route: "book", partnerStatus: 502, correlationId: "generated-id" },
      { event: "partner_book_booking_unconfirmed", route: "book", partnerStatus: 502, correlationId: "generated-id" },
    ]);
  });

  it("never lets partner text, balance figures, scope ids or the booking reference reach a body or a log", () => {
    const logs: unknown[] = [];
    for (const f of [insufficient, refused, unconfirmed]) {
      const out = mapBookFailure(f, genId, { log: (e) => logs.push(e) });
      const text = JSON.stringify(out) + JSON.stringify(logs);
      for (const secret of ["balance does not cover", "supplier said no", "flights.book", "512.4", "scope-secret", "Agent", "NDX-1", "BFF-"]) {
        expect(text, secret).not.toContain(secret);
      }
    }
  });

  it("leaves every other failure to the proxy table, with its usual message and no retry guidance added", () => {
    expect(mapBookFailure({ kind: "timeout" }, genId)).toMatchObject({ status: 504, body: { error: { code: "partner_timeout", message: GUEST_MESSAGES.partner_timeout } } });
    expect(mapBookFailure({ kind: "network" }, genId).body.error.code).toBe("partner_unavailable");
    expect(mapBookFailure(http(429, { correlationId: "c" }), genId)).toMatchObject({ status: 429, body: { error: { code: "rate_limited" } } });
    expect(mapBookFailure(http(502, { message: "words" }), genId).body.error.message).toBe(GUEST_MESSAGES.partner_unavailable);
    expect(mapBookFailure({ kind: "config" }, genId).status).toBe(500);
  });
});

describe("properties", () => {
  const hex = (n: number) => fc.stringMatching(new RegExp(`^[a-f0-9]{${n}}$`));
  // Markers that must never come back out: the partner key (as an upstream might echo it), raw partner text and the
  // booking reference.
  const keyMark = hex(24).map((s) => `KEYMARK-${s}`);
  const textMark = hex(16).map((s) => `TEXTMARK-${s}`);
  const codeMark = hex(8).map((s) => `NDX-${s}`);

  const bookFailure: fc.Arbitrary<{ failure: PartnerFailure; marks: string[] }> = fc
    .record({
      key: keyMark,
      text: textMark,
      code: codeMark,
      status: fc.constantFrom(400, 401, 402, 403, 404, 408, 409, 422, 429, 500, 502, 503, 504),
      errorId: fc.constantFrom("BFF-PAY-INSUFFICIENT", "BFF-UPSTREAM-0070", "BFF-OTHER-0001", undefined),
      upstream: fc.constantFrom("BookingFailed", "ShoppingError", "OfferExpired", undefined),
      withCode: fc.boolean(),
      withContext: fc.boolean(),
      correlationId: fc.option(hex(12), { nil: undefined }),
      retryAfterHeader: fc.option(fc.constantFrom("8", "0", "abc", "99999"), { nil: undefined }),
      other: fc.constantFrom<"timeout" | "network" | "contract" | "config" | "fixture_missing" | "http">("http", "http", "http", "timeout", "network", "contract", "config", "fixture_missing"),
      fieldPath: fc.stringMatching(/^[a-z_.0-9]{1,20}$/),
    })
    .map((r) => {
      const marks = [r.key, r.text, r.code];
      const context = r.withContext
        ? {
            ...(r.upstream === undefined ? {} : { upstream_error: r.upstream }),
            ...(r.withCode ? { booking_code: r.code } : {}),
            available: r.text,
            scope_id: r.key,
            note: `${r.key} ${r.text}`,
          }
        : undefined;
      const failure: PartnerFailure =
        r.other === "http"
          ? {
              kind: "http",
              status: r.status,
              ...(r.retryAfterHeader === undefined ? {} : { retryAfterHeader: r.retryAfterHeader }),
              partnerError: {
                ...(r.errorId === undefined ? {} : { errorId: r.errorId }),
                message: `upstream said ${r.text} with ${r.key}`,
                ...(r.correlationId === undefined ? {} : { correlationId: r.correlationId }),
                ...(context === undefined ? {} : { context }),
              },
            }
          : r.other === "contract"
            ? { kind: "contract", fieldPath: r.fieldPath }
            : r.other === "fixture_missing"
              ? { kind: "fixture_missing", name: r.fieldPath }
              : { kind: r.other };
      return { failure, marks };
    });

  // Feature: payment, Property 6: Any partner error object maps to exactly one code in api-contract.md
  it("P08.6 a failed book maps to exactly one known code, with a guest-safe message, and leaks neither the key, the partner text nor the booking reference", () => {
    fc.assert(
      fc.property(bookFailure, ({ failure: f, marks }) => {
        const logs: unknown[] = [];
        const out = mapBookFailure(f, genId, { log: (e) => logs.push(e) });
        const again = mapBookFailure(f, genId, { log: () => undefined });
        expect(again).toEqual(out);

        const error = out.body.error;
        expect(API_ERROR_CODES.filter((c) => c === error.code)).toHaveLength(1);
        expect(Object.keys(error).sort()).toEqual(error.retryAfter === undefined ? ["code", "correlationId", "message"] : ["code", "correlationId", "message", "retryAfter"]);
        expect(error.retryAfter !== undefined).toBe(error.code === "rate_limited");
        expect(error.correlationId.length).toBeGreaterThanOrEqual(1);
        expect(error.correlationId.length).toBeLessThanOrEqual(64);

        const known = classifyBookFailure(f);
        if (known) {
          expect(out.status).toBe(502);
          expect(error.code).toBe("partner_unavailable");
          expect(error.message).toBe(BOOK_MESSAGES[known.kind]);
        } else {
          expect(out.body).toEqual(mapPartnerFailure(f, genId, { log: () => undefined }).body);
          expect(error.message).toBe(GUEST_MESSAGES[error.code]);
        }
        expect(error.message.length).toBeLessThanOrEqual(200);
        const text = JSON.stringify(out) + JSON.stringify(logs);
        for (const mark of marks) expect(text, mark).not.toContain(mark);
        expect(text).not.toMatch(/\bat .*:\d+:\d+/);
      }),
      { numRuns: 300 },
    );
  });
});
