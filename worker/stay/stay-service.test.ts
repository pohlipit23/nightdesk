import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Money } from "../../shared/schemas/search";
import {
  EXPIRABLE_STATES,
  StayViewSchema,
  type Contact,
  type CreateStayRequest,
  type FieldDef,
  type StayRoom,
  type StayState,
  type StayView,
  type Traveler,
} from "../../shared/schemas/stay";
import { MAX_ROOMS } from "../../shared/search-request-rules";
import { MESSAGES, expectedTravelers, leadIndex, offerFitsSearch } from "../../shared/stay-rules";
import { createClock, createIdGenerator, createSleep, type TestClock } from "../../shared/testing/helpers";
import { SAMPLE_STAY_ID, sampleOffer } from "../../shared/testing/stay-view";
import type { LogEntry } from "../partner/errors";
import { EXPIRED_SEARCH_ID, TRIALS_HOTEL_ID, bundledFixtureLoader, createFixtureClient } from "../partner/fixtures";
import type { PartnerClient } from "../partner/partner-client";
import { PartnerFailureError, type PartnerFailure } from "../partner/schemas";
import type { CreateStayCommand, StayResult } from "./api";
import { createSerial } from "./serial";
import {
  HOLD_DEFAULT_MS,
  HOLD_MAX_MS,
  HOLD_MIN_MS,
  PARTNER_REJECTED_MESSAGE,
  PURGE_AFTER_MS,
  REGISTRY_RETRY_MS,
  CART_GRACE_MS,
  clampHoldExpiry,
  createStayService,
  type StayDeps,
  type TransitionLog,
} from "./stay-service";
import { createMemoryStore, type StayRecord } from "./store";
import { OWNER, T0, sampleRecord } from "./test-support";

const SHOPPING = ["openCart", "shoppingOptions", "setTravelers", "setContact", "prebook"] as const;
type ShoppingMethod = (typeof SHOPPING)[number];
type Method = ShoppingMethod | "rooms" | "property";
const usd = (amount: number): Money => ({ amount, currency: "USD" });

async function sha256(text: string): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join("");
}

function fail(failure: PartnerFailure): never {
  throw new PartnerFailureError(failure);
}

type Overrides = Partial<Pick<PartnerClient, Method>>;

// A recording partner over the fixture client: every shopping and rooms call is counted, any can be replaced.
function recordingPartner(clock: TestClock, over: Overrides = {}) {
  const inner = createFixtureClient(bundledFixtureLoader, clock, createSleep(clock));
  const calls: Method[] = [];
  const pick = <K extends Method>(name: K): PartnerClient[K] => {
    const impl = (over[name] ?? inner[name].bind(inner)) as (...args: unknown[]) => unknown;
    return ((...args: unknown[]) => {
      calls.push(name);
      return impl(...args);
    }) as PartnerClient[K];
  };
  const partner: PartnerClient = {
    ...inner,
    rooms: pick("rooms"),
    property: pick("property"),
    openCart: pick("openCart"),
    shoppingOptions: pick("shoppingOptions"),
    setTravelers: pick("setTravelers"),
    setContact: pick("setContact"),
    prebook: pick("prebook"),
  };
  return { partner, calls, count: (m: Method) => calls.filter((c) => c === m).length };
}

function setup(options: { over?: Overrides; initial?: StayRecord; deps?: Partial<StayDeps>; clock?: TestClock } = {}) {
  const clock = options.clock ?? createClock(T0);
  const store = createMemoryStore(options.initial ?? null);
  const { partner, calls, count } = recordingPartner(clock, options.over);
  const logs: TransitionLog[] = [];
  const partnerLogs: LogEntry[] = [];
  const alarms: number[] = [];
  const registry = { setExpiry: [] as number[], close: 0 };
  const service = createStayService({
    store,
    partner,
    now: () => clock.now(),
    genId: createIdGenerator("gen"),
    digest: sha256,
    scheduleAlarm: (at) => {
      alarms.push(at);
    },
    log: (e) => logs.push(e),
    partnerLog: (e) => partnerLogs.push(e),
    registry: {
      setExpiry: async (_id, _owner, expiresAt) => {
        registry.setExpiry.push(expiresAt);
        return true;
      },
      close: async () => {
        registry.close += 1;
      },
    },
    readHotel: async () => ({ name: "The Trial Rooms", dueAtHotel: ["Resort fee"] }),
    ...options.deps,
  });
  return { clock, store, service, calls, count, logs, partnerLogs, alarms, registry };
}

type Harness = ReturnType<typeof setup>;

function request(offerId = "nd-trials-offer-1", rooms: StayRoom[] = [{ adults: 2, children: [] }]): CreateStayRequest {
  return {
    propertyId: TRIALS_HOTEL_ID,
    searchId: "nd-search-trials.c2lnbmF0dXJl",
    offerId,
    search: { checkIn: "2026-12-10", checkOut: "2026-12-13", rooms, currency: "USD" },
  };
}

function command(req: CreateStayRequest = request(), owner = OWNER): CreateStayCommand {
  return { stayId: SAMPLE_STAY_ID, ownerDigest: owner, partnerSearchId: "nd-search-trials", request: req, correlationId: "cid-create" };
}

// Only the lead guest carries values, and only title and names; the contact takes title, names and email
// (amended 2026-11-21, owner UAT).
const TRAVELERS: Traveler[] = [
  { room: 1, type: "adult", values: { title: "Ms", first_name: "Ada", last_name: "Lantern" } },
  { room: 1, type: "adult", values: {} },
];
const CONTACT: Contact = {
  values: {
    title: "Ms",
    first_name: "Ada",
    last_name: "Lantern",
    email: "ada@example.test",
  },
};
// The same party with another lead family name: a different, still valid save.
const leadNamed = (lastName: string): Traveler[] =>
  TRAVELERS.map((t, i) => (i === 0 ? { ...t, values: { ...t.values, last_name: lastName } } : t));

function view(result: StayResult): StayView {
  if (!result.ok) throw new Error(`expected success, got ${result.status} ${result.error.code}`);
  expect(StayViewSchema.safeParse(result.data).success).toBe(true);
  return result.data;
}

function failure<T>(result: StayResult<T>) {
  if (result.ok) throw new Error("expected a failure");
  return result;
}

async function walk(h: Harness, offerId: string, until: "held" | "travelers" | "contact" | "prebook"): Promise<StayResult> {
  const created = await h.service.create(command(request(offerId)));
  if (until === "held") return created;
  await h.service.fields(OWNER, "cid-fields");
  const travelers = await h.service.saveTravelers(OWNER, { travelers: TRAVELERS }, "cid-t");
  if (until === "travelers") return travelers;
  const contact = await h.service.saveContact(OWNER, CONTACT, "cid-c");
  if (until === "contact") return contact;
  return h.service.prebook(OWNER, "cid-p");
}

describe("happy path", () => {
  it("creates, holds, takes fields, travelers and contact, and prebooks to ready_for_payment", async () => {
    const h = setup();
    const created = await h.service.create(command());
    expect(created).toMatchObject({ ok: true, status: 201, fixture: true });
    const v = view(created);
    expect(v).toMatchObject({ state: "held", hotel: { id: TRIALS_HOTEL_ID, name: "The Trial Rooms" }, total: usd(30000), dueAtHotel: ["Resort fee"] });
    expect(v.search).toMatchObject({ nights: 3, searchId: request().searchId, currency: "USD" });
    expect(Date.parse(v.expiresAt)).toBe(T0 + 20 * 60_000);
    // Counted for the longest a hold can last before the cart, then shortened to the real expiry.
    expect(h.registry.setExpiry).toEqual([T0 + CART_GRACE_MS + HOLD_MAX_MS, T0 + 20 * 60_000]);
    expect(h.alarms.at(-1)).toBe(T0 + 20 * 60_000);

    const fields = await h.service.fields(OWNER, "cid-f");
    if (!fields.ok) throw new Error("fields failed");
    expect(fields.data.filter((f) => f.scope === "traveler").map((f) => f.key)).toEqual(["title", "birthday", "first_name", "last_name", "nationality", "loyalty_ref"]);
    expect(fields.data.find((f) => f.key === "loyalty_ref")).toMatchObject({ label: "Lantern club number", type: "text" });
    // As on staging: the partner flags every contact detail but the phone as mandatory for hotels. The flags are
    // advisory and not enforced: Night Desk asks for title, names and email only (amended 2026-11-21, owner UAT).
    expect(fields.data.filter((f) => f.scope === "contact" && f.required).map((f) => f.key)).toEqual(["title", "first_name", "last_name", "email", "country_code", "address", "city", "postcode"]);

    expect(view(await h.service.saveTravelers(OWNER, { travelers: TRAVELERS }, "cid-t")).state).toBe("travelers_saved");
    expect(view(await h.service.saveContact(OWNER, CONTACT, "cid-c")).state).toBe("contact_saved");
    const ready = view(await h.service.prebook(OWNER, "cid-p"));
    expect(ready).toMatchObject({ state: "ready_for_payment", total: usd(30000), acknowledgedTotal: usd(30000) });
    expect(ready.travelers?.[0]?.values.first_name).toBe("Ada");
    expect(ready.travelers?.[1]?.values).toEqual({});
    expect(ready.contact?.values.email).toBe("ada@example.test");
    // The partner is sent nothing beyond title, names and email.
    expect(Object.keys(ready.contact?.values ?? {}).sort()).toEqual(["email", "first_name", "last_name", "title"]);
    expect(ready.contact?.values).not.toHaveProperty("phone");
    expect(ready.contact?.values).not.toHaveProperty("postcode");
    expect(h.logs.map((l) => `${l.from}>${l.to}`)).toEqual([
      "created>held",
      "held>travelers_saved",
      "travelers_saved>contact_saved",
      "contact_saved>prebooked",
      "prebooked>ready_for_payment",
    ]);
    for (const entry of h.logs) expect(Object.keys(entry).sort()).toEqual(["correlationId", "from", "stay", "to"]);
    // The shopping id never leaves the object.
    expect(JSON.stringify(ready)).not.toContain("nd-fixture-cart");
  });

  it("stores the hotel name as null and the due-at-hotel lines as unavailable when content cannot be read", async () => {
    const h = setup({ deps: { readHotel: async () => fail({ kind: "timeout" }) } });
    expect(view(await h.service.create(command()))).toMatchObject({ hotel: { name: null }, dueAtHotel: null, state: "held" });
  });
});

describe("hotel lookup deadline", () => {
  it("places the hold without the hotel details when the lookup outlasts its deadline", async () => {
    const h = setup({ deps: { readHotel: () => new Promise<never>(() => undefined), hotelLookupDeadlineMs: 20 } });
    expect(view(await h.service.create(command()))).toMatchObject({ hotel: { name: null }, dueAtHotel: null, state: "held" });
  });
});
describe("fixture scenarios", () => {
  it("cart price change: price_changed resuming to held; forward steps refused until acknowledged", async () => {
    const h = setup();
    const v = view(await walk(h, "nd-fixture-offer-cart-price", "held"));
    expect(v).toMatchObject({
      state: "price_changed",
      total: usd(32400),
      acknowledgedTotal: usd(30000),
      priceChange: { previous: usd(30000), current: usd(32400), resumeTo: "held" },
    });
    expect(h.logs.map((l) => l.to)).toEqual(["held", "price_changed"]);
    expect((await h.service.fields(OWNER, "c")).ok).toBe(true);
    expect(failure(await h.service.saveTravelers(OWNER, { travelers: TRAVELERS }, "c")).error.code).toBe("invalid_state");
    const stale = failure(await h.service.acknowledge(OWNER, { total: usd(30000) }, "c"));
    expect(stale).toMatchObject({ status: 409, error: { code: "invalid_state", message: "The price has changed again. Reload to see it." } });
    const resumed = view(await h.service.acknowledge(OWNER, { total: { amount: 32400, currency: "usd" } }, "c"));
    expect(resumed).toMatchObject({ state: "held", total: usd(32400), acknowledgedTotal: usd(32400), priceChange: null });
    // The same acknowledgement again answers the same view.
    expect(view(await h.service.acknowledge(OWNER, { total: usd(32400) }, "c"))).toEqual(resumed);
    expect(view(await h.service.saveTravelers(OWNER, { travelers: TRAVELERS }, "c")).state).toBe("travelers_saved");
  });

  it.each([
    ["nd-fixture-offer-prebook-up", 32400],
    ["nd-fixture-offer-prebook-down", 27600],
  ])("%s: price_changed resuming to ready_for_payment at the confirmed total", async (offerId, amount) => {
    const h = setup();
    const v = view(await walk(h, offerId, "prebook"));
    expect(v).toMatchObject({ state: "price_changed", total: usd(amount), acknowledgedTotal: usd(30000), priceChange: { resumeTo: "ready_for_payment" } });
    const ready = view(await h.service.acknowledge(OWNER, { total: usd(amount) }, "c"));
    expect(ready).toMatchObject({ state: "ready_for_payment", total: usd(amount), acknowledgedTotal: usd(amount) });
    // Prebook again from ready_for_payment: the stored view, no second partner call.
    expect(view(await h.service.prebook(OWNER, "c"))).toEqual(ready);
    expect(h.count("prebook")).toBe(1);
  });

  it("error items: failed with room_unavailable, answered 200, registry closed", async () => {
    const h = setup();
    const v = view(await walk(h, "nd-fixture-offer-slips", "prebook"));
    expect(v).toMatchObject({ state: "failed", failure: "room_unavailable" });
    expect(h.registry.close).toBe(1);
    expect(h.alarms.at(-1)).toBe(T0 + PURGE_AFTER_MS);
  });

  it("quiet prebook: 504 partner_timeout and the state stays contact_saved", async () => {
    const h = setup();
    expect(failure(await walk(h, "nd-fixture-offer-quiet", "prebook"))).toMatchObject({ status: 504, error: { code: "partner_timeout" } });
    expect(h.store.load()?.state).toBe("contact_saved");
  });

  it("busy prebook: 429 rate_limited with retryAfter 8 and the state unchanged", async () => {
    const h = setup();
    expect(failure(await walk(h, "nd-fixture-offer-busy", "prebook"))).toMatchObject({ status: 429, retryAfter: 8, error: { code: "rate_limited", retryAfter: 8 } });
    expect(h.store.load()?.state).toBe("contact_saved");
  });

  it("rejected contact: 400 naming the postcode input, the state unchanged", async () => {
    const h = setup();
    const rejected = failure(await walk(h, "nd-fixture-offer-rejected", "contact"));
    expect(rejected).toMatchObject({ status: 400, error: { code: "invalid_request", message: PARTNER_REJECTED_MESSAGE } });
    expect(Object.keys(rejected.error.fields ?? {})).toEqual(["c.postcode"]);
    expect(h.store.load()?.state).toBe("travelers_saved");
  });

  it("failing cart: the stay fails with hold_failed and the mapped error is answered", async () => {
    const h = setup();
    const r = failure(await walk(h, "nd-fixture-offer-cart-fails", "held"));
    expect(r.status).toBe(502);
    expect(h.store.load()).toMatchObject({ state: "failed", failure: "hold_failed" });
    // A 502 leaves the hold's existence unknown: the slot stays counted until its own expiry.
    expect(h.registry.close).toBe(0);
    expect(h.count("openCart")).toBe(1);
  });

  it("vanished cart: the next partner call expires the stay with 409 invalid_state", async () => {
    const h = setup();
    view(await walk(h, "nd-fixture-offer-gone", "held"));
    expect(failure(await h.service.fields(OWNER, "c"))).toMatchObject({ status: 409, error: { code: "invalid_state", message: "This stay is expired." } });
    expect(h.store.load()?.state).toBe("expired");
    expect(h.registry.close).toBe(1);
  });
});

describe("create failures", () => {
  it("answers 410 for an expired search and writes nothing", async () => {
    const h = setup();
    const r = failure(await h.service.create({ ...command(), partnerSearchId: EXPIRED_SEARCH_ID }));
    expect(r).toMatchObject({ status: 410, error: { code: "search_expired" } });
    expect(h.store.load()).toBeNull();
    expect(h.count("openCart")).toBe(0);
  });

  it("answers 409 offer_unavailable for an offer no longer listed", async () => {
    const h = setup();
    expect(failure(await h.service.create(command(request("nd-no-such-offer"))))).toMatchObject({ status: 409, error: { code: "offer_unavailable" } });
    expect(h.store.load()).toBeNull();
    expect(h.count("openCart")).toBe(0);
  });
  it("holds a non-refundable offer like any other (owner, 2026-11-21: staging books any rate)", async () => {
    const h = setup();
    const nonRefundable = { ...request("nd-offer-3-1001"), propertyId: "nd-h-1001" };
    expect(view(await h.service.create({ ...command(nonRefundable), partnerSearchId: "nd-search-0001" }))).toMatchObject({ state: "held" });
    expect(h.count("openCart")).toBe(1);
  });

  it.each<[string, PartnerFailure, number, string]>([
    ["OfferExpired", { kind: "http", status: 400, partnerError: { context: { upstream_error: "OfferExpired" } } }, 409, "offer_unavailable"],
    ["429", { kind: "http", status: 429, retryAfterHeader: "12" }, 429, "rate_limited"],
    ["timeout", { kind: "timeout" }, 504, "partner_timeout"],
    ["contract", { kind: "contract", fieldPath: "shoppingId" }, 502, "partner_contract"],
  ])("a cart %s fails the stay and is answered as mapped", async (_n, f, status, code) => {
    const h = setup({ over: { openCart: async () => fail(f) } });
    expect(failure(await h.service.create(command()))).toMatchObject({ status, error: { code } });
    expect(h.store.load()).toMatchObject({ state: "failed", failure: "hold_failed" });
  });

  it("refuses a second create on the same object", async () => {
    const h = setup({ initial: sampleRecord() });
    expect(failure(await h.service.create(command())).status).toBe(500);
    expect(h.calls).toEqual([]);
  });

  it("clamps the cart expiry, and defaults it when absent or unreadable", () => {
    expect(clampHoldExpiry(new Date(T0 + 45 * 60_000).toISOString(), T0)).toBe(T0 + 45 * 60_000);
    expect(clampHoldExpiry(null, T0)).toBe(T0 + HOLD_DEFAULT_MS);
    expect(clampHoldExpiry("tomorrow", T0)).toBe(T0 + HOLD_DEFAULT_MS);
    expect(clampHoldExpiry(new Date(T0 - 5_000).toISOString(), T0)).toBe(T0 + HOLD_MIN_MS);
    expect(clampHoldExpiry(new Date(T0 + 3 * HOLD_MAX_MS).toISOString(), T0)).toBe(T0 + HOLD_MAX_MS);
  });
});

describe("later failures and guards", () => {
  async function atContactSaved(over: Overrides = {}) {
    const h = setup({ over });
    await walk(h, "nd-trials-offer-1", "contact");
    return h;
  }

  it.each<[string, PartnerFailure, number, string]>([
    ["5xx", { kind: "http", status: 503 }, 502, "partner_unavailable"],
    ["network", { kind: "network" }, 502, "partner_unavailable"],
    ["timeout", { kind: "timeout" }, 504, "partner_timeout"],
    ["429", { kind: "http", status: 429, retryAfterHeader: "30" }, 429, "rate_limited"],
    ["contract", { kind: "contract", fieldPath: "error_items" }, 502, "partner_contract"],
  ])("prebook %s answers the mapped error and keeps contact_saved", async (_n, f, status, code) => {
    const h = await atContactSaved({ prebook: async () => fail(f) });
    expect(failure(await h.service.prebook(OWNER, "c"))).toMatchObject({ status, error: { code } });
    expect(h.store.load()?.state).toBe("contact_saved");
  });

  it("a 404 after the cart expires the stay from any call", async () => {
    for (const method of ["setTravelers", "setContact", "prebook"] as const) {
      const h = setup({ over: { [method]: async () => fail({ kind: "http", status: 404 }) } });
      const until = method === "setTravelers" ? "travelers" : method === "setContact" ? "contact" : "prebook";
      expect(failure(await walk(h, "nd-trials-offer-1", until)).error.code, method).toBe("invalid_state");
      expect(h.store.load()?.state).toBe("expired");
    }
  });

  it("a traveler rejection without a known key is a form-level 400", async () => {
    const h = setup({ over: { setTravelers: async () => fail({ kind: "http", status: 422, partnerError: { message: "Ada is wrong", context: { field: "favourite_colour" } } }) } });
    const r = failure(await walk(h, "nd-trials-offer-1", "travelers"));
    expect(r).toMatchObject({ status: 400, error: { code: "invalid_request", message: PARTNER_REJECTED_MESSAGE } });
    expect(r.error.fields).toBeUndefined();
    expect(JSON.stringify(r)).not.toContain("Ada");
    expect(h.store.load()?.state).toBe("held");
  });

  it("refuses a save before the fields are loaded, and invalid input without a partner call", async () => {
    const h = setup();
    await h.service.create(command());
    expect(failure(await h.service.saveTravelers(OWNER, { travelers: TRAVELERS }, "c"))).toMatchObject({ status: 409, error: { message: "Load the guest fields first." } });
    await h.service.fields(OWNER, "c");
    const bad = failure(await h.service.saveTravelers(OWNER, { travelers: [{ room: 0, type: "adult", values: { first_name: "Ada" } }] }, "c"));
    expect(bad).toMatchObject({ status: 400, error: { code: "invalid_request", fields: { "t0.room": expect.any(String) } } });
    // The lead guest misses title and family name; the other guest carries a value it is not asked for.
    const missing = failure(await h.service.saveTravelers(OWNER, { travelers: TRAVELERS.map((t) => ({ ...t, values: { first_name: "Ada" } })) }, "c"));
    expect(Object.keys(missing.error.fields ?? {})).toEqual(["t0.title", "t0.last_name", "t1.first_name"]);
    expect(missing.error.fields?.["t1.first_name"]).toBe(MESSAGES.unknownKey());
    // A missing lead given name is refused whatever the partner's importance flag says.
    const noGiven = failure(await h.service.saveTravelers(OWNER, { travelers: [{ room: 1, type: "adult", values: { title: "Ms", last_name: "Lantern" } }, { room: 1, type: "adult", values: {} }] }, "c"));
    expect(noGiven).toMatchObject({ status: 400, error: { code: "invalid_request" } });
    expect(Object.keys(noGiven.error.fields ?? {})).toEqual(["t0.first_name"]);
    expect(h.count("setTravelers")).toBe(0);
  });

  it("refuses a contact detail beyond title, names and email without a partner call", async () => {
    const h = setup();
    await walk(h, "nd-trials-offer-1", "travelers");
    const before = h.count("setContact");
    const r = failure(await h.service.saveContact(OWNER, { values: { ...CONTACT.values, phone: "+44 20 7946 0000" } }, "c"));
    expect(r).toMatchObject({ status: 400, error: { code: "invalid_request", fields: { "c.phone": MESSAGES.unknownKey() } } });
    expect(Object.keys(r.error.fields ?? {})).toEqual(["c.phone"]);
    expect(h.count("setContact")).toBe(before);
    expect(h.store.load()?.state).toBe("travelers_saved");
  });

  it("answers invalid_state with the state name and makes no partner call", async () => {
    const h = setup();
    await h.service.create(command());
    const before = h.calls.length;
    expect(failure(await h.service.prebook(OWNER, "c"))).toMatchObject({ status: 409, error: { code: "invalid_state", message: "This stay is held." } });
    expect(failure(await h.service.saveContact(OWNER, CONTACT, "c")).status).toBe(409);
    expect(failure(await h.service.acknowledge(OWNER, { total: usd(1) }, "c")).status).toBe(409);
    expect(h.calls.length).toBe(before);
  });

  it("lapses a hold whose time has passed before deciding a step", async () => {
    const h = setup();
    await h.service.create(command());
    h.clock.advance(31 * 60_000);
    expect(failure(await h.service.fields(OWNER, "c"))).toMatchObject({ status: 409, error: { message: "This stay is expired." } });
    expect(h.count("shoppingOptions")).toBe(0);
    expect(h.store.load()?.state).toBe("expired");
  });
});

describe("alarm", () => {
  it("expires a held stay at its expiry, purges at 24 hours, and is idempotent", async () => {
    const h = setup();
    await walk(h, "nd-trials-offer-1", "contact");
    h.clock.set(T0 + 19 * 60_000);
    await h.service.alarm();
    expect(h.store.load()?.state).toBe("contact_saved");
    h.clock.set(T0 + 20 * 60_000);
    await h.service.alarm();
    await h.service.alarm();
    expect(h.store.load()?.state).toBe("expired");
    expect(h.registry.close).toBe(1);
    expect(h.alarms.at(-1)).toBe(T0 + PURGE_AFTER_MS);
    h.clock.set(T0 + PURGE_AFTER_MS);
    await h.service.alarm();
    expect(h.store.load()).toBeNull();
    expect(h.store.purged).toBe(1);
    expect(failure(h.service.get(OWNER)).status).toBe(404);
  });
});

// ---------------------------------------------------------------- properties

const name = fc.stringMatching(/^[A-Z][a-z]{1,15}$/);
const BASE_ROOM = sampleOffer().rooms[0] ?? (() => { throw new Error("sample offer has no room"); })();

describe("properties", () => {
  // Feature: guest-ledger-and-payment-page, Property 6: A repeated step with identical input calls the partner once and returns the same view
  it("P06.6 a step repeated with identical input after success calls the partner once and answers the same view", async () => {
    await fc.assert(
      fc.asyncProperty(name, name, fc.integer({ min: 1, max: 3 }), fc.constantFrom("fields", "travelers", "contact", "prebook", "acknowledge"), async (given, family, repeats, step) => {
        const h = setup();
        const offer = step === "acknowledge" ? "nd-fixture-offer-prebook-up" : "nd-trials-offer-1";
        // Only the lead guest carries names; the other guest stays bare.
        const travelers = TRAVELERS.map((t, i) => (i === 0 ? { ...t, values: { ...t.values, first_name: given, last_name: family } } : t));
        await h.service.create(command(request(offer)));
        const run = async (): Promise<StayResult<unknown>> => {
          switch (step) {
            case "fields":
              return h.service.fields(OWNER, "c");
            case "travelers":
              return h.service.saveTravelers(OWNER, { travelers }, "c");
            case "contact":
              return h.service.saveContact(OWNER, { values: { ...CONTACT.values, last_name: family } }, "c");
            case "prebook":
              return h.service.prebook(OWNER, "c");
            case "acknowledge":
              return h.service.acknowledge(OWNER, { total: usd(32400) }, "c");
          }
        };
        const order = ["fields", "travelers", "contact", "prebook", "acknowledge"];
        for (const s of order.slice(0, order.indexOf(step))) {
          if (s === "fields") await h.service.fields(OWNER, "c");
          if (s === "travelers") await h.service.saveTravelers(OWNER, { travelers }, "c");
          if (s === "contact") await h.service.saveContact(OWNER, { values: { ...CONTACT.values, last_name: family } }, "c");
          if (s === "prebook") await h.service.prebook(OWNER, "c");
        }
        const first = await run();
        expect(first.ok).toBe(true);
        const counts = SHOPPING.map((m) => h.count(m));
        for (let i = 0; i < repeats; i += 1) {
          const again = await run();
          expect(again).toEqual(first);
        }
        expect(SHOPPING.map((m) => h.count(m))).toEqual(counts);
      }),
      { numRuns: 100 },
    );
  });

  const occupancy = fc.array(
    fc.record({ adults: fc.integer({ min: 1, max: 4 }), children: fc.array(fc.integer({ min: 0, max: 17 }), { maxLength: 3 }) }),
    // The search schema caps a stay at MAX_ROOMS rooms (the brief's 1 to 8 predates that limit).
    { minLength: 1, maxLength: MAX_ROOMS },
  );

  // Feature: guest-ledger-and-payment-page, Property 7: Accepted travelers match the offer rooms and the search occupancy
  it("P06.7 accepted travelers name offer rooms and match the searched adults and children per room", async () => {
    const fields: FieldDef[] = [{ key: "first_name", label: "Given name", scope: "traveler", required: false, type: "text" }];
    await fc.assert(
      fc.asyncProperty(
        occupancy,
        fc.array(fc.integer({ min: 0, max: 12 }), { minLength: 1, maxLength: 8 }),
        fc.constantFrom("match", "drop", "move", "retype", "age", "extra"),
        fc.nat(),
        async (rooms, idxs, mutation, seed) => {
          const offer = sampleOffer({ rooms: idxs.map((idx) => ({ ...BASE_ROOM, idx })) });
          const search = { ...sampleRecord().search, rooms };
          const h = setup({ initial: sampleRecord({ offer, search, fields }), over: { setTravelers: async () => undefined } });
          // The lead guest must carry the given name the partner lists; every other guest stays bare.
          const bare = expectedTravelers(search, offer.rooms);
          const lead = leadIndex(bare, offer.rooms);
          let travelers = bare.map((t, i) => (i === lead ? { ...t, values: { first_name: "Ada" } } : t));
          const at = seed % travelers.length;
          const target = travelers[at];
          if (mutation === "drop") travelers = travelers.filter((_, i) => i !== at);
          if (mutation === "move" && target) travelers = travelers.map((t, i) => (i === at ? { ...t, room: 99 } : t));
          if (mutation === "retype" && target) travelers = travelers.map((t, i) => (i === at ? (t.type === "adult" ? { ...t, type: "child", age: 5 } : { room: t.room, type: "adult", values: {} }) : t));
          if (mutation === "age" && target?.type === "child") travelers = travelers.map((t, i) => (i === at ? { ...t, age: ((t.age ?? 0) + 1) % 18 } : t));
          if (mutation === "extra") travelers = [...travelers, { room: travelers[0]?.room ?? 0, type: "adult", values: {} }];
          const r = await h.service.saveTravelers(OWNER, { travelers }, "c");
          if (r.ok) {
            const accepted = r.data.travelers ?? [];
            const booked = rooms.map((_, i) => offer.rooms[i]?.idx);
            for (const t of accepted) expect(booked).toContain(t.room);
            rooms.forEach((room, i) => {
              const inRoom = accepted.filter((t) => t.room === booked[i]);
              expect(inRoom.filter((t) => t.type === "adult")).toHaveLength(room.adults);
              expect(inRoom.filter((t) => t.type === "child").map((t) => t.age).sort()).toEqual([...room.children].sort());
            });
          }
          const unchanged = mutation === "match" || (mutation === "age" && target?.type !== "child");
          if (unchanged) expect(r.ok).toBe(offerFitsSearch(search, offer.rooms));
          else expect(r.ok).toBe(false);
        },
      ),
      { numRuns: 200 },
    );
  });

  // Feature: guest-ledger-and-payment-page, Property 8: A stay is never readable or writable by another session
  it("P06.8 a stay is never readable or writable by another session", async () => {
    await fc.assert(
      fc.asyncProperty(fc.stringMatching(/^[0-9a-f]{64}$/), fc.stringMatching(/^[0-9a-f]{64}$/), fc.constantFrom<StayState>("held", "travelers_saved", "contact_saved", "price_changed", "ready_for_payment"), async (a, b, state) => {
        fc.pre(a !== b);
        const record = sampleRecord({
          ownerDigest: a,
          state,
          fields: [],
          priceChange: state === "price_changed" ? { previous: usd(48600), current: usd(48600), resumeTo: "held" } : null,
        });
        const h = setup({ initial: record });
        const results: StayResult<unknown>[] = [
          h.service.get(b),
          await h.service.fields(b, "c"),
          await h.service.saveTravelers(b, { travelers: TRAVELERS }, "c"),
          await h.service.saveContact(b, CONTACT, "c"),
          await h.service.prebook(b, "c"),
          await h.service.acknowledge(b, { total: usd(48600) }, "c"),
        ];
        for (const r of results) expect(failure(r)).toMatchObject({ status: 404, error: { code: "not_found" } });
        expect(h.calls).toEqual([]);
        expect(h.store.load()).toEqual(record);
        expect(h.service.get(a).ok).toBe(true);
      }),
      { numRuns: 100 },
    );
  });

  // Feature: guest-ledger-and-payment-page, Property 17: Holds expire at the clamped expiry and guest data is gone after 24 hours
  it("P06.17 a stay expires exactly when an alarm fires at or after the clamped expiry, and nothing is left after 24 hours", async () => {
    const expireAt = fc.oneof(
      fc.integer({ min: -2 * 3_600_000, max: 30 * 3_600_000 }).map((d) => ({ kind: "offset" as const, d })),
      fc.constant({ kind: "absent" as const, d: 0 }),
      fc.constant({ kind: "malformed" as const, d: 0 }),
    );
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: Date.UTC(2026, 0, 1), max: Date.UTC(2027, 0, 1) }),
        expireAt,
        fc.constantFrom<StayState>(...EXPIRABLE_STATES, "failed", "expired"),
        fc.array(fc.integer({ min: 0, max: 30 * 3_600_000 }), { minLength: 1, maxLength: 6 }),
        async (createdAt, exp, state, firings) => {
          const raw = exp.kind === "offset" ? new Date(createdAt + exp.d).toISOString() : exp.kind === "malformed" ? "next tuesday" : null;
          const expiresAt = clampHoldExpiry(raw, createdAt);
          expect(expiresAt).toBeGreaterThanOrEqual(createdAt + HOLD_MIN_MS);
          expect(expiresAt).toBeLessThanOrEqual(createdAt + HOLD_MAX_MS);
          if (exp.kind !== "offset") expect(expiresAt).toBe(createdAt + HOLD_DEFAULT_MS);
          else if (exp.d >= HOLD_MIN_MS && exp.d <= HOLD_MAX_MS) expect(expiresAt).toBe(createdAt + exp.d);

          const clock = createClock(createdAt);
          const record = sampleRecord({
            createdAt,
            heldAt: createdAt,
            expiresAt,
            purgeAt: createdAt + PURGE_AFTER_MS,
            state,
            failure: state === "failed" ? "room_unavailable" : null,
            priceChange: state === "price_changed" ? { previous: usd(48600), current: usd(48600), resumeTo: "held" } : null,
            travelers: TRAVELERS,
            contact: CONTACT,
          });
          const h = setup({ initial: record, clock });
          let expected: StayState | "purged" = state;
          for (const at of [...firings].sort((x, y) => x - y)) {
            clock.set(createdAt + at);
            await h.service.alarm();
            if (createdAt + at >= record.purgeAt) expected = "purged";
            else if (expected !== "purged" && (EXPIRABLE_STATES as readonly string[]).includes(expected) && createdAt + at >= expiresAt) expected = "expired";
            const stored = h.store.load();
            if (expected === "purged") {
              expect(stored).toBeNull();
            } else {
              expect(stored?.state).toBe(expected);
            }
          }
          expect(h.calls).toEqual([]);
        },
      ),
      { numRuns: 200 },
    );
  });

  // Feature: guest-ledger-and-payment-page, Property 19: Concurrent mutating calls never overlap partner calls and end in a serial outcome
  // 100 scheduled runs, each with a full serial reference run: allow for a loaded machine.
  it("P06.19 concurrent mutating calls never overlap partner calls and end as the serial order of the same calls", { timeout: 60_000 }, async () => {
    type Call = "fields" | "travelersA" | "travelersB" | "contact" | "prebook" | "acknowledge";
    const callArb = fc.array(fc.constantFrom<Call>("fields", "travelersA", "travelersB", "contact", "prebook", "acknowledge"), { minLength: 1, maxLength: 6 });
    const issue = (h: Harness, c: Call): Promise<StayResult<unknown>> => {
      switch (c) {
        case "fields":
          return h.service.fields(OWNER, "c");
        case "travelersA":
          return h.service.saveTravelers(OWNER, { travelers: TRAVELERS }, "c");
        case "travelersB":
          return h.service.saveTravelers(OWNER, { travelers: leadNamed("Other") }, "c");
        case "contact":
          return h.service.saveContact(OWNER, CONTACT, "c");
        case "prebook":
          return h.service.prebook(OWNER, "c");
        case "acknowledge":
          return h.service.acknowledge(OWNER, { total: usd(32400) }, "c");
      }
    };
    await fc.assert(
      fc.asyncProperty(fc.scheduler(), callArb, fc.boolean(), fc.boolean(), async (s, calls, priced, preloaded) => {
        const offer = priced ? "nd-fixture-offer-prebook-up" : "nd-trials-offer-1";
        // Reference: the same calls one after another.
        const reference = setup();
        await reference.service.create(command(request(offer)));
        if (preloaded) await reference.service.fields(OWNER, "c");
        for (const c of calls) await issue(reference, c);

        let inFlight = 0;
        let maxInFlight = 0;
        const clock = createClock(T0);
        const inner = createFixtureClient(bundledFixtureLoader, clock, createSleep(clock));
        const scheduled = <A extends unknown[], R>(fn: (...args: A) => Promise<R>) =>
          async (...args: A): Promise<R> => {
            inFlight += 1;
            maxInFlight = Math.max(maxInFlight, inFlight);
            try {
              return await s.schedule(fn(...args));
            } finally {
              inFlight -= 1;
            }
          };
        const h = setup({ clock });
        await h.service.create(command(request(offer)));
        if (preloaded) await h.service.fields(OWNER, "c");
        const concurrent = setup({
          clock,
          initial: h.store.load() ?? undefined,
          over: {
            shoppingOptions: scheduled(inner.shoppingOptions.bind(inner)),
            setTravelers: scheduled(inner.setTravelers.bind(inner)),
            setContact: scheduled(inner.setContact.bind(inner)),
            prebook: scheduled(inner.prebook.bind(inner)),
          },
        });
        const serial = createSerial();
        const pending = calls.map((c) => serial.run(() => issue(concurrent, c)));
        await s.waitFor(Promise.all(pending));
        expect(maxInFlight).toBeLessThanOrEqual(1);
        expect(concurrent.store.load()).toEqual(reference.store.load());
      }),
      { numRuns: 100 },
    );
  });

  // Feature: guest-ledger-and-payment-page, Property 13: No response, error or log entry contains a submitted guest value
  it("P06.13 (service) no error, log entry or non-guest part of a view contains a submitted value", async () => {
    const value = fc.stringMatching(/^[a-z]{2}[0-9]{4,10}[a-z]{2}$/);
    await fc.assert(
      fc.asyncProperty(
        fc.record({ first: value, last: value, email: value, postcode: value, extra: value, long: value.map((v) => v.repeat(8)) }),
        fc.constantFrom("nd-trials-offer-1", "nd-fixture-offer-rejected", "nd-fixture-offer-gone"),
        async (v, offer) => {
          const h = setup();
          const results: StayResult<unknown>[] = [];
          results.push(await h.service.create(command(request(offer))));
          results.push(await h.service.fields(OWNER, "c"));
          // Refused: an overlong lead name, a key nobody asks for, and a value on a guest who carries none.
          const bad: Traveler[] = [
            { room: 1, type: "adult", values: { title: "Ms", first_name: v.long, last_name: v.last, zz_unknown: v.extra } },
            { room: 1, type: "adult", values: { first_name: v.first } },
          ];
          results.push(await h.service.saveTravelers(OWNER, { travelers: bad }, "c"));
          const good: Traveler[] = [
            { room: 1, type: "adult", values: { title: "Ms", first_name: v.first, last_name: v.last } },
            { room: 1, type: "adult", values: {} },
          ];
          results.push(await h.service.saveTravelers(OWNER, { travelers: good }, "c"));
          // Refused: a malformed email and a contact detail nobody asks for.
          results.push(await h.service.saveContact(OWNER, { values: { ...CONTACT.values, email: v.email, postcode: v.postcode } }, "c"));
          results.push(await h.service.saveContact(OWNER, { values: { ...CONTACT.values, first_name: v.first } }, "c"));
          results.push(await h.service.prebook(OWNER, "c"));
          const submitted = Object.values(v);
          const texts = [
            ...results.map((r) => (r.ok ? JSON.stringify({ ...(r.data as object), travelers: null, contact: null }) : JSON.stringify(r))),
            JSON.stringify(h.logs),
            JSON.stringify(h.partnerLogs),
          ];
          for (const text of texts) for (const s of submitted) expect(text).not.toContain(s);
        },
      ),
      { numRuns: 100 },
    );
  });
});


describe("review round 1 guards", () => {
  it("places no hold for an offer whose rooms cannot take the searched party", async () => {
    const h = setup();
    const r = failure(await h.service.create(command(request("nd-trials-offer-1", [{ adults: 2, children: [] }, { adults: 1, children: [] }]))));
    expect(r).toMatchObject({ status: 409, error: { code: "offer_unavailable" } });
    expect(h.count("openCart")).toBe(0);
    expect(h.store.load()).toBeNull();
  });

  it("replays an acknowledgement only in the state it resumed to, and never past the hold", async () => {
    const h = setup();
    await walk(h, "nd-fixture-offer-cart-price", "held");
    view(await h.service.acknowledge(OWNER, { total: usd(32400) }, "c"));
    expect(view(await h.service.acknowledge(OWNER, { total: usd(32400) }, "c")).state).toBe("held");
    await h.service.fields(OWNER, "c");
    await h.service.saveTravelers(OWNER, { travelers: TRAVELERS }, "c");
    expect(failure(await h.service.acknowledge(OWNER, { total: usd(32400) }, "c"))).toMatchObject({ status: 409, error: { message: "This stay is travelers saved." } });

    const late = setup();
    await walk(late, "nd-fixture-offer-cart-price", "held");
    view(await late.service.acknowledge(OWNER, { total: usd(32400) }, "c"));
    late.clock.advance(HOLD_DEFAULT_MS);
    expect(failure(await late.service.acknowledge(OWNER, { total: usd(32400) }, "c"))).toMatchObject({ status: 409, error: { message: "This stay is expired." } });
  });

  it("expires a stay whose price check finished after the hold ran out", async () => {
    const clock = createClock(T0);
    const inner = createFixtureClient(bundledFixtureLoader, clock, createSleep(clock));
    const h = setup({
      clock,
      over: {
        prebook: async (ctx) => {
          clock.advance(HOLD_DEFAULT_MS);
          return inner.prebook(ctx);
        },
      },
    });
    expect(failure(await walk(h, "nd-trials-offer-1", "prebook"))).toMatchObject({ status: 409, error: { message: "This stay is expired." } });
    expect(h.store.load()?.state).toBe("expired");
  });

  it("points a traveler rejection at the traveler the partner names, at the lead guest when it names no index, or at the form", async () => {
    const reject = (field: string) => async () => fail({ kind: "http", status: 422, partnerError: { context: { field } } });
    const named = setup({ over: { setTravelers: reject("travelers.1.last_name") } });
    expect(failure(await walk(named, "nd-trials-offer-1", "travelers")).error.fields).toEqual({ "t1.last_name": expect.any(String) });
    // Only the lead guest carries values (amended 2026-11-21, owner UAT), so an unindexed key is the lead's.
    const unnamed = setup({ over: { setTravelers: reject("last_name") } });
    expect(failure(await walk(unnamed, "nd-trials-offer-1", "travelers")).error.fields).toEqual({ "t0.last_name": expect.any(String) });
    const outOfRange = setup({ over: { setTravelers: reject("travelers.7.last_name") } });
    expect(failure(await walk(outOfRange, "nd-trials-offer-1", "travelers")).error.fields).toBeUndefined();
  });

  it("does not trust a replacement save whose outcome is unknown", async () => {
    let timeOut = false;
    const clock = createClock(T0);
    const inner = createFixtureClient(bundledFixtureLoader, clock, createSleep(clock));
    const h = setup({
      clock,
      over: {
        setTravelers: async (...args) => {
          if (timeOut) fail({ kind: "timeout" });
          return inner.setTravelers(...args);
        },
      },
    });
    await walk(h, "nd-trials-offer-1", "contact");
    const other = leadNamed("Other");
    timeOut = true;
    expect(failure(await h.service.saveTravelers(OWNER, { travelers: other }, "c")).status).toBe(504);
    expect(failure(await h.service.prebook(OWNER, "c"))).toMatchObject({ status: 409, error: { message: "Save the guest details again before continuing." } });
    timeOut = false;
    const before = h.count("setTravelers");
    expect(view(await h.service.saveTravelers(OWNER, { travelers: TRAVELERS }, "c")).state).toBe("contact_saved");
    expect(h.count("setTravelers")).toBe(before + 1);
    expect(view(await h.service.prebook(OWNER, "c")).state).toBe("ready_for_payment");
  });

  it("keeps telling the registry the real expiry from the alarm when create could not", async () => {
    let accept = false;
    const writes: number[] = [];
    const h = setup({
      deps: {
        registry: {
          setExpiry: async (_id, _owner, expiresAt) => {
            writes.push(expiresAt);
            // The reservation before the cart is taken; only the real expiry afterwards is lost.
            return accept || writes.length === 1;
          },
          close: async () => undefined,
        },
      },
    });
    view(await h.service.create(command()));
    expect(h.store.load()?.registryRetryAt).toBe(T0 + REGISTRY_RETRY_MS);
    expect(h.alarms.at(-1)).toBe(T0 + REGISTRY_RETRY_MS);
    h.clock.set(T0 + REGISTRY_RETRY_MS);
    await h.service.alarm();
    expect(h.store.load()?.registryRetryAt).toBe(T0 + 2 * REGISTRY_RETRY_MS);
    accept = true;
    h.clock.set(T0 + 2 * REGISTRY_RETRY_MS);
    await h.service.alarm();
    expect(h.store.load()?.registryRetryAt).toBeNull();
    expect(h.alarms.at(-1)).toBe(T0 + 20 * 60_000);
    expect(writes[0]).toBe(T0 + CART_GRACE_MS + HOLD_MAX_MS);
    expect(writes.slice(1).every((w) => w === T0 + 20 * 60_000)).toBe(true);
  });

  it("clears an unreadable record when its alarm fires", async () => {
    const h = setup({ initial: { ...sampleRecord(), version: 2 } as unknown as StayRecord });
    await h.service.alarm();
    expect(h.store.purged).toBe(1);
  });

  it("falls back to 30 minutes for an expiry on a day that does not exist", () => {
    expect(clampHoldExpiry("2026-02-30T12:00:00Z", T0)).toBe(T0 + HOLD_DEFAULT_MS);
    expect(clampHoldExpiry("2026-11-20T12:45:00", T0)).toBe(T0 + HOLD_DEFAULT_MS);
    expect(clampHoldExpiry("2026-11-20T12:45:00+00:00", T0)).toBe(T0 + 45 * 60_000);
    // The staging cart writes microseconds and a numeric offset.
    expect(clampHoldExpiry("2026-11-20T12:20:09.596301+00:00", T0)).toBe(T0 + 20 * 60_000 + 9_596);
  });
});

describe("review round 2 guards", () => {
  it("expires a stay whose save finished after the hold ran out", async () => {
    const clock = createClock(T0);
    const inner = createFixtureClient(bundledFixtureLoader, clock, createSleep(clock));
    const h = setup({
      clock,
      over: {
        setTravelers: async (...args) => {
          clock.advance(HOLD_DEFAULT_MS);
          return inner.setTravelers(...args);
        },
      },
    });
    expect(failure(await walk(h, "nd-trials-offer-1", "travelers"))).toMatchObject({ status: 409, error: { message: "This stay is expired." } });
    expect(h.store.load()?.state).toBe("expired");
  });

  it("keeps the last confirmed save when the partner refuses a replacement outright", async () => {
    let refuse = false;
    const clock = createClock(T0);
    const inner = createFixtureClient(bundledFixtureLoader, clock, createSleep(clock));
    const h = setup({
      clock,
      over: {
        setContact: async (...args) => {
          if (refuse) fail({ kind: "http", status: 422, partnerError: { context: { field: "postcode" } } });
          return inner.setContact(...args);
        },
      },
    });
    await walk(h, "nd-trials-offer-1", "contact");
    refuse = true;
    // A different, valid replacement reaches the partner, which refuses it naming its own postcode field.
    expect(failure(await h.service.saveContact(OWNER, { values: { ...CONTACT.values, last_name: "Quill" } }, "c")).status).toBe(400);
    const calls = h.count("setContact");
    // The original details replay without a partner call, and prebook goes ahead.
    expect(view(await h.service.saveContact(OWNER, CONTACT, "c")).state).toBe("contact_saved");
    expect(h.count("setContact")).toBe(calls);
    expect(view(await h.service.prebook(OWNER, "c")).state).toBe("ready_for_payment");
  });

  it("refuses before the cart an offer the shared schema cannot publish", async () => {
    const h = setup({
      over: {
        rooms: async () => ({
          data: [{ id: "nd-trials-offer-1", price_info: { total_amount: 300, tax_amount: 1e14 }, rooms: [{ idx: 0, name: "Twin" }] }],
          meta: null,
        }),
      },
    });
    expect(failure(await h.service.create(command()))).toMatchObject({ status: 502, error: { code: "partner_contract" } });
    expect(h.count("openCart")).toBe(0);
  });
});

describe("review round 3 guards", () => {
  it("places no cart when the registry will not count the slot", async () => {
    const h = setup({ deps: { registry: { setExpiry: async () => false, close: async () => undefined } } });
    expect(failure(await h.service.create(command()))).toMatchObject({ status: 429, error: { code: "too_many_stays" } });
    expect(h.count("openCart")).toBe(0);
    expect(h.store.load()).toBeNull();
  });

  it("frees the slot after a definite cart refusal only", async () => {
    const h = setup({ over: { openCart: async () => fail({ kind: "http", status: 400 }) } });
    await h.service.create(command());
    expect(h.registry.close).toBe(1);
    const t = setup({ over: { openCart: async () => fail({ kind: "timeout" }) } });
    expect(failure(await t.service.create(command()))).toMatchObject({ status: 504, holdUnknown: true });
    expect(t.registry.close).toBe(0);
    // The reservation made before the cart stands: the hold's expiry is unknown.
    expect(t.registry.setExpiry).toEqual([T0 + CART_GRACE_MS + HOLD_MAX_MS]);
  });

  it("holds an offer whose free-cancellation window has closed (owner, 2026-11-21: staging books any rate)", async () => {
    // The fixture dates follow the fixture client's clock, so the offers are read on T0 (free until 2026-12-08T18:00Z)
    // while the service runs on 2026-12-09.
    const quoted = createFixtureClient(bundledFixtureLoader, createClock(T0), createSleep(createClock(T0)));
    const h = setup({ clock: createClock(Date.UTC(2026, 11, 9)), over: { rooms: quoted.rooms.bind(quoted) } });
    expect(view(await h.service.create(command()))).toMatchObject({ state: "held" });
    expect(h.count("openCart")).toBe(1);
  });

  it("keeps the slot of a hold that outlives the retention deadline when the data is purged", async () => {
    const record = sampleRecord({ expiresAt: T0 + PURGE_AFTER_MS + 60_000 });
    const h = setup({ initial: record });
    h.clock.set(T0 + PURGE_AFTER_MS);
    await h.service.alarm();
    expect(h.store.load()).toBeNull();
    expect(h.registry.close).toBe(0);
  });
});

describe("review round 2 on the hardening branch", () => {
  it("keeps the slot when the cart call throws something that is not a partner failure", async () => {
    const h = setup({
      over: {
        openCart: async () => {
          throw new Error("boom after the request left");
        },
      },
    });
    expect(failure(await h.service.create(command()))).toMatchObject({ status: 500, holdUnknown: true });
    expect(h.registry.close).toBe(0);
  });
});

// Fixture dates follow the clock: on any run day the trials offers are still free to cancel, so the whole flow runs.
describe.each(["2027-01-29T23:59:59.000Z", "2027-06-01T08:00:00.000Z"])("the fixture flow with the clock at %s", (at) => {
  const now = Date.parse(at);
  const day = (n: number) => new Date(now + n * 86_400_000).toISOString().slice(0, 10);
  const onDay = (offerId: string): CreateStayCommand => {
    const req = request(offerId);
    return command({ ...req, search: { ...req.search, checkIn: day(20), checkOut: day(23) } });
  };

  it("creates, holds and prebooks to ready_for_payment with the cart held 20 minutes", async () => {
    const h = setup({ clock: createClock(now) });
    const held = view(await h.service.create(onDay("nd-trials-offer-1")));
    expect(held).toMatchObject({ state: "held", search: { checkIn: day(20), nights: 3 } });
    expect(Date.parse(held.expiresAt)).toBe(now + 20 * 60_000);
    await h.service.fields(OWNER, "cid-f");
    view(await h.service.saveTravelers(OWNER, { travelers: TRAVELERS }, "cid-t"));
    view(await h.service.saveContact(OWNER, CONTACT, "cid-c"));
    expect(view(await h.service.prebook(OWNER, "cid-p")).state).toBe("ready_for_payment");
  });

  it.each(["nd-fixture-offer-cart-price", "nd-fixture-offer-prebook-up", "nd-fixture-offer-slips", "nd-fixture-offer-rejected"])(
    "takes the scenario offer %s as a free-cancellation rate",
    async (offerId) => {
      const h = setup({ clock: createClock(now) });
      const result = await h.service.create(onDay(offerId));
      expect(result.ok).toBe(true);
      expect(h.count("openCart")).toBe(1);
    },
  );
});
