// The stay flow in the Workers runtime: the real routes, the real StaySession and StayRegistry objects, fixture mode.
import { env } from "cloudflare:workers";
import { runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { describe, expect, it, vi } from "vitest";
import type { ApiErrorBody } from "../../shared/errors";
import { FieldsResponseSchema, StayViewSchema, type FieldDef, type StayView } from "../../shared/schemas/stay";
import { createApp } from "../index";
import { bindSearchId } from "../lib/search-binding";
import { COOKIE_NAME, signSession } from "../lib/session";
import { TRIALS_HOTEL_ID } from "../partner/fixtures";
import { SECRET, stubEnv } from "../routes/test-utils";
import { STAY_KEY, type StayRecord } from "./store";

const app = createApp();

function newSid(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
}

function client(sid = newSid()) {
  async function call(method: string, path: string, body?: unknown): Promise<Response> {
    const iat = Math.floor(Date.now() / 1000);
    const cookie = `${COOKIE_NAME}=${await signSession({ sid, iat }, SECRET)}`;
    const init: RequestInit = { method, headers: { Cookie: cookie, "content-type": "application/json" } };
    if (body !== undefined) init.body = JSON.stringify(body);
    const res = await app.request(`https://example.com${path}`, init, stubEnv());
    // R06.10.11 on every stay response.
    expect(res.headers.get("Cache-Control"), `${method} ${path}`).toBe("no-store");
    return res;
  }
  async function create(offerId = "nd-trials-offer-1", propertyId = TRIALS_HOTEL_ID): Promise<Response> {
    const search = { checkIn: "2026-12-10", checkOut: "2026-12-13", rooms: [{ adults: 2, children: [] }], currency: "USD" };
    return call("POST", "/api/stays", {
      propertyId,
      searchId: await bindSearchId("nd-search-trials", sid, SECRET, search),
      offerId,
      search,
    });
  }
  return { sid, call, create };
}

async function data<T = StayView>(res: Response): Promise<T> {
  return ((await res.json()) as { data: T }).data;
}
async function errorOf(res: Response) {
  return ((await res.json()) as ApiErrorBody).error;
}

// Only the lead guest carries values, and only title and names; the contact takes title, names and email
// (amended 2026-11-21, owner UAT).
const TRAVELERS = [
  { room: 1, type: "adult", values: { title: "Ms", first_name: "Ada", last_name: "Lantern" } },
  { room: 1, type: "adult", values: {} },
];
const CONTACT = {
  values: {
    title: "Ms",
    first_name: "Ada",
    last_name: "Lantern",
    email: "ada@example.test",
  },
};

async function createdView(c: ReturnType<typeof client>, offerId?: string): Promise<StayView> {
  const res = await c.create(offerId);
  expect(res.status).toBe(201);
  return data(res);
}

async function toContact(c: ReturnType<typeof client>, offerId: string): Promise<string> {
  const id = (await createdView(c, offerId)).stayId;
  expect((await c.call("GET", `/api/stays/${id}/fields`)).status).toBe(200);
  expect((await c.call("PUT", `/api/stays/${id}/travelers`, { travelers: TRAVELERS })).status).toBe(200);
  expect((await c.call("PUT", `/api/stays/${id}/contact`, CONTACT)).status).toBe(200);
  return id;
}

function stayStub(stayId: string) {
  return env.STAY_SESSION.get(env.STAY_SESSION.idFromName(stayId));
}

describe("stay flow through the routes and both objects", () => {
  it("runs the happy path end to end in fixture mode", async () => {
    const c = client();
    const res = await c.create();
    expect(res.status).toBe(201);
    expect(res.headers.get("X-Night-Desk-Fixture")).toBe("1");
    const created = await data(res);
    expect(StayViewSchema.safeParse(created).success).toBe(true);
    expect(created).toMatchObject({ state: "held", hotel: { id: TRIALS_HOTEL_ID, name: "The Trial Rooms" }, total: { amount: 30000, currency: "USD" } });
    const id = created.stayId;

    expect(await data(await c.call("GET", `/api/stays/${id}`))).toEqual(created);
    const fieldsRes = await c.call("GET", `/api/stays/${id}/fields`);
    const fields = await data<{ fields: FieldDef[] }>(fieldsRes);
    expect(FieldsResponseSchema.safeParse(fields).success).toBe(true);
    expect(fields.fields.length).toBeGreaterThan(5);

    expect((await data(await c.call("PUT", `/api/stays/${id}/travelers`, { travelers: TRAVELERS }))).state).toBe("travelers_saved");
    expect((await data(await c.call("PUT", `/api/stays/${id}/contact`, CONTACT))).state).toBe("contact_saved");
    const ready = await data(await c.call("POST", `/api/stays/${id}/prebook`));
    expect(ready).toMatchObject({ state: "ready_for_payment", total: { amount: 30000 }, acknowledgedTotal: { amount: 30000 } });
    // The Worker names the contact's email from the field the options type as email (the page never guesses).
    expect(created.contactEmail).toBeNull();
    expect(ready.contactEmail).toBe(CONTACT.values.email);
    // Only the lead guest's details are kept: the other guest carries none, the contact no phone or address.
    expect(ready.travelers?.[1]?.values).toEqual({});
    expect(Object.keys(ready.contact?.values ?? {}).sort()).toEqual(["email", "first_name", "last_name", "title"]);
    expect(StayViewSchema.safeParse(ready).success).toBe(true);
    expect(JSON.stringify(ready)).not.toContain("nd-fixture-cart");
  });

  it("answers 404 to another session's cookie on every route", async () => {
    const owner = client();
    const id = (await createdView(owner)).stayId;
    const other = client();
    for (const [method, path, body] of [
      ["GET", `/api/stays/${id}`, undefined],
      ["GET", `/api/stays/${id}/fields`, undefined],
      ["PUT", `/api/stays/${id}/travelers`, { travelers: TRAVELERS }],
      ["PUT", `/api/stays/${id}/contact`, CONTACT],
      ["POST", `/api/stays/${id}/prebook`, {}],
      ["POST", `/api/stays/${id}/acknowledge-price`, { total: { amount: 30000, currency: "USD" } }],
      ["POST", `/api/stays/${id}/payment`, { acceptTerms: true }],
    ] as const) {
      const res = await other.call(method, path, body);
      expect(res.status, `${method} ${path}`).toBe(404);
      expect((await errorOf(res)).code).toBe("not_found");
    }
    expect((await owner.call("GET", `/api/stays/${id}`)).status).toBe(200);
  });

  it("answers invalid_state without calling the partner", async () => {
    const c = client();
    // The busy fixture answers 429 to any prebook: a 409 shows the partner was never asked.
    const id = (await createdView(c, "nd-fixture-offer-busy")).stayId;
    const res = await c.call("POST", `/api/stays/${id}/prebook`);
    expect(res.status).toBe(409);
    expect(await errorOf(res)).toMatchObject({ code: "invalid_state", message: "This stay is held." });
  });

  it("refuses a fourth open stay with 429 too_many_stays and a Retry-After", async () => {
    const c = client();
    for (let i = 0; i < 3; i += 1) expect((await c.create()).status).toBe(201);
    const res = await c.create();
    expect(res.status).toBe(429);
    expect((await errorOf(res)).code).toBe("too_many_stays");
    const retryAfter = Number(res.headers.get("Retry-After"));
    expect(retryAfter).toBeGreaterThan(0);
    expect(retryAfter).toBeLessThanOrEqual(30 * 60);
  });

  it("keeps the slot of a hold whose outcome is unknown", async () => {
    const c = client();
    // A cart 502 says nothing about whether the supplier placed the hold, nor for how long.
    for (let i = 0; i < 3; i += 1) expect((await c.create("nd-fixture-offer-cart-fails")).status).toBe(502);
    expect((await c.create()).status).toBe(429);
  });

  it("frees the slot of a stay refused before any cart", async () => {
    const c = client();
    for (let i = 0; i < 3; i += 1) expect((await c.create("nd-no-such-offer")).status).toBe(409);
    expect((await c.create()).status).toBe(201);
  });

  it("answers 410 to a stay whose dates, party or currency differ from the search", async () => {
    const c = client();
    const issued = { checkIn: "2026-12-10", checkOut: "2026-12-13", rooms: [{ adults: 2, children: [] }], currency: "USD" };
    const searchId = await bindSearchId("nd-search-trials", c.sid, SECRET, issued);
    for (const search of [
      { ...issued, checkOut: "2026-12-14" },
      { ...issued, rooms: [{ adults: 1, children: [5] }] },
      { ...issued, currency: "EUR" },
    ]) {
      const res = await c.call("POST", "/api/stays", { propertyId: TRIALS_HOTEL_ID, searchId, offerId: "nd-trials-offer-1", search });
      expect(res.status).toBe(410);
      expect((await errorOf(res)).code).toBe("search_expired");
    }
    // A search id issued before criteria were bound is refused the same way.
    const plain = await bindSearchId("nd-search-trials", c.sid, SECRET);
    expect((await c.call("POST", "/api/stays", { propertyId: TRIALS_HOTEL_ID, searchId: plain, offerId: "nd-trials-offer-1", search: issued })).status).toBe(410);
    // The issued criteria themselves are accepted, child ages in any order.
    expect((await c.call("POST", "/api/stays", { propertyId: TRIALS_HOTEL_ID, searchId, offerId: "nd-trials-offer-1", search: issued })).status).toBe(201);
  });
});

describe("fixture scenarios through the routes", () => {
  it("cart price change, then the price accepted", async () => {
    const c = client();
    const changed = await createdView(c, "nd-fixture-offer-cart-price");
    expect(changed).toMatchObject({ state: "price_changed", priceChange: { resumeTo: "held", current: { amount: 32400 } } });
    const stale = await c.call("POST", `/api/stays/${changed.stayId}/acknowledge-price`, { total: { amount: 30000, currency: "USD" } });
    expect(stale.status).toBe(409);
    const held = await data(await c.call("POST", `/api/stays/${changed.stayId}/acknowledge-price`, { total: { amount: 32400, currency: "USD" } }));
    expect(held).toMatchObject({ state: "held", total: { amount: 32400 }, acknowledgedTotal: { amount: 32400 } });
  });

  it.each([
    ["nd-fixture-offer-prebook-up", 32400],
    ["nd-fixture-offer-prebook-down", 27600],
  ])("%s: price change at prebook, accepted to ready_for_payment", async (offerId, amount) => {
    const c = client();
    const id = await toContact(c, offerId);
    expect(await data(await c.call("POST", `/api/stays/${id}/prebook`))).toMatchObject({ state: "price_changed", priceChange: { resumeTo: "ready_for_payment" } });
    const ready = await data(await c.call("POST", `/api/stays/${id}/acknowledge-price`, { total: { amount, currency: "USD" } }));
    expect(ready).toMatchObject({ state: "ready_for_payment", total: { amount }, acknowledgedTotal: { amount } });
  });

  it("error items: failed, room_unavailable", async () => {
    const c = client();
    const id = await toContact(c, "nd-fixture-offer-slips");
    expect(await data(await c.call("POST", `/api/stays/${id}/prebook`))).toMatchObject({ state: "failed", failure: "room_unavailable" });
  });

  it("quiet prebook: 504, state unchanged", async () => {
    const c = client();
    const id = await toContact(c, "nd-fixture-offer-quiet");
    const res = await c.call("POST", `/api/stays/${id}/prebook`);
    expect(res.status).toBe(504);
    expect((await data(await c.call("GET", `/api/stays/${id}`))).state).toBe("contact_saved");
  });

  it("busy prebook: 429 rate_limited with Retry-After 8", async () => {
    const c = client();
    const id = await toContact(c, "nd-fixture-offer-busy");
    const res = await c.call("POST", `/api/stays/${id}/prebook`);
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("8");
    expect(await errorOf(res)).toMatchObject({ code: "rate_limited", retryAfter: 8 });
  });

  it("rejected contact: 400 with a field entry for the postcode", async () => {
    const c = client();
    const id = (await createdView(c, "nd-fixture-offer-rejected")).stayId;
    await c.call("GET", `/api/stays/${id}/fields`);
    await c.call("PUT", `/api/stays/${id}/travelers`, { travelers: TRAVELERS });
    const res = await c.call("PUT", `/api/stays/${id}/contact`, CONTACT);
    expect(res.status).toBe(400);
    const error = await errorOf(res);
    // The partner still names its own postcode field, though Night Desk no longer sends one.
    expect(Object.keys(error.fields ?? {})).toEqual(["c.postcode"]);
    for (const submitted of ["Ada", "Lantern", "ada@example.test"]) expect(JSON.stringify(error)).not.toContain(submitted);
  });

  it("failing cart: 502 and no stay to read", async () => {
    const c = client();
    expect((await c.create("nd-fixture-offer-cart-fails")).status).toBe(502);
  });

  it("vanished cart: the next call expires the stay", async () => {
    const c = client();
    const id = (await createdView(c, "nd-fixture-offer-gone")).stayId;
    const res = await c.call("GET", `/api/stays/${id}/fields`);
    expect(res.status).toBe(409);
    expect((await data(await c.call("GET", `/api/stays/${id}`))).state).toBe("expired");
  });
});

async function toReady(c: ReturnType<typeof client>, offerId: string): Promise<string> {
  const id = await toContact(c, offerId);
  expect((await data(await c.call("POST", `/api/stays/${id}/prebook`))).state).toBe("ready_for_payment");
  return id;
}

const pay = (c: ReturnType<typeof client>, id: string, body: unknown = { acceptTerms: true }) => c.call("POST", `/api/stays/${id}/payment`, body);

// Pressing Pay arms the object's alarm for now, so the runtime fires it by itself; a test waits for its effect instead of
// racing it. `runDurableObjectAlarm` is called as well to cover a runtime that leaves the alarm to the test.
async function settledView(c: ReturnType<typeof client>, id: string, until: (v: StayView) => boolean): Promise<StayView> {
  await runDurableObjectAlarm(stayStub(id));
  let last: StayView | undefined;
  await vi.waitFor(
    async () => {
      const current = await data(await c.call("GET", `/api/stays/${id}`));
      last = current;
      expect(until(current)).toBe(true);
    },
    { timeout: 5_000, interval: 25 },
  );
  if (last === undefined) throw new Error("no view");
  return last;
}

async function storedRecord(id: string): Promise<{ record: StayRecord | undefined; alarm: number | null }> {
  return runInDurableObject(stayStub(id), async (_instance, state) => ({
    record: state.storage.kv.get<StayRecord>(STAY_KEY),
    alarm: await state.storage.getAlarm(),
  }));
}

describe("test-balance payment through the routes and the object's alarm", () => {
  it("walks a held stay to confirmed with a fixture booking code, then frees its slot", async () => {
    const c = client();
    const id = await toReady(c, "nd-trials-offer-1");

    const res = await pay(c, id);
    expect(res.status).toBe(200);
    const booking = await data(res);
    expect(StayViewSchema.safeParse(booking).success).toBe(true);
    expect(booking).toMatchObject({ state: "booking", payment: { mode: "test-balance", status: "pending" }, booking: null });

    const confirmed = await settledView(c, id, (v) => v.state === "confirmed");
    expect(StayViewSchema.safeParse(confirmed).success).toBe(true);
    expect(confirmed).toMatchObject({
      state: "confirmed",
      payment: { mode: "test-balance", status: "paid" },
      booking: { code: "nd-fixture-booking.happy", status: "confirmed" },
      total: { amount: 30000 },
    });
    expect(JSON.stringify(confirmed)).not.toContain("nd-fixture-cart");

    // A repeated press and a repeated alarm change nothing.
    expect(await data(await pay(c, id))).toEqual(confirmed);
    await runDurableObjectAlarm(stayStub(id));
    expect(await data(await c.call("GET", `/api/stays/${id}`))).toEqual(confirmed);

    // The confirmed stay no longer counts as open: three more holds fit beside it.
    for (let i = 0; i < 3; i += 1) expect((await c.create()).status).toBe(201);
    expect((await c.create()).status).toBe(429);

    // Its alarm is the 24 hour purge.
    const { record, alarm } = await storedRecord(id);
    expect(record?.settleAt).toBeNull();
    expect(alarm).toBe(record?.purgeAt);
  });

  it("balance-short: 402 ends in booking_failed with a guest-safe view", async () => {
    const c = client();
    const id = await toReady(c, "nd-fixture-offer-balance-short");
    expect((await data(await pay(c, id))).state).toBe("booking");
    const view = await settledView(c, id, (v) => v.state !== "booking");
    expect(StayViewSchema.safeParse(view).success).toBe(true);
    expect(view).toMatchObject({ state: "booking_failed", failure: "booking_failed", payment: { status: "failed" }, booking: null });
    // The outcome fields say nothing about a refund: a 402 debited nothing, so there is nothing to give back.
    expect(JSON.stringify({ state: view.state, failure: view.failure, payment: view.payment, booking: view.booking })).not.toMatch(/refund/i);
  });

  it("answers every press of a burst with the stay as it is, and books it once", async () => {
    const c = client();
    const id = await toReady(c, "nd-trials-offer-1");
    const answers = await Promise.all(Array.from({ length: 5 }, () => pay(c, id)));
    for (const res of answers) {
      expect(res.status).toBe(200);
      expect(["booking", "confirmed"]).toContain((await data(res)).state);
    }
    const confirmed = await settledView(c, id, (v) => v.state === "confirmed");
    expect(confirmed.booking).toEqual({ code: "nd-fixture-booking.happy", status: "confirmed" });
    expect((await storedRecord(id)).record?.bookStartedAt).toEqual(expect.any(Number));
  });

  it("book-failed: the booking reads failed", async () => {
    const c = client();
    const id = await toReady(c, "nd-fixture-offer-book-failed");
    await pay(c, id);
    expect(await settledView(c, id, (v) => v.state !== "booking")).toMatchObject({
      state: "booking_failed",
      booking: { code: "nd-fixture-booking.book-failed", status: "failed" },
    });
  });

  it("book-pending: stays in booking and rearms its alarm for the next read", async () => {
    const c = client();
    const id = await toReady(c, "nd-fixture-offer-book-pending");
    await pay(c, id);
    const waiting = await settledView(c, id, (v) => v.booking !== null);
    expect(waiting).toMatchObject({ state: "booking", booking: { code: "nd-fixture-booking.book-pending", status: "processing" } });
    // An alarm before the next read is due changes nothing.
    await runDurableObjectAlarm(stayStub(id));
    expect(await data(await c.call("GET", `/api/stays/${id}`))).toEqual(waiting);
    const { record, alarm } = await storedRecord(id);
    expect(record?.settleAt).toBeGreaterThan(Date.now());
    expect(alarm).toBe(record?.settleAt);
  });

  it("book-quiet: a timeout is resolved by reading the cart's booking", async () => {
    const c = client();
    const id = await toReady(c, "nd-fixture-offer-book-quiet");
    await pay(c, id);
    expect(await settledView(c, id, (v) => v.state !== "booking")).toMatchObject({
      state: "confirmed",
      booking: { code: "nd-fixture-booking.book-quiet", status: "confirmed" },
    });
  });

  it("book-unplaced: a timeout with no booking leaves the stay in booking, and the alarm still rearms", async () => {
    const c = client();
    const id = await toReady(c, "nd-fixture-offer-book-unplaced");
    await pay(c, id);
    await settledView(c, id, () => true);
    await vi.waitFor(async () => expect((await storedRecord(id)).record?.bookStartedAt).toEqual(expect.any(Number)), { timeout: 5_000, interval: 25 });
    await vi.waitFor(async () => expect((await storedRecord(id)).record?.settleAt).toBeGreaterThan(Date.now()), { timeout: 5_000, interval: 25 });
    expect(await data(await c.call("GET", `/api/stays/${id}`))).toMatchObject({ state: "booking", booking: null, failure: null });
    const { record, alarm } = await storedRecord(id);
    expect(alarm).toBe(record?.settleAt);
  });
  it("refuses payment before the stay is ready, and for another session's stay", async () => {
    const c = client();
    const early = (await createdView(c)).stayId;
    const res = await pay(c, early);
    expect(res.status).toBe(409);
    expect((await errorOf(res)).code).toBe("invalid_state");

    const id = await toReady(c, "nd-trials-offer-1");
    const other = client();
    const stranger = await pay(other, id);
    expect(stranger.status).toBe(404);
    expect((await errorOf(stranger)).code).toBe("not_found");
    expect((await data(await c.call("GET", `/api/stays/${id}`))).state).toBe("ready_for_payment");
  });
});

describe("alarms", () => {
  it("expire the hold at its expiry and purge everything at 24 hours", async () => {
    const c = client();
    const id = await toContact(c, "nd-trials-offer-1");
    const stub = stayStub(id);

    // Not due yet: the alarm changes nothing.
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    expect((await data(await c.call("GET", `/api/stays/${id}`))).state).toBe("contact_saved");

    await runInDurableObject(stub, async (_instance, state) => {
      const record = state.storage.kv.get<StayRecord>(STAY_KEY);
      if (!record) throw new Error("no record");
      state.storage.kv.put(STAY_KEY, { ...record, expiresAt: Date.now() - 1000 });
    });
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    expect((await data(await c.call("GET", `/api/stays/${id}`))).state).toBe("expired");

    await runInDurableObject(stub, async (_instance, state) => {
      const record = state.storage.kv.get<StayRecord>(STAY_KEY);
      if (!record) throw new Error("no record");
      state.storage.kv.put(STAY_KEY, { ...record, purgeAt: Date.now() - 1000 });
    });
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    expect((await c.call("GET", `/api/stays/${id}`)).status).toBe(404);
    await runInDurableObject(stub, async (_instance, state) => {
      expect(state.storage.kv.get(STAY_KEY)).toBeUndefined();
      expect([...state.storage.kv.list()]).toEqual([]);
      expect(await state.storage.getAlarm()).toBeNull();
    });
  });
});

describe("search ids issued by the search routes", () => {
  // The search routes refuse a check-in in the past, and these run on the real clock: dates from today.
  const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
  const search = { checkIn: day(20), checkOut: day(22), rooms: [{ adults: 2, children: [] as number[] }], currency: "USD" };
  const searchBody = { location: { id: "nd-place-brindle", type: "place_id" }, checkIn: search.checkIn, checkOut: search.checkOut, rooms: search.rooms };

  async function stayWith(c: ReturnType<typeof client>, searchId: string, criteria = search) {
    return c.call("POST", "/api/stays", { propertyId: "nd-h-1001", searchId, offerId: "nd-offer-1-1001", search: criteria });
  }

  it("POST /api/search issues an id a stay with the same criteria can use, and no other", async () => {
    const c = client();
    const res = await c.call("POST", "/api/search", searchBody);
    expect(res.status).toBe(200);
    const { searchId } = await data<{ searchId: string }>(res);
    expect((await stayWith(c, searchId, { ...search, rooms: [{ adults: 3, children: [] }] })).status).toBe(410);
    expect((await stayWith(c, searchId)).status).toBe(201);
  });

  it("POST /api/search/stream issues the same kind of id in its meta frame", async () => {
    const c = client();
    const res = await c.call("POST", "/api/search/stream", searchBody);
    expect(res.status).toBe(200);
    const text = await res.text();
    const searchId = /"searchId":"([^"]+)"/.exec(text)?.[1] ?? "";
    expect(searchId.length).toBeGreaterThan(0);
    expect((await stayWith(c, searchId, { ...search, checkOut: day(23) })).status).toBe(410);
    expect((await stayWith(c, searchId)).status).toBe(201);
  });
});
