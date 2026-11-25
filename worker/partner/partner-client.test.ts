import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { DEFAULT_CURRENCY, SUPPORTED_CURRENCIES, resolveCurrency } from "../../shared/currency";
import { createClock, createIdGenerator, createSleep } from "../../shared/testing/helpers";
import type { CallRecord } from "../lib/call-logger";
import type { FieldDef } from "../../shared/schemas/stay";
import {
  TIMEOUT_BOOK_MS,
  TIMEOUT_LONG_MS,
  TIMEOUT_PREBOOK_MS,
  TIMEOUT_SHORT_MS,
  createLivePartnerClient,
  shouldRetry,
  type CallOutcome,
  type PartnerCallContext,
  type Timers,
} from "./partner-client";
import { PartnerFailureError, type PartnerFailure } from "./schemas";

const BASE = "https://partner.example.test/";
const KEY = "unit-test-key";
const ctx: PartnerCallContext = { language: "en-US", currency: "EUR" };

function fakeTimers() {
  const pending = new Map<number, () => void>();
  const delays: number[] = [];
  let next = 1;
  const timers: Timers = {
    set(fn, ms) {
      const id = next++;
      delays.push(ms);
      pending.set(id, fn);
      return id;
    },
    clear(handle) {
      pending.delete(handle as number);
    },
  };
  return {
    timers,
    delays,
    pendingCount: () => pending.size,
    fire() {
      for (const [id, fn] of [...pending]) {
        pending.delete(id);
        fn();
      }
    },
  };
}

type FetchCall = { url: string; init: RequestInit };

function setup(responses: (Response | Error | "hang")[], overrides: { baseUrl?: string; apiKey?: string } = {}) {
  const calls: FetchCall[] = [];
  const logs: CallRecord[] = [];
  const clock = createClock();
  const sleep = createSleep(clock);
  const t = fakeTimers();
  let i = 0;
  const fetchStub = ((url: string, init: RequestInit) => {
    calls.push({ url, init });
    const r = responses[Math.min(i++, responses.length - 1)];
    if (r === "hang") {
      return new Promise<Response>((_, reject) => {
        init.signal?.addEventListener("abort", () => reject(new Error("aborted")));
      });
    }
    if (r instanceof Error) return Promise.reject(r);
    return Promise.resolve(r as Response);
  }) as unknown as typeof fetch;
  const client = createLivePartnerClient({
    baseUrl: "baseUrl" in overrides ? overrides.baseUrl : BASE,
    apiKey: "apiKey" in overrides ? overrides.apiKey : KEY,
    version: "1.2.3",
    fetch: fetchStub,
    sleep,
    timers: t.timers,
    now: clock.now,
    genId: createIdGenerator("gen"),
    logger: { record: (e) => logs.push(e) },
  });
  return { client, calls, logs, sleep, t };
}

const json = (data: unknown, init: ResponseInit = {}) => Response.json({ data }, init);
const errorBody = (status: number, headers: Record<string, string> = {}) =>
  Response.json({ errorId: "X-1", httpStatus: status, message: "partner words", correlationId: "corr-1" }, { status, headers });

async function failureOf(p: Promise<unknown>): Promise<PartnerFailure> {
  try {
    await p;
  } catch (e) {
    if (e instanceof PartnerFailureError) return e.failure;
    throw e;
  }
  throw new Error("expected a failure");
}

const placesOk = () => json({ places: [], properties: [] });

describe("live partner client", () => {
  it("sends the required headers on every call", async () => {
    const { client, calls } = setup([placesOk(), json({ search_id: "s1", results: [] }), json({ images: [] }), json({ data: [] })]);
    await client.places("dub", ctx);
    await client.search(
      { location_id: "1", location_type: "place_id", check_in_date: "2026-12-01", check_out_date: "2026-12-02", rooms: [{ adults: 2 }] },
      ctx,
    );
    await client.images("5", 1, 20, ctx);
    await client.rooms("s1", "5", { ...ctx, shoppingId: "shop-1", vertical: "hotel" });
    expect(calls).toHaveLength(4);
    for (const { init } of calls) {
      const h = init.headers as Record<string, string>;
      expect(h.Authorization).toBe(`Bearer ${KEY}`);
      expect(h["User-Agent"]).toBe("NightDesk/1.2.3 (+https://nightdesk.09-09-09.com)");
      expect(h.Accept).toBe("application/json");
      expect(h["X-Currency"]).toBe("EUR");
    }
    const last = calls[3]?.init.headers as Record<string, string>;
    expect(last["X-Shopping-Id"]).toBe("shop-1");
    expect(last["X-Vertical"]).toBe("hotel");
    expect((calls[0]?.init.headers as Record<string, string>)["X-Shopping-Id"]).toBeUndefined();
    expect(calls[3]?.url).toBe("https://partner.example.test/hotels/search/s1/rooms?hotel_id=5");
  });

  it("falls back to the default currency for an unsupported one", async () => {
    const { client, calls } = setup([placesOk()]);
    await client.places("dub", { ...ctx, currency: "ZZZ" });
    expect((calls[0]?.init.headers as Record<string, string>)["X-Currency"]).toBe(DEFAULT_CURRENCY);
  });

  it("uses 10 s timeouts for places and 20 s for search and rooms", async () => {
    const { client, t } = setup([placesOk(), json({ search_id: "s", results: [] }), json({ data: [] })]);
    await client.places("dub", ctx);
    await client.search({ location_id: "1", location_type: "place_id", check_in_date: "a", check_out_date: "b", rooms: [{ adults: 1 }] }, ctx);
    await client.rooms("s", "1", ctx);
    expect(t.delays).toEqual([10_000, 20_000, 20_000]);
    expect(t.pendingCount()).toBe(0);
  });

  it("aborts and reports a timeout when the timer fires", async () => {
    const { client, t, calls } = setup(["hang"]);
    const p = failureOf(client.places("dub", ctx));
    await Promise.resolve();
    t.fire();
    expect(await p).toEqual({ kind: "timeout" });
    expect(calls).toHaveLength(1);
  });

  it("maps a non-JSON body and an envelope-less body to a contract failure", async () => {
    const a = setup([new Response("<html>nope</html>", { status: 200 })]);
    expect(await failureOf(a.client.places("dub", ctx))).toMatchObject({ kind: "contract", fieldPath: "$" });
    const b = setup([Response.json({ places: [] })]);
    expect(await failureOf(b.client.places("dub", ctx))).toMatchObject({ kind: "contract", fieldPath: "data" });
    const c = setup([json({ places: [{ id: 5 }] })]);
    expect(await failureOf(c.client.places("dub", ctx))).toMatchObject({ kind: "contract", fieldPath: "places.0.id" });
  });

  it("makes zero calls when the base URL is not https or the key is missing", async () => {
    const a = setup([placesOk()], { baseUrl: "http://partner.example.test" });
    expect(await failureOf(a.client.places("dub", ctx))).toEqual({ kind: "config" });
    expect(a.calls).toHaveLength(0);
    const b = setup([placesOk()], { apiKey: undefined });
    expect(await failureOf(b.client.places("dub", ctx))).toEqual({ kind: "config" });
    expect(b.calls).toHaveLength(0);
  });

  it("retries a GET once after 250 ms on 503 and then succeeds", async () => {
    const { client, calls, sleep } = setup([errorBody(503), placesOk()]);
    await client.places("dub", ctx);
    expect(calls).toHaveLength(2);
    expect(sleep.calls).toEqual([250]);
  });

  it("retries a GET only once", async () => {
    const { client, calls } = setup([errorBody(502), errorBody(502), placesOk()]);
    expect(await failureOf(client.places("dub", ctx))).toMatchObject({ kind: "http", status: 502 });
    expect(calls).toHaveLength(2);
  });

  it("retries a GET once after a network error", async () => {
    const { client, calls } = setup([new Error("boom"), placesOk()]);
    await client.places("dub", ctx);
    expect(calls).toHaveLength(2);
  });

  it("never retries a POST or a 429", async () => {
    const post = setup([errorBody(503), placesOk()]);
    const body = { location_id: "1", location_type: "place_id", check_in_date: "a", check_out_date: "b", rooms: [{ adults: 1 }] };
    expect(await failureOf(post.client.search(body, ctx))).toMatchObject({ kind: "http", status: 503 });
    expect(post.calls).toHaveLength(1);
    const limited = setup([errorBody(429, { "Retry-After": "7" }), placesOk()]);
    expect(await failureOf(limited.client.places("dub", ctx))).toMatchObject({ kind: "http", status: 429, retryAfterHeader: "7" });
    expect(limited.calls).toHaveLength(1);
  });

  it("marks searchContext on rooms failures only", async () => {
    const r = setup([errorBody(404)]);
    expect(await failureOf(r.client.rooms("s", "1", ctx))).toMatchObject({ kind: "http", status: 404, searchContext: true });
    const p = setup([errorBody(404)]);
    const f = await failureOf(p.client.property("1", ctx));
    expect(f).toMatchObject({ kind: "http", status: 404 });
    expect("searchContext" in f).toBe(false);
  });

  it("sends If-None-Match and reads a 304", async () => {
    const { client, calls } = setup([new Response(null, { status: 304, headers: { ETag: '"v2"' } })]);
    const out = await client.property("1", ctx, '"v1"');
    expect(out).toEqual({ notModified: true, etag: '"v2"' });
    expect((calls[0]?.init.headers as Record<string, string>)["If-None-Match"]).toBe('"v1"');
  });

  it("logs exactly one line with the four fields on success and on failure", async () => {
    const ok = setup([placesOk()]);
    await ok.client.places("dub", ctx);
    expect(ok.logs).toHaveLength(1);
    expect(Object.keys(ok.logs[0] ?? {}).sort()).toEqual(["correlationId", "durationMs", "route", "status"]);
    expect(ok.logs[0]).toMatchObject({ route: "places", status: 200 });

    const bad = setup([errorBody(503), errorBody(503)]);
    await failureOf(bad.client.places("dub", ctx));
    expect(bad.logs).toHaveLength(1);
    expect(bad.logs[0]).toMatchObject({ route: "places", status: 503, correlationId: "corr-1" });
    expect(JSON.stringify(bad.logs)).not.toContain(KEY);
  });

  it("logs a generated correlation id when the partner sent none", async () => {
    const { client, logs } = setup([placesOk()]);
    await client.places("dub", ctx);
    expect(logs[0]?.correlationId).toBe("gen-1");
  });
});

describe("properties", () => {
  const outcome: fc.Arbitrary<CallOutcome> = fc.oneof(fc.integer({ min: 100, max: 599 }), fc.constant("network" as const), fc.constant("timeout" as const));

  // Feature: partner-proxy, Property 11: Retry and currency policy
  it("P03.11 retries only a first GET attempt on 502, 503, 504 or a network error", () => {
    fc.assert(
      fc.property(fc.constantFrom("GET", "POST", "PUT", "DELETE", "get"), outcome, fc.integer({ min: 1, max: 4 }), (method, o, attempt) => {
        const expected = method.toUpperCase() === "GET" && attempt === 1 && (o === 502 || o === 503 || o === 504 || o === "network");
        expect(shouldRetry(method, o, attempt)).toBe(expected);
      }),
      { numRuns: 200 },
    );
  });

  it("P03.11 resolveCurrency returns a supported input or the default and never throws", () => {
    fc.assert(
      fc.property(fc.oneof(fc.string(), fc.constantFrom(...SUPPORTED_CURRENCIES), fc.constant(undefined)), (input) => {
        const out = resolveCurrency(input);
        const supported = (SUPPORTED_CURRENCIES as readonly string[]).includes(input ?? "");
        expect(out).toBe(supported ? input : DEFAULT_CURRENCY);
      }),
      { numRuns: 200 },
    );
  });
});

describe("shopping calls", () => {
  const shopCtx: PartnerCallContext = { language: "en-US", currency: "USD", shoppingId: "shop-9", correlationHint: "cid-1" };
  const fields: FieldDef[] = [
    { key: "first_name", label: "Given name", scope: "traveler", required: true, type: "text" },
    { key: "email", label: "Email address", scope: "contact", required: true, type: "email" },
  ];
  const cartData = { shoppingId: "shop-9", shopping: { expire_at: "2026-11-20T12:40:00Z", currency_code: "USD" }, product: { price_info: { total_amount: 486, old_amount: 486 } } };
  const headersOf = (c: FetchCall | undefined) => (c?.init.headers ?? {}) as Record<string, string>;

  it("sends the hotel vertical on all five, the shopping id after the cart only, and the documented paths and bodies", async () => {
    const { client, calls, logs } = setup([json(cartData), json({ result: [{ key: "first_name", importance: "mandatory" }] }), json({}), json({}), json({ error_items: [] })]);
    const cart = await client.openCart("nd-h-1", { searchId: "s-1", offerId: "o-1" }, { ...shopCtx, shoppingId: "stale" });
    expect(cart).toMatchObject({ shoppingId: "shop-9", total: { amount: 48600, currency: "USD" } });
    const options = await client.shoppingOptions("travelers", shopCtx);
    expect(options).toEqual([{ key: "first_name", label: "Given name", scope: "traveler", required: true, type: "text", maxLength: 60, autocomplete: "given-name" }]);
    await client.setTravelers([{ room: 2, type: "adult", values: { first_name: "Ada", email: "x" } }], fields, shopCtx);
    await client.setContact({ values: { email: "a@b.cd", first_name: "Ada" } }, fields, shopCtx);
    expect(await client.prebook(shopCtx)).toEqual({ errorItemCount: 0, total: null });

    expect(calls.map((c) => `${c.init.method} ${c.url}`)).toEqual([
      "POST https://partner.example.test/shopping/nd-h-1",
      "GET https://partner.example.test/shopping/options?group=travelers",
      "POST https://partner.example.test/shopping/travelers",
      "POST https://partner.example.test/shopping/contact",
      "POST https://partner.example.test/shopping/prebook",
    ]);
    for (const c of calls) expect(headersOf(c)["X-Vertical"]).toBe("hotel");
    expect(headersOf(calls[0])["X-Shopping-Id"]).toBeUndefined();
    for (const c of calls.slice(1)) expect(headersOf(c)["X-Shopping-Id"]).toBe("shop-9");
    expect(headersOf(calls[4])["X-Currency"]).toBe("USD");
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({ vertical: "hotel", searchId: "s-1", meta: { offer_id: "o-1" } });
    expect(JSON.parse(String(calls[2]?.init.body))).toEqual({ renew: true, travelers: [{ first_name: "Ada", type: "adult", room: 2 }] });
    expect(JSON.parse(String(calls[3]?.init.body))).toEqual({ contact: { email: "a@b.cd" } });
    expect(calls[4]?.init.body).toBeUndefined();
    expect(logs.map((l) => l.route)).toEqual(["cart", "options", "travelers", "contact", "prebook"]);
  });

  it("uses 20 s for the cart, 10 s for options and the saves, and 30 s for prebook", async () => {
    const { client, t } = setup([json(cartData), json({ result: [] }), json({}), json({}), json({ error_items: [] })]);
    await client.openCart("h", { searchId: "s", offerId: "o" }, shopCtx);
    await client.shoppingOptions("booking-contacts", shopCtx);
    await client.setTravelers([], fields, shopCtx);
    await client.setContact({ values: {} }, fields, shopCtx);
    await client.prebook(shopCtx);
    expect(t.delays).toEqual([TIMEOUT_LONG_MS, TIMEOUT_SHORT_MS, TIMEOUT_SHORT_MS, TIMEOUT_SHORT_MS, TIMEOUT_PREBOOK_MS]);
    expect(TIMEOUT_PREBOOK_MS).toBe(30_000);
  });

  it("never retries a shopping POST, and retries the options GET once", async () => {
    for (const call of [
      (c: ReturnType<typeof setup>["client"]) => c.openCart("h", { searchId: "s", offerId: "o" }, shopCtx),
      (c: ReturnType<typeof setup>["client"]) => c.setTravelers([], fields, shopCtx),
      (c: ReturnType<typeof setup>["client"]) => c.setContact({ values: {} }, fields, shopCtx),
      (c: ReturnType<typeof setup>["client"]) => c.prebook(shopCtx),
    ]) {
      const { client, calls } = setup([errorBody(502), json({})]);
      expect(await failureOf(call(client))).toMatchObject({ kind: "http", status: 502 });
      expect(calls).toHaveLength(1);
    }
    const network = setup([new Error("reset"), json({})]);
    expect(await failureOf(network.client.prebook(shopCtx))).toEqual({ kind: "network" });
    expect(network.calls).toHaveLength(1);
    const options = setup([errorBody(503), json({ result: [] })]);
    expect(await options.client.shoppingOptions("travelers", shopCtx)).toEqual([]);
    expect(options.calls).toHaveLength(2);
  });

  it("reads a prebook total and error items, and fails the contract on a missing shopping id or a foreign currency", async () => {
    const { client } = setup([json({ error_items: [], total_amount: "324.00" }), json({ shopping: {} }), json({ ...cartData, shopping: { currency_code: "EUR" } })]);
    expect(await client.prebook(shopCtx)).toEqual({ errorItemCount: 0, total: { amount: 32400, currency: "USD" } });
    expect(await failureOf(client.openCart("h", { searchId: "s", offerId: "o" }, shopCtx))).toMatchObject({ kind: "contract", fieldPath: "shoppingId" });
    expect(await failureOf(client.openCart("h", { searchId: "s", offerId: "o" }, shopCtx))).toMatchObject({ kind: "contract", fieldPath: "shopping.currency_code" });
  });

  it("refuses a call after the cart without a shopping id, before any request", async () => {
    const { client, calls } = setup([json({})]);
    expect(await failureOf(client.prebook({ language: "en-US" }))).toEqual({ kind: "config" });
    expect(await failureOf(client.shoppingOptions("travelers", { language: "en-US" }))).toEqual({ kind: "config" });
    expect(calls).toHaveLength(0);
  });
});

describe("shopping transport", () => {
  const shopCtx: PartnerCallContext = { language: "en-US", currency: "USD", shoppingId: "shop-9" };

  it("never follows a redirect on a shopping call, so guest data goes to the configured partner only", async () => {
    const { client, calls } = setup([new Response(null, { status: 307, headers: { Location: "https://elsewhere.example.test/" } })]);
    expect(await failureOf(client.setContact({ values: {} }, [], shopCtx))).toMatchObject({ kind: "http", status: 307 });
    expect(calls[0]?.init.redirect).toBe("manual");
    const places = setup([placesOk()]);
    await places.client.places("dub", ctx);
    expect(places.calls[0]?.init.redirect).toBeUndefined();
  });

  it("answers a timeout when the error body itself runs past the deadline", async () => {
    let body: ReadableStreamDefaultController<Uint8Array> | undefined;
    const stalled = new Response(new ReadableStream<Uint8Array>({ start(c) { body = c; } }), { status: 503 });
    const { client, t } = setup([stalled]);
    const pending = failureOf(client.prebook(shopCtx));
    await new Promise((resolve) => setTimeout(resolve, 0));
    // The deadline passes while the body is still arriving; the abort then breaks the read.
    t.fire();
    body?.error(new Error("aborted"));
    expect(await pending).toEqual({ kind: "timeout" });
  });

  it("keeps the partner correlation id on a contract failure raised while normalizing", async () => {
    const reply = Response.json({ data: { shoppingId: "s", shopping: { currency_code: "EUR" } } }, { headers: { "X-Correlation-ID": "corr-77" } });
    const { client } = setup([reply]);
    expect(await failureOf(client.openCart("h", { searchId: "s", offerId: "o" }, shopCtx))).toEqual({
      kind: "contract",
      fieldPath: "shopping.currency_code",
      correlationId: "corr-77",
    });
  });
});

describe("transport review round 2", () => {
  it("keeps a 429 a rate limit even when its error body stalls past the deadline", async () => {
    let body: ReadableStreamDefaultController<Uint8Array> | undefined;
    const stalled = new Response(new ReadableStream<Uint8Array>({ start(c) { body = c; } }), { status: 429, headers: { "Retry-After": "8" } });
    const { client, t } = setup([stalled]);
    const pending = failureOf(client.prebook({ language: "en-US", shoppingId: "shop-9" }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    t.fire();
    body?.error(new Error("aborted"));
    expect(await pending).toMatchObject({ kind: "http", status: 429, retryAfterHeader: "8" });
  });

  it("refuses a dot-segment property id before any request", async () => {
    const { client, calls } = setup([json({})]);
    expect(await failureOf(client.openCart("..", { searchId: "s", offerId: "o" }, { language: "en-US" }))).toEqual({ kind: "config" });
    expect(calls).toHaveLength(0);
  });
});

describe("transport review round 3", () => {
  it("keeps a 404 or 422 status when the error body stalls, and salvages the context from a malformed error", async () => {
    for (const status of [404, 422]) {
      let body: ReadableStreamDefaultController<Uint8Array> | undefined;
      const stalled = new Response(new ReadableStream<Uint8Array>({ start(c) { body = c; } }), { status });
      const { client, t } = setup([stalled]);
      const pending = failureOf(client.setContact({ values: {} }, [], { language: "en-US", shoppingId: "shop-9" }));
      await new Promise((resolve) => setTimeout(resolve, 0));
      t.fire();
      body?.error(new Error("aborted"));
      expect(await pending).toMatchObject({ kind: "http", status });
    }
    const malformed = Response.json({ message: null, httpStatus: "x", context: { upstream_error: "OfferExpired" } }, { status: 400 });
    const { client } = setup([malformed]);
    expect(await failureOf(client.openCart("h", { searchId: "s", offerId: "o" }, { language: "en-US" }))).toMatchObject({
      kind: "http",
      status: 400,
      partnerError: { context: { upstream_error: "OfferExpired" } },
    });
  });
});

describe("booking calls", () => {
  const shopCtx: PartnerCallContext = { language: "en-US", currency: "USD", shoppingId: "shop-9", vertical: "hotel", correlationHint: "cid-1" };
  const headersOf = (c: FetchCall | undefined) => (c?.init.headers ?? {}) as Record<string, string>;
  const bookData = { booking_code: "NDX-1", status: "processing", transaction_id: "tx-1" };
  const bookingData = { code: "NDX-1", status: "success", currency_code: "USD", total_amount: 300 };

  it("posts book once to /shopping/book with the hotel vertical and the shopping id, and a 240 s timeout", async () => {
    const { client, calls, t, logs } = setup([json(bookData)]);
    expect(await client.book({ acceptTerms: true }, shopCtx)).toEqual({ bookingCode: "NDX-1", transactionId: "tx-1", replayed: false });
    expect(calls.map((c) => `${c.init.method} ${c.url}`)).toEqual(["POST https://partner.example.test/shopping/book"]);
    expect(headersOf(calls[0])["X-Shopping-Id"]).toBe("shop-9");
    expect(headersOf(calls[0])["X-Vertical"]).toBe("hotel");
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({ vertical: "hotel", accept_tnc: true });
    expect(calls[0]?.init.redirect).toBe("manual");
    expect(t.delays).toEqual([TIMEOUT_BOOK_MS]);
    expect(TIMEOUT_BOOK_MS).toBe(240_000);
    expect(logs.map((l) => l.route)).toEqual(["book"]);
  });

  it("leaves accept_tnc out unless the guest accepted", async () => {
    const { client, calls } = setup([json(bookData)]);
    await client.book({ acceptTerms: false }, shopCtx);
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({ vertical: "hotel" });
  });

  it("never retries book: not on a 502, a 503, a network drop or a timeout", async () => {
    for (const responses of [[errorBody(502), json(bookData)], [errorBody(503), json(bookData)], [new Error("reset"), json(bookData)]]) {
      const { client, calls } = setup(responses);
      await failureOf(client.book({ acceptTerms: true }, shopCtx));
      expect(calls).toHaveLength(1);
    }
    const hang = setup(["hang", json(bookData)]);
    const pending = failureOf(hang.client.book({ acceptTerms: true }, shopCtx));
    await new Promise((resolve) => setTimeout(resolve, 0));
    hang.t.fire();
    expect(await pending).toEqual({ kind: "timeout" });
    expect(hang.calls).toHaveLength(1);
  });

  it("keeps a 402 and a booking-bearing 502 as http failures with their context, for the error mapper", async () => {
    const insufficient = Response.json({ errorId: "BFF-PAY-INSUFFICIENT", httpStatus: 402, message: "partner words", correlationId: "corr-402" }, { status: 402 });
    expect(await failureOf(setup([insufficient]).client.book({ acceptTerms: true }, shopCtx))).toMatchObject({
      kind: "http",
      status: 402,
      partnerError: { errorId: "BFF-PAY-INSUFFICIENT" },
    });
    const refused = Response.json({ errorId: "BFF-UPSTREAM-0070", httpStatus: 502, context: { booking_code: "NDX-1", upstream_error: "BookingFailed" } }, { status: 502 });
    expect(await failureOf(setup([refused]).client.book({ acceptTerms: true }, shopCtx))).toMatchObject({
      kind: "http",
      status: 502,
      partnerError: { context: { booking_code: "NDX-1", upstream_error: "BookingFailed" } },
    });
  });

  it("fails the contract on a book reply with no usable reference, and refuses a book without a shopping id before any request", async () => {
    const { client, calls } = setup([json({ status: "processing" }), json({ booking_code: "bad code" })]);
    expect(await failureOf(client.book({ acceptTerms: true }, shopCtx))).toMatchObject({ kind: "contract", fieldPath: "booking_code" });
    expect(await failureOf(client.book({ acceptTerms: true }, shopCtx))).toMatchObject({ kind: "contract", fieldPath: "booking_code" });
    expect(await failureOf(client.book({ acceptTerms: true }, { language: "en-US" }))).toEqual({ kind: "config" });
    expect(calls).toHaveLength(2);
  });

  it("reads a booking by cart with GET /shopping/bookings and the shopping id, and no vertical", async () => {
    const { client, calls, t } = setup([json(bookingData)]);
    expect(await client.bookingByShopping(shopCtx)).toEqual({ code: "NDX-1", status: "success", total: { amount: 30000, currency: "USD" } });
    expect(calls.map((c) => `${c.init.method} ${c.url}`)).toEqual(["GET https://partner.example.test/shopping/bookings"]);
    expect(headersOf(calls[0])["X-Shopping-Id"]).toBe("shop-9");
    expect(headersOf(calls[0])["X-Vertical"]).toBeUndefined();
    expect(calls[0]?.init.body).toBeUndefined();
    expect(t.delays).toEqual([TIMEOUT_LONG_MS]);
  });

  it("answers null when the partner says no booking exists for the cart, and fails on any other 400", async () => {
    const notFound = () => Response.json({ errorId: "BFF-UPSTREAM-0070", httpStatus: 400, message: "traveldesk.booking: Booking not found" }, { status: 400 });
    expect(await setup([notFound()]).client.bookingByShopping(shopCtx)).toBeNull();
    const other = Response.json({ errorId: "BFF-VAL-0001", httpStatus: 400, message: "Bad request" }, { status: 400 });
    expect(await failureOf(setup([other]).client.bookingByShopping(shopCtx))).toMatchObject({ kind: "http", status: 400 });
    expect(await failureOf(setup([errorBody(404)]).client.bookingByShopping(shopCtx))).toMatchObject({ kind: "http", status: 404 });
    expect(await failureOf(setup([json({})]).client.bookingByShopping(shopCtx))).toMatchObject({ kind: "contract", fieldPath: "status" });
    expect(await failureOf(setup([json({})]).client.bookingByShopping({ language: "en-US" }))).toEqual({ kind: "config" });
  });

  it("reads a booking by reference with GET /bookings/{code}, without the shopping id", async () => {
    const { client, calls } = setup([json({ status: "failed", currency_code: "USD", total_amount: 300 })]);
    expect(await client.getBooking("NDX-1", shopCtx)).toEqual({ code: "NDX-1", status: "failed", total: { amount: 30000, currency: "USD" } });
    expect(calls.map((c) => `${c.init.method} ${c.url}`)).toEqual(["GET https://partner.example.test/bookings/NDX-1"]);
    expect(headersOf(calls[0])["X-Shopping-Id"]).toBeUndefined();
    expect(headersOf(calls[0])["X-Vertical"]).toBeUndefined();
  });

  it("encodes the reference in the path and refuses one that is not a reference, before any request", async () => {
    const { client, calls } = setup([json(bookingData)]);
    await client.getBooking("A/B?c", shopCtx);
    expect(calls[0]?.url).toBe("https://partner.example.test/bookings/A%2FB%3Fc");
    for (const code of ["..", ".", "", "a b", "x".repeat(65)]) expect(await failureOf(client.getBooking(code, shopCtx)), code).toEqual({ kind: "config" });
    expect(calls).toHaveLength(1);
  });

  it("retries a booking read once on a 502, and keeps a 404 for an unknown reference", async () => {
    const retried = setup([errorBody(502), json(bookingData)]);
    expect((await retried.client.getBooking("NDX-1", shopCtx)).status).toBe("success");
    expect(retried.calls).toHaveLength(2);
    expect(await failureOf(setup([errorBody(404)]).client.getBooking("NDX-1", shopCtx))).toMatchObject({ kind: "http", status: 404 });
  });
});
