import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createClock, createIdGenerator, createSleep } from "../../shared/testing/helpers";
import { FIXTURE_PAY_OFFER_PREFIX, PAYMENT_SCENARIOS, scenarioOfHint, type PaymentScenario } from "../payment/fixture-gateway";
import { BOOK_MESSAGES, mapBookFailure, mapPartnerFailure } from "./errors";
import {
  EMPTY_DESTINATION,
  EXPIRED_SEARCH_ID,
  FIXTURE_BOOKING_PREFIX,
  FIXTURE_CART_PREFIX,
  FIXTURE_ETAG,
  FIXTURE_NAMES,
  FIXTURE_SCENARIOS,
  RESERVED_DESTINATIONS,
  TRIALS_DESTINATION,
  TRIALS_HOTEL_ID,
  UNKNOWN_PROPERTY_ID,
  bundledFixtureLoader,
  createFixtureClient,
  roomsFor,
  scenarioOfBookingCode,
  scenarioOfOffer,
  scenarioOfShoppingId,
} from "./fixtures";
import { FieldsResponseSchema, type FieldDef } from "../../shared/schemas/stay";
import { PartnerBookSchema, PartnerBookingSchema, PartnerCartSchema, PartnerOptionsSchema, PartnerPrebookSchema, normalizeOptions } from "./shopping";
import {
  normalizeHotels,
  normalizeImages,
  normalizePlaces,
  normalizeProperty,
  normalizeRooms,
  normalizeSearchPage,
  toMinorUnits,
} from "./normalize";
import type { PartnerCallContext } from "./partner-client";
import {
  PartnerErrorObjectSchema,
  PartnerFailureError,
  PartnerHotelResultSchema,
  PartnerImagesDataSchema,
  PartnerPlacesDataSchema,
  PartnerPropertySchema,
  PartnerRoomsDataSchema,
  PartnerSearchDataSchema,
  type PartnerFailure,
  type PartnerSearchBody,
} from "./schemas";

// The trials rooms for the card scenarios the e2e suite walks; `paid` is the happy offer. `amount-mismatch` and
// `refund-fails` have no room: their offer ids (`nd-fixture-offer-pay-<name>`) would trip the 32-character key-shape
// guard on fixtures, and the worker tests cover both through the gateway.
const TRIALS_PAYMENT_SCENARIOS: readonly PaymentScenario[] = ["cancelled", "expired", "unpaid"];

const ctx: PartnerCallContext = { language: "en-US", currency: "USD" };
const body = (id: string): PartnerSearchBody => ({
  location_id: id,
  location_type: "place_id",
  check_in_date: "2026-12-10",
  check_out_date: "2026-12-13",
  rooms: [{ adults: 2 }],
});

function build() {
  const clock = createClock();
  const sleep = createSleep(clock);
  return { clock, sleep, client: createFixtureClient(bundledFixtureLoader, clock, sleep) };
}

async function failureOf(p: Promise<unknown>): Promise<PartnerFailure> {
  try {
    await p;
  } catch (e) {
    if (e instanceof PartnerFailureError) return e.failure;
    throw e;
  }
  throw new Error("expected a failure");
}

async function readAll(stream: ReadableStream<Uint8Array>, now: () => number) {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  const chunks: { at: number; text: string }[] = [];
  for (;;) {
    const r = await reader.read();
    if (r.done) break;
    chunks.push({ at: now(), text: decoder.decode(r.value) });
  }
  return chunks;
}

function dataOf(name: string): unknown {
  const v = bundledFixtureLoader(name) as { data: unknown };
  return v.data;
}

describe("fixture contract", () => {
  it("names every fixture <endpoint>.<case>.json in lowercase kebab-case", () => {
    for (const name of FIXTURE_NAMES) expect(name).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*\.[a-z0-9]+(-[a-z0-9]+)*\.json$/);
    for (const name of [
      "places.default.json",
      "places.bangkok.json",
      "places.kuala-lumpur.json",
      "places.london.json",
      "places.singapore.json",
      "search.complete.json",
      "search.empty.json",
      "search-stream.script.json",
      "property.default.json",
      "images.page-1.json",
      "rooms.refundable.json",
      "error.rate-limited.json",
      "error.upstream-failure.json",
    ]) {
      expect(FIXTURE_NAMES).toContain(name);
    }
  });

  it("parses every fixture with the partner schemas and reports file and field path on failure", () => {
    const checks: [string, { safeParse(v: unknown): { success: boolean; error?: { issues: { path: PropertyKey[] }[] } } }][] = [
      ["places.default.json", PartnerPlacesDataSchema],
      ["places.bangkok.json", PartnerPlacesDataSchema],
      ["places.kuala-lumpur.json", PartnerPlacesDataSchema],
      ["places.london.json", PartnerPlacesDataSchema],
      ["places.singapore.json", PartnerPlacesDataSchema],
      ["search.complete.json", PartnerSearchDataSchema],
      ["search.empty.json", PartnerSearchDataSchema],
      ["property.default.json", PartnerPropertySchema],
      ["images.page-1.json", PartnerImagesDataSchema],
      ["rooms.refundable.json", PartnerRoomsDataSchema],
    ];
    const problems: string[] = [];
    for (const [name, schema] of checks) {
      const r = schema.safeParse(dataOf(name));
      if (!r.success) problems.push(`${name}: ${r.error?.issues.map((i) => i.path.map(String).join(".")).join(", ")}`);
    }
    for (const name of ["error.rate-limited.json", "error.upstream-failure.json"]) {
      if (!PartnerErrorObjectSchema.safeParse(bundledFixtureLoader(name)).success) problems.push(name);
    }
    expect(problems).toEqual([]);
  });

  it("has the required inventory of invented data", () => {
    const search = PartnerSearchDataSchema.parse(dataOf("search.complete.json"));
    expect(normalizeHotels(search.results, { currency: "USD" })).toHaveLength(8);
    expect(PartnerSearchDataSchema.parse(dataOf("search.empty.json")).results).toHaveLength(0);

    const places = normalizePlaces(PartnerPlacesDataSchema.parse(dataOf("places.default.json")));
    expect(places.places.filter((p) => p.id !== EMPTY_DESTINATION).length).toBeGreaterThanOrEqual(3);
    expect(places.places.some((p) => p.id === EMPTY_DESTINATION)).toBe(true);

    const rooms = normalizeRooms(PartnerRoomsDataSchema.parse(dataOf("rooms.refundable.json")), "USD");
    expect(rooms.offers).toHaveLength(3);
    expect(rooms.offers.some((o) => !o.refundable)).toBe(true);

    const script = bundledFixtureLoader("search-stream.script.json") as { data: { frames: unknown[] } };
    expect(script.data.frames.length).toBeGreaterThanOrEqual(4);
  });

  it("matches the stored snapshots of normalized output", () => {
    const search = PartnerSearchDataSchema.parse(dataOf("search.complete.json"));
    expect(normalizeSearchPage(search, { currency: "USD" })).toMatchSnapshot("search.complete");
    expect(normalizeProperty(PartnerPropertySchema.parse(dataOf("property.default.json")))).toMatchSnapshot("property.default");
    expect(normalizeImages(PartnerImagesDataSchema.parse(dataOf("images.page-1.json")), 20)).toMatchSnapshot("images.page-1");
    expect(normalizeRooms(PartnerRoomsDataSchema.parse(dataOf("rooms.refundable.json")), "USD")).toMatchSnapshot("rooms.refundable");
  });

  it("holds no key-shaped strings, bearer tokens or real-looking hosts", () => {
    for (const name of FIXTURE_NAMES) {
      const text = JSON.stringify(bundledFixtureLoader(name));
      expect(text, name).not.toMatch(/[A-Za-z0-9_-]{32,}/);
      expect(text, name).not.toMatch(/bearer\s/i);
      expect(text, name).not.toMatch(/api[_-]?key/i);
      for (const url of text.match(/https?:\/\/[^"/]+/g) ?? []) expect(url, name).toBe("https://img.example.test");
    }
  });
});

describe("fixture client", () => {
  it("maps reserved destinations to the same codes as the live path", async () => {
    const { client } = build();
    const limited = await failureOf(client.search(body(RESERVED_DESTINATIONS.rateLimited), ctx));
    const live429 = mapPartnerFailure({ kind: "http", status: 429, retryAfterHeader: "8" }, createIdGenerator());
    const fixture429 = mapPartnerFailure(limited, createIdGenerator());
    expect(fixture429.status).toBe(live429.status);
    expect(fixture429.body.error.code).toBe("rate_limited");
    expect(fixture429.body.error.retryAfter).toBe(8);

    const down = await failureOf(client.search(body(RESERVED_DESTINATIONS.upstreamFailure), ctx));
    const live500 = mapPartnerFailure({ kind: "http", status: 500 }, createIdGenerator());
    expect(mapPartnerFailure(down, createIdGenerator()).body.error.code).toBe(live500.body.error.code);
    await expect(failureOf(client.searchStream(body(RESERVED_DESTINATIONS.rateLimited), ctx))).resolves.toMatchObject({ kind: "http", status: 429 });
  });

  it("serves a non-error fixture for any other destination", async () => {
    const { client } = build();
    for (const id of ["BRB", "SLM", "anything-else"]) {
      const page = await client.search(body(id), ctx);
      expect(page.results).toHaveLength(8);
    }
    expect((await client.search(body(EMPTY_DESTINATION), ctx)).results).toHaveLength(0);
  });

  it("maps a missing fixture to internal without any network call", async () => {
    const clock = createClock();
    const client = createFixtureClient(() => undefined, clock, createSleep(clock));
    const failure = await failureOf(client.search(body("BRB"), ctx));
    expect(failure).toEqual({ kind: "fixture_missing", name: "search.complete.json" });
    expect(mapPartnerFailure(failure, createIdGenerator()).body.error.code).toBe("internal");
  });

  it("serves property, images and rooms, with 304, unknown ids, empty extra pages and expired searches", async () => {
    const { client } = build();
    const first = await client.property("nd-h-1001", ctx);
    expect(first).toMatchObject({ notModified: false, etag: FIXTURE_ETAG });
    expect(await client.property("nd-h-1001", ctx, FIXTURE_ETAG)).toEqual({ notModified: true, etag: FIXTURE_ETAG });
    expect(await failureOf(client.property(UNKNOWN_PROPERTY_ID, ctx))).toMatchObject({ kind: "http", status: 404 });
    expect((await client.images("nd-h-1001", 1, 20, ctx)).images).toHaveLength(6);
    expect((await client.images("nd-h-1001", 2, 20, ctx)).images).toHaveLength(0);
    expect((await client.rooms("nd-search-0001", "nd-h-1001", ctx)).data).toHaveLength(3);
    const expired = await failureOf(client.rooms(EXPIRED_SEARCH_ID, "nd-h-1001", ctx));
    expect(mapPartnerFailure(expired, createIdGenerator()).body.error.code).toBe("search_expired");
  });

  it("replays the stream script 400 ms apart on the injected clock", async () => {
    const { client, clock, sleep } = build();
    const start = clock.now();
    const stream = await client.searchStream(body("BRB"), ctx);
    const chunks = await readAll(stream.body, clock.now);
    expect(chunks.length).toBeGreaterThanOrEqual(4);
    chunks.forEach((c, i) => {
      expect(Math.abs(c.at - start - i * 400)).toBeLessThanOrEqual(50);
    });
    expect(sleep.calls.every((ms) => ms === 400)).toBe(true);
    expect(chunks[0]?.text).toContain("event: meta");
    expect(chunks.at(-1)?.text).toContain("event: done");
  });
});

describe("per-hotel fixtures", () => {
  const clock = createClock();
  const client = createFixtureClient(bundledFixtureLoader, clock, createSleep(clock));
  const hotels = PartnerSearchDataSchema.parse((searchFixture() as { data: unknown }).data).results.map((r) => PartnerHotelResultSchema.parse(r));

  function searchFixture(): unknown {
    return bundledFixtureLoader("search.complete.json");
  }

  it("gives every hotel its own content, image paths and offer ids, and a first offer that costs what the search said", async () => {
    const offerIds = new Set<string>();
    const imageUrls = new Set<string>();
    for (const hotel of hotels) {
      const content = await client.property(hotel.id, ctx);
      if (content.notModified) throw new Error("unexpected 304");
      expect(normalizeProperty(content.property)).toMatchObject({ id: hotel.id, name: hotel.name, stars: hotel.star ?? null });

      const rooms = normalizeRooms(await client.rooms("nd-search-0001", hotel.id, ctx), "USD");
      const search = normalizeHotels([hotel], { currency: "USD" })[0];
      expect(rooms.offers[0]?.total).toEqual(search?.total);
      expect(rooms.offers[0]?.refundable).toBe(true);
      expect(rooms.offers.some((o) => !o.refundable)).toBe(true);
      for (const o of rooms.offers) offerIds.add(o.id);

      const images = normalizeImages(await client.images(hotel.id, 1, 20, ctx), 20);
      for (const img of images.images) imageUrls.add(img.urls.lg ?? "");
    }
    expect(hotels.length).toBe(8);
    expect(offerIds.size).toBe(hotels.length * 3);
    expect(imageUrls.size).toBe(hotels.length * 6);
  });
});


describe("properties", () => {
  // Feature: partner-proxy, Property 26: fixture offers keep their ratios and the first offer matches the search total
  const template = PartnerRoomsDataSchema.parse((bundledFixtureLoader("rooms.refundable.json") as { data: unknown }).data);
  const base = PartnerHotelResultSchema.parse(PartnerSearchDataSchema.parse((bundledFixtureLoader("search.complete.json") as { data: unknown }).data).results[0]);
  const offers = template.data.map((o) => o as { price_info: { total_amount: number; tax_amount?: number }; cancellations?: { amount: number }[] });
  const cents = (amount: number) => toMinorUnits(amount, "USD");
  const firstCents = cents(offers[0]?.price_info.total_amount ?? 1);
  // Exact oracle in integer cents: the scaled amount is the nearest cent to before * total / first, with a
  // tie of exactly half a cent rounded up, i.e. -1/2 < scaled - exact <= 1/2 (times 2 * first, no division).
  const expectScaled = (scaledAmount: number, beforeAmount: number, totalCents: number) => {
    const twiceError = 2 * (cents(scaledAmount) * firstCents - cents(beforeAmount) * totalCents);
    expect(twiceError).toBeGreaterThan(-firstCents);
    expect(twiceError).toBeLessThanOrEqual(firstCents);
  };
  const checkTotal = (total: number) => {
    const totalCents = cents(total);
    const out = roomsFor(template, { ...base, price_info: { total_amount: total } });
    const scaled = out.data as typeof offers;
    expect(scaled[0]?.price_info.total_amount).toBe(total);
    scaled.forEach((offer, i) => {
      const before = offers[i];
      if (!before) throw new Error("offer count changed");
      if (i > 0) expectScaled(offer.price_info.total_amount, before.price_info.total_amount, totalCents);
      if (typeof before.price_info.tax_amount === "number") expectScaled(offer.price_info.tax_amount ?? Number.NaN, before.price_info.tax_amount, totalCents);
      for (const [j, step] of (offer.cancellations ?? []).entries()) {
        expect(step.amount).toBeGreaterThanOrEqual(0);
        expect(step.amount).toBeLessThanOrEqual(offer.price_info.total_amount);
        expectScaled(step.amount, before.cancellations?.[j]?.amount ?? 0, totalCents);
      }
    });
  };
  const totals = fc.integer({ min: 1, max: 5_000_000 }).map((n) => n / 100);

  // Feature: partner-proxy, Property 26: fixture offers keep their ratios and the first offer matches the search total
  it("P03.26 for any search total, the first offer equals it and every other amount keeps its ratio within half a cent", () => {
    fc.assert(fc.property(totals, checkTotal), { numRuns: 100 });
  });

  // Regression: these seeds once failed P03.26 on a total that scales to exactly half a cent (429 of 486).
  it.each([-1827988378, 901926348, 501092958, 1836017597])("P03.26 regression: seed %i passes", (seed) => {
    fc.assert(fc.property(totals, checkTotal), { numRuns: 100, seed });
  });

  it("P03.26 regression: a sub-cent, a negative or a very large search total keeps the exact ratio", () => {
    const third = (total: number) => (roomsFor(template, { ...base, price_info: { total_amount: total } }).data as typeof offers)[2]?.price_info.total_amount;
    expect(third(10.526)).toBe(9.29); // 429 * 10.526 / 486 = 9.2915, not 429 * 10.53 / 486 = 9.295
    expect(third(-0.01)).toBe(-0.01); // -0.0088 rounds half away from zero to -0.01
    expect(third(2_000_000_000)).toBe(1_765_432_098.77); // 429 * 2e9 / 486, past the safe integer product
  });

  // 10.53 and 34.83 are ties that float scaling in major units rounded down; 20.25 does the same to a tax.
  it("P03.26 regression: float noise no longer decides a half-cent tie", () => {
    checkTotal(20.25);
  });

  it.each([5593.05, 13950.63, 21665.07, 20900.43, 10.53, 34.83])("P03.26 regression: a half-cent tie at total %s rounds up", (total) => {
    checkTotal(total);
    const third = (roomsFor(template, { ...base, price_info: { total_amount: total } }).data as typeof offers)[2];
    const exactTwice = (2 * cents(429) * cents(total)) / firstCents;
    expect(Number.isInteger(exactTwice) && exactTwice % 2 === 1).toBe(true);
    expect(cents(third?.price_info.total_amount ?? 0)).toBe((exactTwice + 1) / 2);
  });
});
describe("shopping fixtures", () => {
  const shopCtx = (scenario: string): PartnerCallContext => ({ ...ctx, shoppingId: `${FIXTURE_CART_PREFIX}${scenario}` });
  const fields: FieldDef[] = [];

  it("passes the live shopping schemas", () => {
    const problems: string[] = [];
    const check = (name: string, schema: { safeParse(v: unknown): { success: boolean } }) => {
      if (!schema.safeParse(dataOf(name)).success) problems.push(name);
    };
    check("shopping-cart.held.json", PartnerCartSchema);
    check("shopping-cart.price-changed.json", PartnerCartSchema);
    check("options.travelers.json", PartnerOptionsSchema);
    check("options.booking-contacts.json", PartnerOptionsSchema);
    // A save answers an envelope; its body is not read.
    for (const name of ["shopping-travelers.saved.json", "shopping-contact.saved.json"]) {
      const raw = bundledFixtureLoader(name);
      if (typeof raw !== "object" || raw === null || !("data" in raw)) problems.push(name);
    }
    for (const name of ["shopping-prebook.confirmed.json", "shopping-prebook.price-up.json", "shopping-prebook.price-down.json", "shopping-prebook.error-items.json"]) {
      check(name, PartnerPrebookSchema);
    }
    check("search.trials.json", PartnerSearchDataSchema);
    check("rooms.trials.json", PartnerRoomsDataSchema);
    if (!PartnerErrorObjectSchema.safeParse(bundledFixtureLoader("shopping-contact.rejected.json")).success) problems.push("shopping-contact.rejected.json");
    expect(problems).toEqual([]);
    for (const group of ["options.travelers.json", "options.booking-contacts.json"]) {
      const scope = group === "options.travelers.json" ? "traveler" : "contact";
      const normalized = normalizeOptions(PartnerOptionsSchema.parse(dataOf(group)).result, scope);
      expect(FieldsResponseSchema.safeParse({ fields: normalized }).success, group).toBe(true);
    }
  });

  it("lists the trials hotel only for its reserved destination, with one offer per scenario", async () => {
    const { client } = build();
    expect((await client.search(body(TRIALS_DESTINATION), ctx)).results).toHaveLength(1);
    expect(((await client.search(body("BRB"), ctx)).results as { id: string }[]).some((h) => h.id === TRIALS_HOTEL_ID)).toBe(false);
    expect((await client.places("trials", ctx)).places.map((p) => p.id)).toContain(TRIALS_DESTINATION);
    expect((await client.places("brin", ctx)).places.map((p) => p.id)).not.toContain(TRIALS_DESTINATION);
    const stream = await client.searchStream(body(TRIALS_DESTINATION), ctx);
    const text = (await readAll(stream.body, () => 0)).map((c) => c.text).join("");
    expect(text).toContain(TRIALS_HOTEL_ID);
    const rooms = normalizeRooms(await client.rooms("nd-search-trials", TRIALS_HOTEL_ID, ctx), "USD");
    expect(rooms.offers.map((o) => o.id)).toEqual([
      "nd-trials-offer-1",
      ...FIXTURE_SCENARIOS.map((s) => `nd-fixture-offer-${s}`),
      ...TRIALS_PAYMENT_SCENARIOS.map((s) => `${FIXTURE_PAY_OFFER_PREFIX}${s}`),
    ]);
    expect(rooms.offers.every((o) => o.refundable && o.total.amount === 30000)).toBe(true);
    const property = await client.property(TRIALS_HOTEL_ID, ctx);
    expect(property.notModified ? null : property.property.name).toBe("The Trial Rooms");
  });

  it("matches the stored snapshots of the new normalized output", () => {
    expect(normalizeRooms(PartnerRoomsDataSchema.parse(dataOf("rooms.trials.json")), "USD")).toMatchSnapshot("rooms.trials");
    expect(normalizeOptions(PartnerOptionsSchema.parse(dataOf("options.travelers.json")).result, "traveler").map((f) => ({ ...f, options: f.options?.length }))).toMatchSnapshot("options.travelers");
  });

  it("holds at the quoted price for 20 minutes, written as staging writes it, on the injected clock and carries the scenario in the shopping id", async () => {
    const { client, clock } = build();
    const offerId = (await client.rooms("nd-search-0001", "nd-h-1002", ctx)).data.map((o) => (o as { id: string }).id)[1] ?? "";
    const quoted = normalizeRooms(await client.rooms("nd-search-0001", "nd-h-1002", ctx), "EUR").offers[1]?.total;
    const cart = await client.openCart("nd-h-1002", { searchId: "nd-search-0001", offerId }, { ...ctx, currency: "EUR" });
    expect(cart).toEqual({ shoppingId: `${FIXTURE_CART_PREFIX}happy`, total: quoted, previousTotal: quoted, priceChanged: false, expiresAt: new Date(clock.now() + 20 * 60_000).toISOString().replace(/\.(\d{3})Z$/, ".$1000+00:00") });
    const changed = await client.openCart(TRIALS_HOTEL_ID, { searchId: "nd-search-trials", offerId: "nd-fixture-offer-cart-price" }, ctx);
    expect(changed).toMatchObject({ shoppingId: `${FIXTURE_CART_PREFIX}cart-price`, total: { amount: 32400, currency: "USD" }, previousTotal: { amount: 30000, currency: "USD" }, priceChanged: true });
    expect(scenarioOfOffer("nd-fixture-offer-nope")).toBe("happy");
    expect(scenarioOfShoppingId("someone-else")).toBe("happy");
  });

  it("reaches every scenario", async () => {
    const { client } = build();
    const live = (f: PartnerFailure) => mapPartnerFailure(f, createIdGenerator());
    expect(live(await failureOf(client.openCart(TRIALS_HOTEL_ID, { searchId: "s", offerId: "nd-fixture-offer-cart-fails" }, ctx))).status).toBe(502);
    expect(await client.prebook(shopCtx("prebook-up"))).toEqual({ errorItemCount: 0, total: { amount: 32400, currency: "USD" } });
    expect(await client.prebook(shopCtx("prebook-down"))).toEqual({ errorItemCount: 0, total: { amount: 27600, currency: "USD" } });
    expect(await client.prebook(shopCtx("happy"))).toEqual({ errorItemCount: 0, total: null });
    expect((await client.prebook(shopCtx("slips"))).errorItemCount).toBe(1);
    expect(await failureOf(client.prebook(shopCtx("quiet")))).toEqual({ kind: "timeout" });
    expect(live(await failureOf(client.prebook(shopCtx("busy"))))).toMatchObject({ status: 429, body: { error: { retryAfter: 8 } } });
    expect(await failureOf(client.setContact({ values: {} }, fields, shopCtx("rejected")))).toMatchObject({ kind: "http", status: 422, partnerError: { context: { field: "postcode" } } });
    await client.setContact({ values: {} }, fields, shopCtx("happy"));
    await client.setTravelers([], fields, shopCtx("rejected"));
    for (const call of [
      client.shoppingOptions("travelers", shopCtx("gone")),
      client.setTravelers([], fields, shopCtx("gone")),
      client.setContact({ values: {} }, fields, shopCtx("gone")),
      client.prebook(shopCtx("gone")),
    ]) {
      expect(await failureOf(call)).toMatchObject({ kind: "http", status: 404 });
    }
    expect((await client.shoppingOptions("booking-contacts", shopCtx("happy"))).map((f) => f.key)).toEqual(["title", "first_name", "last_name", "email", "phone", "country_code", "address", "city", "postcode"]);
    expect(await failureOf(client.prebook(ctx))).toEqual({ kind: "config" });
  });
});

describe("trials hotel boundaries", () => {
  it("serves the trials offers only to the trials search, and the trials place only to a query for it", async () => {
    const { client } = build();
    const ids = (await client.rooms("nd-search-0001", TRIALS_HOTEL_ID, ctx)).data.map((o) => (o as { id: string }).id);
    expect(ids.some((id) => id.startsWith("nd-fixture-offer-"))).toBe(false);
    for (const q of ["industrial", "trialsome", "Brindle"]) expect((await client.places(q, ctx)).places.map((p) => p.id)).not.toContain(TRIALS_DESTINATION);
    for (const q of ["trial", "The Trials", "TRIALS"]) expect((await client.places(q, ctx)).places.map((p) => p.id)).toContain(TRIALS_DESTINATION);
  });
});

describe("trials hotel round 2", () => {
  it("has no offers for the trials hotel under any other search, and fails a cart for an expired search", async () => {
    const { client } = build();
    expect((await client.rooms("nd-search-0001", TRIALS_HOTEL_ID, ctx)).data).toEqual([]);
    expect(await failureOf(client.openCart("nd-h-1001", { searchId: EXPIRED_SEARCH_ID, offerId: "nd-offer-1-1001" }, ctx))).toMatchObject({ kind: "http", status: 410 });
  });
});

describe("booking fixtures", () => {
  const shopCtx = (scenario: string): PartnerCallContext => ({ ...ctx, shoppingId: `${FIXTURE_CART_PREFIX}${scenario}` });
  const live = (f: PartnerFailure) => mapBookFailure(f, createIdGenerator());
  const code = (scenario: string) => `${FIXTURE_BOOKING_PREFIX}${scenario}`;

  it("passes the live booking schemas, and the error fixtures parse as partner errors", () => {
    expect(PartnerBookSchema.safeParse(dataOf("shopping-book.processing.json")).success).toBe(true);
    for (const name of ["bookings.success.json", "bookings.processing.json", "bookings.failed.json", "shopping-bookings.found.json"]) {
      expect(PartnerBookingSchema.safeParse(dataOf(name)).success, name).toBe(true);
    }
    for (const name of ["shopping-book.insufficient.json", "shopping-bookings.not-found.json"]) {
      expect(PartnerErrorObjectSchema.safeParse(bundledFixtureLoader(name)).success, name).toBe(true);
    }
    expect(FIXTURE_NAMES).toEqual(
      expect.arrayContaining([
        "shopping-book.processing.json",
        "shopping-book.insufficient.json",
        "bookings.success.json",
        "bookings.processing.json",
        "bookings.failed.json",
        "shopping-bookings.found.json",
        "shopping-bookings.not-found.json",
      ]),
    );
  });

  it("books a happy cart as processing under a reference that carries its scenario, and reads it as done", async () => {
    const { client } = build();
    const booked = await client.book({ acceptTerms: true }, shopCtx("happy"));
    expect(booked).toEqual({ bookingCode: code("happy"), transactionId: "nd-fixture-tx-0001", replayed: false });
    expect(await client.getBooking(booked.bookingCode, ctx)).toEqual({ code: code("happy"), status: "success", total: { amount: 30000, currency: "USD" } });
    expect(await client.bookingByShopping(shopCtx("happy"))).toEqual({ code: code("happy"), status: "success", total: { amount: 30000, currency: "USD" } });
    // A reference the fixture did not issue reads as the happy booking.
    expect((await client.getBooking("someone-else", ctx)).status).toBe("success");
    expect(scenarioOfBookingCode("someone-else")).toBe("happy");
    expect(scenarioOfBookingCode(code("book-failed"))).toBe("book-failed");
    expect(scenarioOfBookingCode(`${FIXTURE_BOOKING_PREFIX}nope`)).toBe("happy");
  });

  it("reads the booking in the stay currency", async () => {
    const { client } = build();
    expect((await client.getBooking(code("happy"), { ...ctx, currency: "EUR" })).total).toEqual({ amount: 30000, currency: "EUR" });
    expect((await client.bookingByShopping({ ...shopCtx("happy"), currency: "EUR" }))?.total).toEqual({ amount: 30000, currency: "EUR" });
  });

  it("reaches every booking scenario", async () => {
    const { client } = build();
    // balance-short: 402, mapped to partner_unavailable with the nothing-charged message, and no balance figure.
    const short = await failureOf(client.book({ acceptTerms: true }, shopCtx("balance-short")));
    expect(short).toMatchObject({ kind: "http", status: 402, partnerError: { errorId: "BFF-PAY-INSUFFICIENT" } });
    const mapped = live(short);
    expect(mapped).toMatchObject({ status: 502, body: { error: { code: "partner_unavailable", message: BOOK_MESSAGES.insufficient } } });
    expect(JSON.stringify(mapped)).not.toMatch(/\b120\b|payable|"available"|balance/i);
    // book-failed and book-pending: accepted, then the booking reads failed, or processing for ever.
    expect((await client.book({ acceptTerms: true }, shopCtx("book-failed"))).bookingCode).toBe(code("book-failed"));
    expect((await client.getBooking(code("book-failed"), ctx)).status).toBe("failed");
    expect((await client.bookingByShopping(shopCtx("book-failed")))?.status).toBe("failed");
    expect((await client.book({ acceptTerms: true }, shopCtx("book-pending"))).bookingCode).toBe(code("book-pending"));
    expect((await client.getBooking(code("book-pending"), ctx)).status).toBe("processing");
    expect((await client.bookingByShopping(shopCtx("book-pending")))?.status).toBe("processing");
    // book-quiet and book-unplaced: book times out at once; the cart's booking exists, or does not.
    for (const scenario of ["book-quiet", "book-unplaced"]) {
      expect(await failureOf(client.book({ acceptTerms: true }, shopCtx(scenario))), scenario).toEqual({ kind: "timeout" });
    }
    expect((await client.bookingByShopping(shopCtx("book-quiet")))?.status).toBe("success");
    expect(await client.bookingByShopping(shopCtx("book-unplaced"))).toBeNull();
    // gone: the cart vanished, so book answers 404; a missing shopping id is a programming error.
    expect(await failureOf(client.book({ acceptTerms: true }, shopCtx("gone")))).toMatchObject({ kind: "http", status: 404 });
    expect(await failureOf(client.book({ acceptTerms: true }, ctx))).toEqual({ kind: "config" });
    expect(await failureOf(client.bookingByShopping(ctx))).toEqual({ kind: "config" });
  });

  it("offers the booking scenarios as trials rooms, and holds a cart that carries each scenario", async () => {
    const { client } = build();
    for (const scenario of ["balance-short", "book-failed", "book-pending", "book-quiet", "book-unplaced"]) {
      expect(FIXTURE_SCENARIOS).toContain(scenario);
      const cart = await client.openCart(TRIALS_HOTEL_ID, { searchId: "nd-search-trials", offerId: `nd-fixture-offer-${scenario}` }, ctx);
      expect(cart.shoppingId, scenario).toBe(`${FIXTURE_CART_PREFIX}${scenario}`);
      expect(scenarioOfShoppingId(cart.shoppingId)).toBe(scenario);
      // The rest of the flow is the happy path.
      expect(await client.prebook(shopCtx(scenario))).toEqual({ errorItemCount: 0, total: null });
    }
  });

  // Task 3.4: the card scenarios are payment gateway scenarios (worker/payment/fixture-gateway.ts), not partner ones. The
  // partner side of their offers is the happy path, and the gateway reads its scenario from the offer id.
  it("offers the card scenarios as trials rooms that the partner treats as the happy path and the gateway reads by offer id", async () => {
    const { client } = build();
    for (const scenario of TRIALS_PAYMENT_SCENARIOS) {
      const offerId = `${FIXTURE_PAY_OFFER_PREFIX}${scenario}`;
      expect(PAYMENT_SCENARIOS).toContain(scenario);
      expect(scenarioOfHint(offerId)).toBe(scenario);
      expect(scenarioOfOffer(offerId), scenario).toBe("happy");
      const cart = await client.openCart(TRIALS_HOTEL_ID, { searchId: "nd-search-trials", offerId }, ctx);
      expect(cart.shoppingId, scenario).toBe(`${FIXTURE_CART_PREFIX}happy`);
      expect(cart.total, scenario).toEqual({ amount: 30000, currency: "USD" });
    }
  });
});
