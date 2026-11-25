import { env } from "cloudflare:workers";
import { describe, expect, it, vi } from "vitest";
import type { ApiErrorBody } from "../../shared/errors";
import { ErrorBodySchema } from "../../shared/schemas/errors-body";
import { StayViewSchema, type StayView } from "../../shared/schemas/stay";
import { createClock } from "../../shared/testing/helpers";
import { SAMPLE_STAY_ID, sampleStayView } from "../../shared/testing/stay-view";
import { createApp } from "../index";
import { bindSearchId } from "../lib/search-binding";
import { COOKIE_NAME, sessionDigest, signSession, type Env } from "../lib/session";
import { registryName, type CreateStayCommand, type StayResult, type StaySessionApi } from "../stay/api";
import { PROVISIONAL_HOLD_MS } from "../stay/registry-core";
import { buildOpenApiDocument } from "./openapi";
import { MAX_STAY_BODY_BYTES } from "./stays";
import { SECRET, stubEnv } from "./test-utils";

const T0 = Date.UTC(2026, 10, 20, 12);
const STAY_PATHS = ["/api/stays/{id}", "/api/stays/{id}/fields", "/api/stays/{id}/travelers", "/api/stays/{id}/contact", "/api/stays/{id}/prebook", "/api/stays/{id}/acknowledge-price"];

const errorOf = async (res: Response) => ((await res.json()) as ApiErrorBody).error;

function newSid(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
}

// A namespace that fails the test if a route reaches for a Durable Object.
const untouchable = {
  idFromName() {
    throw new Error("Durable Object touched");
  },
  get() {
    throw new Error("Durable Object touched");
  },
} as unknown as DurableObjectNamespace;

interface FakeStay {
  ns: DurableObjectNamespace;
  names: string[];
  calls: { method: string; args: unknown[] }[];
}

function fakeStay(impl: Partial<StaySessionApi>): FakeStay {
  const names: string[] = [];
  const calls: FakeStay["calls"] = [];
  const stub = new Proxy(
    {},
    {
      get(_t, method: string) {
        return async (...args: unknown[]) => {
          calls.push({ method, args });
          const fn = (impl as Record<string, (...a: unknown[]) => Promise<unknown>>)[method];
          if (!fn) throw new Error(`no fake for ${method}`);
          return fn(...args);
        };
      },
    },
  );
  const ns = {
    idFromName(name: string) {
      names.push(name);
      return { name };
    },
    get() {
      return stub;
    },
  } as unknown as DurableObjectNamespace;
  return { ns, names, calls };
}

const ok = (data: StayView, status: 200 | 201 = 200): StayResult => ({ ok: true, status, data, fixture: true });

function harness(over: Partial<Env> = {}, sid = newSid()) {
  const clock = createClock(T0);
  const nowSec = Math.floor(T0 / 1000);
  let n = 0;
  const ids = ["11111111-2222-4333-8444-555555555555", "21111111-2222-4333-8444-555555555555", "31111111-2222-4333-8444-555555555555", "41111111-2222-4333-8444-555555555555", "51111111-2222-4333-8444-555555555555"];
  const app = createApp({ now: () => nowSec, clock, uuid: () => ids[n++ % ids.length] ?? "" });
  const e = stubEnv(over);
  async function request(method: string, path: string, body?: unknown, raw?: string): Promise<Response> {
    const cookie = `${COOKIE_NAME}=${await signSession({ sid, iat: nowSec }, SECRET)}`;
    const init: RequestInit = { method, headers: { Cookie: cookie, "content-type": "application/json" } };
    if (raw !== undefined) init.body = raw;
    else if (body !== undefined) init.body = JSON.stringify(body);
    return app.request(`https://example.com${path}`, init, e);
  }
  return { sid, clock, request };
}

const DEFAULT_SEARCH = { checkIn: "2026-12-10", checkOut: "2026-12-12", rooms: [{ adults: 2, children: [] }], currency: "USD" };

// The search id the search routes issue: bound to the session and to the search's dates, party and currency.
function boundSearchId(sid: string, search: typeof DEFAULT_SEARCH = DEFAULT_SEARCH): Promise<string> {
  return bindSearchId("nd-search-0001", sid, SECRET, search);
}

async function createBody(sid: string, over: Record<string, unknown> = {}) {
  return {
    propertyId: "nd-h-1001",
    searchId: await boundSearchId(sid),
    offerId: "nd-offer-1",
    search: DEFAULT_SEARCH,
    ...over,
  };
}

// A sample view whose search id is bound to the given session, as the object would return it.
async function boundView(sid: string, over: Partial<StayView> = {}): Promise<StayView> {
  const base = sampleStayView();
  return sampleStayView({ search: { ...base.search, searchId: await boundSearchId(sid) }, ...over });
}

async function registryFor(sid: string) {
  const ns = env.STAY_REGISTRY;
  return ns.get(ns.idFromName(registryName(await sessionDigest(sid))));
}

describe("paths that never reach a stay object", () => {
  it.each([
    ["an unknown top-level key", { extra: 1 }],
    ["an unknown search key", { search: { checkIn: "2026-12-10", checkOut: "2026-12-12", rooms: [{ adults: 2, children: [] }], currency: "USD", sort: "x" } }],
    ["a missing currency", { search: { checkIn: "2026-12-10", checkOut: "2026-12-12", rooms: [{ adults: 2, children: [] }] } }],
    ["an unsupported currency", { search: { checkIn: "2026-12-10", checkOut: "2026-12-12", rooms: [{ adults: 2, children: [] }], currency: "XYZ" } }],
    ["check-out before check-in", { search: { checkIn: "2026-12-12", checkOut: "2026-12-10", rooms: [{ adults: 2, children: [] }], currency: "USD" } }],
    ["no rooms", { search: { checkIn: "2026-12-10", checkOut: "2026-12-12", rooms: [], currency: "USD" } }],
  ])("POST /api/stays rejects %s with 400 and no-store", async (_name, over) => {
    const h = harness({ STAY_SESSION: untouchable, STAY_REGISTRY: untouchable as Env["STAY_REGISTRY"] });
    const res = await h.request("POST", "/api/stays", await createBody(h.sid, over));
    expect(res.status).toBe(400);
    expect((await errorOf(res)).code).toBe("invalid_request");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it("POST /api/stays rejects a body that is not JSON", async () => {
    const h = harness({ STAY_SESSION: untouchable, STAY_REGISTRY: untouchable as Env["STAY_REGISTRY"] });
    const res = await h.request("POST", "/api/stays", undefined, "{not json");
    expect(res.status).toBe(400);
  });

  it("answers 410 search_expired for a search id this session was not given", async () => {
    const h = harness({ STAY_SESSION: untouchable, STAY_REGISTRY: untouchable as Env["STAY_REGISTRY"] });
    for (const searchId of ["nd-search-0001", await bindSearchId("nd-search-0001", newSid(), SECRET)]) {
      const res = await h.request("POST", "/api/stays", await createBody(h.sid, { searchId }));
      expect(res.status).toBe(410);
      expect((await errorOf(res)).code).toBe("search_expired");
      expect(res.headers.get("Cache-Control")).toBe("no-store");
    }
  });

  const routes: [string, (id: string) => string, unknown][] = [
    ["GET", (id) => `/api/stays/${id}`, undefined],
    ["GET", (id) => `/api/stays/${id}/fields`, undefined],
    ["PUT", (id) => `/api/stays/${id}/travelers`, { travelers: [{ room: 0, type: "adult", values: {} }] }],
    ["PUT", (id) => `/api/stays/${id}/contact`, { values: {} }],
    ["POST", (id) => `/api/stays/${id}/prebook`, {}],
    ["POST", (id) => `/api/stays/${id}/acknowledge-price`, { total: { amount: 1, currency: "USD" } }],
    ["POST", (id) => `/api/stays/${id}/payment`, { acceptTerms: true }],
    ["POST", (id) => `/api/stays/${id}/payment/check`, {}],
    ["POST", (id) => `/api/stays/${id}/payment/restart`, {}],
  ];

  it.each(["not-a-uuid", SAMPLE_STAY_ID.toUpperCase(), `${SAMPLE_STAY_ID}0`, "00000000-0000-0000-0000-00000000000g"])(
    "answers 404 not_found for the malformed id %s on every stay route",
    async (id) => {
      const h = harness({ STAY_SESSION: untouchable, STAY_REGISTRY: untouchable as Env["STAY_REGISTRY"] });
      for (const [method, path, body] of routes) {
        const res = await h.request(method, path(encodeURIComponent(id)), body);
        expect(res.status, `${method} ${path(id)}`).toBe(404);
        expect((await errorOf(res)).code).toBe("not_found");
        expect(res.headers.get("Cache-Control")).toBe("no-store");
      }
    },
  );

  it.each([
    ["PUT", "travelers", { travelers: [{ room: 0, type: "adult", values: {}, shoppingId: "x" }] }],
    ["PUT", "travelers", { travelers: [] }],
    ["PUT", "travelers", { travelers: [{ room: 0, type: "adult", values: { "First Name": "x" } }] }],
    ["PUT", "contact", { values: { email: "x".repeat(255) } }],
    ["PUT", "contact", { values: Object.fromEntries(Array.from({ length: 41 }, (_, i) => [`k${i}`, "v"])) }],
    ["POST", "prebook", { go: true }],
    ["POST", "acknowledge-price", { total: { amount: 1.5, currency: "USD" } }],
    ["POST", "payment", {}],
    ["POST", "payment", { acceptTerms: false }],
    ["POST", "payment", { acceptTerms: "true" }],
    ["POST", "payment", { acceptTerms: true, provider: "stripe-test" }],
    ["POST", "payment/check", { paid: true }],
    ["POST", "payment/check", { sessionId: "cs_test_x" }],
    ["POST", "payment/restart", { go: true }],
  ])("%s %s rejects a body outside the schema with 400", async (method, path, body) => {
    const h = harness({ STAY_SESSION: untouchable, STAY_REGISTRY: untouchable as Env["STAY_REGISTRY"] });
    const res = await h.request(method, `/api/stays/${SAMPLE_STAY_ID}/${path}`, body);
    expect(res.status).toBe(400);
    expect((await errorOf(res)).code).toBe("invalid_request");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it("answers 429 too_many_stays with Retry-After when three stays are open, and calls no stay object", async () => {
    const sid = newSid();
    const registry = await registryFor(sid);
    for (const id of ["a", "b", "c"]) expect(await registry.reserve(id, T0)).toEqual({ ok: true });
    await registry.setExpiry("b", T0 + 90_500, T0);
    const h = harness({ STAY_SESSION: untouchable }, sid);
    const res = await h.request("POST", "/api/stays", await createBody(sid));
    expect(res.status).toBe(429);
    const error = await errorOf(res);
    expect(error.code).toBe("too_many_stays");
    expect(error.retryAfter).toBe(91);
    expect(res.headers.get("Retry-After")).toBe("91");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(ErrorBodySchema.safeParse({ error }).success).toBe(true);
  });

  it("keeps a 400 within the error contract for an unknown key of any length", async () => {
    const h = harness({ STAY_SESSION: untouchable, STAY_REGISTRY: untouchable as Env["STAY_REGISTRY"] });
    const res = await h.request("POST", "/api/stays", await createBody(h.sid, { ["k".repeat(500)]: 1 }));
    expect(res.status).toBe(400);
    const body = (await res.json()) as ApiErrorBody;
    expect(ErrorBodySchema.safeParse(body).success).toBe(true);
    expect(body.error.message).not.toContain("kkkkk");
  });

  it("maps an over-long value onto its input with a fixed message", async () => {
    const h = harness({ STAY_SESSION: untouchable, STAY_REGISTRY: untouchable as Env["STAY_REGISTRY"] });
    const long = "Q".repeat(255);
    const travelers = await h.request("PUT", `/api/stays/${SAMPLE_STAY_ID}/travelers`, {
      travelers: [{ room: 0, type: "adult", values: { first_name: "Ada" } }, { room: 0, type: "adult", values: { last_name: long } }],
    });
    expect(travelers.status).toBe(400);
    const tBody = (await travelers.json()) as ApiErrorBody;
    expect(tBody.error.fields).toEqual({ "t1.last_name": "Use at most 254 characters." });
    expect(JSON.stringify(tBody)).not.toContain("QQQ");
    const contact = await h.request("PUT", `/api/stays/${SAMPLE_STAY_ID}/contact`, { values: { email: long } });
    expect(((await contact.json()) as ApiErrorBody).error.fields).toEqual({ "c.email": "Use at most 254 characters." });
  });

  it("refuses a whitespace-only prebook body and an oversized body", async () => {
    const h = harness({ STAY_SESSION: untouchable, STAY_REGISTRY: untouchable as Env["STAY_REGISTRY"] });
    expect((await h.request("POST", `/api/stays/${SAMPLE_STAY_ID}/prebook`, undefined, "   ")).status).toBe(400);
    const huge = await h.request("PUT", `/api/stays/${SAMPLE_STAY_ID}/contact`, undefined, JSON.stringify({ values: { a: "x".repeat(MAX_STAY_BODY_BYTES) } }));
    expect(huge.status).toBe(400);
    expect(huge.headers.get("Cache-Control")).toBe("no-store");
  });

  it("requires a session", async () => {
    const res = await createApp().request("https://example.com/api/stays", { method: "POST", body: "{}" }, stubEnv());
    expect(res.status).toBe(401);
  });
});

describe("create against the stay object interface", () => {
  it("creates a stay: owner digest and unbound search id to the object, 201, fixture mark, slot kept until the hold lapses", async () => {
    const sid = newSid();
    const view = await boundView(sid, { stayId: "11111111-2222-4333-8444-555555555555", expiresAt: new Date(T0 + 30 * 60_000).toISOString() });
    const stay = fakeStay({ create: async () => ok(view, 201) });
    const h = harness({ STAY_SESSION: stay.ns }, sid);
    const res = await h.request("POST", "/api/stays", await createBody(sid));
    expect(res.status).toBe(201);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(res.headers.get("X-Night-Desk-Fixture")).toBe("1");
    expect(StayViewSchema.parse(((await res.json()) as { data: unknown }).data)).toEqual(view);

    expect(stay.names).toEqual(["11111111-2222-4333-8444-555555555555"]);
    const cmd = stay.calls[0]?.args[0] as CreateStayCommand;
    expect(cmd.ownerDigest).toBe(await sessionDigest(sid));
    expect(cmd.ownerDigest).not.toContain(sid);
    expect(cmd.partnerSearchId).toBe("nd-search-0001");
    expect(cmd.stayId).toBe("11111111-2222-4333-8444-555555555555");
    expect(cmd.correlationId).toBe(res.headers.get("X-Correlation-Id"));

    // The slot now lasts until the hold's expiry, not the provisional two minutes.
    const registry = await registryFor(sid);
    for (const id of ["x", "y"]) expect(await registry.reserve(id, T0 + PROVISIONAL_HOLD_MS + 1)).toEqual({ ok: true });
    expect(await registry.reserve("z", T0 + PROVISIONAL_HOLD_MS + 1)).toMatchObject({ ok: false });
  });

  it("releases the slot when the create fails, so failures never exhaust the session", async () => {
    const sid = newSid();
    const stay = fakeStay({
      create: async () => ({ ok: false, status: 409, error: { code: "offer_unavailable", message: "That room is no longer available.", correlationId: "x" } }),
    });
    const h = harness({ STAY_SESSION: stay.ns }, sid);
    for (let i = 0; i < 4; i += 1) {
      const res = await h.request("POST", "/api/stays", await createBody(sid));
      expect(res.status).toBe(409);
      const error = await errorOf(res);
      expect(error.code).toBe("offer_unavailable");
      expect(error.correlationId).toBe(res.headers.get("X-Correlation-Id"));
      expect(res.headers.get("Cache-Control")).toBe("no-store");
    }
    expect(stay.calls).toHaveLength(4);
  });

  it("keeps the slot counted when the object reports that the cart outcome is unknown", async () => {
    const sid = newSid();
    const stay = fakeStay({
      create: async () => ({
        ok: false,
        status: 504,
        error: { code: "partner_timeout", message: "The line went quiet.", correlationId: "x" },
        holdUnknown: true,
      }),
    });
    const h = harness({ STAY_SESSION: stay.ns }, sid);
    for (let i = 0; i < 3; i += 1) expect((await h.request("POST", "/api/stays", await createBody(sid))).status).toBe(504);
    const fourth = await h.request("POST", "/api/stays", await createBody(sid));
    expect(fourth.status).toBe(429);
    expect((await errorOf(fourth)).code).toBe("too_many_stays");
    expect(stay.calls).toHaveLength(3);
  });

  it("treats a holdUnknown that is not a boolean as a broken reply and keeps the slot counted", async () => {
    const sid = newSid();
    const stay = fakeStay({
      create: async () =>
        ({
          ok: false,
          status: 504,
          error: { code: "partner_timeout", message: "The line went quiet.", correlationId: "x" },
          holdUnknown: "true",
        }) as unknown as StayResult,
    });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const h = harness({ STAY_SESSION: stay.ns }, sid);
    for (let i = 0; i < 3; i += 1) expect((await h.request("POST", "/api/stays", await createBody(sid))).status).toBe(500);
    expect((await h.request("POST", "/api/stays", await createBody(sid))).status).toBe(429);
    log.mockRestore();
  });

  it("answers 500 when the stay object throws and keeps the slot counted, since the hold may exist", async () => {
    const sid = newSid();
    const stay = fakeStay({
      create: async () => {
        throw new Error("object reset");
      },
    });
    const h = harness({ STAY_SESSION: stay.ns }, sid);
    for (let i = 0; i < 3; i += 1) {
      const res = await h.request("POST", "/api/stays", await createBody(sid));
      expect(res.status).toBe(500);
      expect((await errorOf(res)).code).toBe("internal");
    }
    const fourth = await h.request("POST", "/api/stays", await createBody(sid));
    expect(fourth.status).toBe(429);
    expect((await errorOf(fourth)).code).toBe("too_many_stays");
    expect(stay.calls).toHaveLength(3);
  });

  it("still answers 201 when the registry cannot record the expiry, keeping the provisional slot", async () => {
    const sid = newSid();
    const view = await boundView(sid, { stayId: "11111111-2222-4333-8444-555555555555", expiresAt: new Date(T0 + 30 * 60_000).toISOString() });
    const stay = fakeStay({ create: async () => ok(view, 201) });
    const registryCalls: string[] = [];
    const real = env.STAY_REGISTRY;
    const flaky = {
      idFromName: (name: string) => real.idFromName(name),
      get: (id: DurableObjectId) => {
        const stub = real.get(id);
        return {
          reserve: (...a: [string, number]) => (registryCalls.push("reserve"), stub.reserve(...a)),
          setExpiry: async () => {
            registryCalls.push("setExpiry");
            throw new Error("registry reset");
          },
          close: (...a: [string, number]) => (registryCalls.push("close"), stub.close(...a)),
        };
      },
    } as unknown as Env["STAY_REGISTRY"];
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const h = harness({ STAY_SESSION: stay.ns, STAY_REGISTRY: flaky }, sid);
    const res = await h.request("POST", "/api/stays", await createBody(sid));
    expect(res.status).toBe(201);
    expect(registryCalls).toEqual(["reserve", "setExpiry", "setExpiry"]);
    expect(log.mock.calls.map((c) => String(c[0])).join(" ")).toContain("stay_registry_failure");
    // The slot is still held provisionally.
    const registry = await registryFor(sid);
    for (const id of ["x", "y"]) expect(await registry.reserve(id, T0 + 1000)).toEqual({ ok: true });
    expect(await registry.reserve("z", T0 + 1000)).toMatchObject({ ok: false });
    log.mockRestore();
  });

  it("never sends a view with keys outside the shared schema", async () => {
    const sid = newSid();
    const leaky = { ...(await boundView(sid)), shoppingId: "nd-fixture-cart.happy" } as unknown as StayView;
    const stay = fakeStay({ get: async () => ok(leaky) });
    const h = harness({ STAY_SESSION: stay.ns }, sid);
    const res = await h.request("GET", `/api/stays/${SAMPLE_STAY_ID}`);
    expect(res.status).toBe(500);
    expect(await res.text()).not.toContain("nd-fixture-cart");
  });

  it("never sends a view of another stay or with a search id this session cannot use", async () => {
    const sid = newSid();
    const other = await boundView(sid, { stayId: "21111111-2222-4333-8444-555555555555" });
    const foreign = sampleStayView();
    const stay = fakeStay({ get: async () => ok(other), prebook: async () => ok(foreign) });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const h = harness({ STAY_SESSION: stay.ns }, sid);
    expect((await h.request("GET", `/api/stays/${SAMPLE_STAY_ID}`)).status).toBe(500);
    expect((await h.request("POST", `/api/stays/${SAMPLE_STAY_ID}/prebook`)).status).toBe(500);
    log.mockRestore();
  });

  it("keeps the slot counted when a create answers a malformed view", async () => {
    const sid = newSid();
    const stay = fakeStay({ create: async () => ok({ ...(await boundView(sid)), state: "teleported" } as unknown as StayView, 201) });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const h = harness({ STAY_SESSION: stay.ns }, sid);
    for (let i = 0; i < 3; i += 1) expect((await h.request("POST", "/api/stays", await createBody(sid))).status).toBe(500);
    expect((await h.request("POST", "/api/stays", await createBody(sid))).status).toBe(429);
    log.mockRestore();
  });

  it("answers 404, not 400, for a bad body sent to another session's stay", async () => {
    const stay = fakeStay({ get: async () => ({ ok: false, status: 404, error: { code: "not_found", message: "No such door on this floor.", correlationId: "x" } }) });
    const h = harness({ STAY_SESSION: stay.ns });
    const res = await h.request("PUT", `/api/stays/${SAMPLE_STAY_ID}/contact`, { values: { email: 7 } });
    expect(res.status).toBe(404);
  });

  it("keeps the slot counted and answers 500 when create replies with something that is not a result", async () => {
    const sid = newSid();
    const stay = fakeStay({ create: async () => ({}) as unknown as StayResult });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const h = harness({ STAY_SESSION: stay.ns }, sid);
    for (let i = 0; i < 3; i += 1) expect((await h.request("POST", "/api/stays", await createBody(sid))).status).toBe(500);
    expect((await h.request("POST", "/api/stays", await createBody(sid))).status).toBe(429);
    log.mockRestore();
  });
  it("answers 404 for a malformed id before looking at an oversized body", async () => {
    const h = harness({ STAY_SESSION: untouchable, STAY_REGISTRY: untouchable as Env["STAY_REGISTRY"] });
    const res = await h.request("PUT", "/api/stays/nope/contact", undefined, JSON.stringify({ values: { a: "x".repeat(MAX_STAY_BODY_BYTES) } }));
    expect(res.status).toBe(404);
  });
});

describe("routes over the stay object interface", () => {
  it("passes the owner digest, body and correlation id, and wraps fields", async () => {
    const sid = newSid();
    const view = await boundView(sid);
    const stay = fakeStay({
      get: async () => ok(view),
      fields: async () => ({ ok: true, status: 200, data: [{ key: "first_name", label: "Given name", scope: "traveler", required: true, type: "text", maxLength: 60, autocomplete: "given-name" }], fixture: false }),
      saveTravelers: async () => ok(view),
      saveContact: async () => ok(view),
      prebook: async () => ok(view),
      acknowledge: async () => ok(view),
    });
    const h = harness({ STAY_SESSION: stay.ns }, sid);
    const owner = await sessionDigest(h.sid);
    const base = `/api/stays/${SAMPLE_STAY_ID}`;

    const fields = await h.request("GET", `${base}/fields`);
    expect(fields.status).toBe(200);
    expect(fields.headers.get("X-Night-Desk-Fixture")).toBeNull();
    expect(((await fields.json()) as { data: { fields: unknown[] } }).data.fields).toHaveLength(1);

    const responses = [
      await h.request("GET", base),
      await h.request("PUT", `${base}/travelers`, { travelers: [{ room: 0, type: "adult", values: { first_name: "Ada" } }] }),
      await h.request("PUT", `${base}/contact`, { values: { email: "ada@example.test" } }),
      await h.request("POST", `${base}/prebook`, undefined, ""),
      await h.request("POST", `${base}/prebook`, {}),
      await h.request("POST", `${base}/acknowledge-price`, { total: { amount: 48600, currency: "USD" } }),
    ];
    for (const res of responses) {
      expect(res.status).toBe(200);
      expect(res.headers.get("Cache-Control")).toBe("no-store");
    }
    expect(new Set(stay.names)).toEqual(new Set([SAMPLE_STAY_ID]));
    expect(stay.calls.map((c) => c.method)).toEqual(["fields", "get", "saveTravelers", "saveContact", "prebook", "prebook", "acknowledge"]);
    for (const call of stay.calls) expect(call.args[0]).toBe(owner);
    expect(stay.calls[2]?.args[1]).toEqual({ travelers: [{ room: 0, type: "adult", values: { first_name: "Ada" } }] });
    expect(stay.calls[2]?.args[2]).toBe(responses[1]?.headers.get("X-Correlation-Id"));
  });

  it("passes field errors and Retry-After through the error envelope", async () => {
    const stay = fakeStay({
      saveContact: async () => ({
        ok: false,
        status: 400,
        error: { code: "invalid_request", message: "Check the marked details.", fields: { "c.email": "Enter a valid email address", "not a key": "dropped" }, correlationId: "x" },
      }),
      prebook: async () => ({ ok: false, status: 429, error: { code: "rate_limited", message: "Too many requests.", correlationId: "x" }, retryAfter: 8 }),
      get: async () => ({ ok: false, status: 404, error: { code: "not_found", message: "No such door on this floor.", correlationId: "x" } }),
    });
    const h = harness({ STAY_SESSION: stay.ns });
    const base = `/api/stays/${SAMPLE_STAY_ID}`;

    const rejected = await h.request("PUT", `${base}/contact`, { values: { email: "nope" } });
    expect(rejected.status).toBe(400);
    const body = (await rejected.json()) as ApiErrorBody;
    expect(ErrorBodySchema.safeParse(body).success).toBe(true);
    expect(body.error.fields).toEqual({ "c.email": "Enter a valid email address" });
    expect(JSON.stringify(body)).not.toContain("nope");

    const busy = await h.request("POST", `${base}/prebook`);
    expect(busy.status).toBe(429);
    expect(busy.headers.get("Retry-After")).toBe("8");
    expect((await errorOf(busy)).retryAfter).toBe(8);

    const gone = await h.request("GET", base);
    expect(gone.status).toBe(404);
    expect(gone.headers.get("Cache-Control")).toBe("no-store");
  });
});

describe("POST /api/stays/:id/payment", () => {
  const base = `/api/stays/${SAMPLE_STAY_ID}/payment`;

  it("passes the owner digest, the strict body and the correlation id to the object, and answers the re-parsed view with no-store", async () => {
    const sid = newSid();
    const view = await boundView(sid);
    const stay = fakeStay({ beginPayment: async () => ok(view) });
    const h = harness({ STAY_SESSION: stay.ns }, sid);
    const res = await h.request("POST", base, { acceptTerms: true });
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(((await res.json()) as { data: StayView }).data).toEqual(view);
    expect(stay.calls).toHaveLength(1);
    expect(stay.calls[0]?.method).toBe("beginPayment");
    expect(stay.calls[0]?.args[0]).toBe(await sessionDigest(sid));
    expect(stay.calls[0]?.args[1]).toEqual({ acceptTerms: true });
    expect(stay.calls[0]?.args[2]).toBe(res.headers.get("X-Correlation-Id"));
  });

  it("calls no stay object for a body outside the schema, a malformed id or a body that is not JSON", async () => {
    const h = harness({ STAY_SESSION: untouchable, STAY_REGISTRY: untouchable as Env["STAY_REGISTRY"] });
    expect((await h.request("POST", `/api/stays/not-a-uuid/payment`, { acceptTerms: true })).status).toBe(404);
    expect((await h.request("POST", base, undefined, "{nope")).status).toBe(400);
    expect((await h.request("POST", base, undefined, "")).status).toBe(400);
  });

  it("answers 404, not 400, for a bad body sent to another session's stay", async () => {
    const stay = fakeStay({ get: async () => ({ ok: false, status: 404, error: { code: "not_found", message: "No such door on this floor.", correlationId: "x" } }) });
    const h = harness({ STAY_SESSION: stay.ns });
    const res = await h.request("POST", base, { acceptTerms: false });
    expect(res.status).toBe(404);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(stay.calls.map((c) => c.method)).toEqual(["get"]);
  });

  it("answers 404 when the object says the stay is another session's", async () => {
    const stay = fakeStay({ beginPayment: async () => ({ ok: false, status: 404, error: { code: "not_found", message: "No such door on this floor.", correlationId: "x" } }) });
    const h = harness({ STAY_SESSION: stay.ns });
    const res = await h.request("POST", base, { acceptTerms: true });
    expect(res.status).toBe(404);
    expect((await errorOf(res)).code).toBe("not_found");
  });

  it("passes invalid_state through, with no-store", async () => {
    const stay = fakeStay({ beginPayment: async () => ({ ok: false, status: 409, error: { code: "invalid_state", message: "This stay is held.", correlationId: "x" } }) });
    const h = harness({ STAY_SESSION: stay.ns });
    const res = await h.request("POST", base, { acceptTerms: true });
    expect(res.status).toBe(409);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await errorOf(res)).toMatchObject({ code: "invalid_state", message: "This stay is held." });
  });

  it("answers 500 and never relays a view that carries a field the schema does not know", async () => {
    const sid = newSid();
    const leaky = { ...(await boundView(sid)), shoppingId: "nd-shop-secret" } as unknown as StayView;
    const stay = fakeStay({ beginPayment: async () => ok(leaky) });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const h = harness({ STAY_SESSION: stay.ns }, sid);
    const res = await h.request("POST", base, { acceptTerms: true });
    expect(res.status).toBe(500);
    expect(await res.text()).not.toContain("nd-shop-secret");
    log.mockRestore();
  });

  it("refuses a body larger than the small-body limit before it reaches the object", async () => {
    const h = harness({ STAY_SESSION: untouchable, STAY_REGISTRY: untouchable as Env["STAY_REGISTRY"] });
    const res = await h.request("POST", base, undefined, JSON.stringify({ acceptTerms: true, pad: "x".repeat(MAX_STAY_BODY_BYTES) }));
    expect(res.status).toBe(400);
  });
});

describe("POST /api/stays/:id/payment with a hosted checkout", () => {
  const base = `/api/stays/${SAMPLE_STAY_ID}/payment`;
  const redirect = { kind: "redirect", url: "https://checkout.stripe.com/c/pay/cs_test_fx_0_usd_30000_5a4c1d2e3b4f4a5b8c6d7e8f9a0b1c2d" } as const;

  it("sends the request's own origin to the object and answers the view with the redirect beside it, never inside it", async () => {
    const sid = newSid();
    const view = await boundView(sid, { state: "paying", payment: { mode: "stripe-test", status: "pending" } });
    const stay = fakeStay({ beginPayment: async () => ({ ...ok(view), redirect }) });
    const h = harness({ STAY_SESSION: stay.ns }, sid);
    const res = await h.request("POST", base, { acceptTerms: true });
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    const body = (await res.json()) as { data: StayView; redirect: unknown };
    expect(body.redirect).toEqual(redirect);
    expect(body.data).toEqual(view);
    expect(JSON.stringify(body.data)).not.toContain("checkout.stripe.com");
    expect(stay.calls[0]?.args[3]).toBe("https://example.com");
  });

  it("answers no redirect member when the object gives none", async () => {
    const sid = newSid();
    const stay = fakeStay({ beginPayment: async () => ok(await boundView(sid)) });
    const h = harness({ STAY_SESSION: stay.ns }, sid);
    expect(Object.keys((await (await h.request("POST", base, { acceptTerms: true })).json()) as object)).toEqual(["data"]);
  });

  it.each([
    ["another origin", { kind: "redirect", url: "https://evil.example/c/pay/x" }],
    ["a look-alike host", { kind: "redirect", url: "https://checkout.stripe.com.evil.example/x" }],
    ["credentials in the URL", { kind: "redirect", url: "https://user:pw@checkout.stripe.com/x" }],
    ["plain http", { kind: "redirect", url: "http://checkout.stripe.com/x" }],
    ["an unknown member", { ...redirect, extra: 1 }],
  ])("answers 500 and sends nobody to %s", async (_name, bad) => {
    const sid = newSid();
    const stay = fakeStay({ beginPayment: async () => ({ ...ok(await boundView(sid)), redirect: bad as typeof redirect }) });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const h = harness({ STAY_SESSION: stay.ns }, sid);
    const res = await h.request("POST", base, { acceptTerms: true });
    expect(res.status).toBe(500);
    expect(await res.text()).not.toContain("evil.example");
    log.mockRestore();
  });
});

describe.each(["check", "restart"] as const)("POST /api/stays/:id/payment/%s", (action) => {
  const path = `/api/stays/${SAMPLE_STAY_ID}/payment/${action}`;
  const method = action === "check" ? "checkPayment" : "restartPayment";

  it("passes the owner digest and the correlation id to the object for an empty object or no body, and answers the re-parsed view with no-store", async () => {
    for (const [body, raw] of [[{}, undefined], [undefined, ""]] as const) {
      const sid = newSid();
      const view = await boundView(sid, { state: "booking", payment: { mode: "stripe-test", status: "paid" } });
      const stay = fakeStay({ [method]: async () => ok(view) });
      const h = harness({ STAY_SESSION: stay.ns }, sid);
      const res = await h.request("POST", path, body, raw);
      expect(res.status).toBe(200);
      expect(res.headers.get("Cache-Control")).toBe("no-store");
      expect(await res.json()).toEqual({ data: view });
      expect(stay.calls).toHaveLength(1);
      expect(stay.calls[0]?.method).toBe(method);
      expect(stay.calls[0]?.args[0]).toBe(await sessionDigest(sid));
      expect(stay.calls[0]?.args[1]).toBe(res.headers.get("X-Correlation-Id"));
    }
  });

  it("calls no stay object for a body outside the schema, a body that is not JSON or a malformed id", async () => {
    const h = harness({ STAY_SESSION: untouchable, STAY_REGISTRY: untouchable as Env["STAY_REGISTRY"] });
    expect((await h.request("POST", `/api/stays/not-a-uuid/payment/${action}`, {})).status).toBe(404);
    expect((await h.request("POST", path, undefined, "{nope")).status).toBe(400);
    expect((await h.request("POST", path, { paid: true })).status).toBe(400);
  });

  it("answers 404 for a bad body sent to another session's stay, and for a stay the object says is not this session's", async () => {
    const gone = { ok: false, status: 404, error: { code: "not_found", message: "No such door on this floor.", correlationId: "x" } } as const;
    const stay = fakeStay({ get: async () => gone });
    const h = harness({ STAY_SESSION: stay.ns });
    expect((await h.request("POST", path, { paid: true })).status).toBe(404);
    const other = fakeStay({ [method]: async () => gone });
    expect((await harness({ STAY_SESSION: other.ns }).request("POST", path, {})).status).toBe(404);
  });

  it("passes invalid_state and a gateway failure through with their fixed messages, never relaying a view with an unknown field", async () => {
    const stay = fakeStay({ [method]: async () => ({ ok: false, status: 502, error: { code: "partner_unavailable", message: "The desk could not check the payment yet. Wait a minute, then check again.", correlationId: "x" } }) });
    const res = await harness({ STAY_SESSION: stay.ns }).request("POST", path, {});
    expect(res.status).toBe(502);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await errorOf(res)).toMatchObject({ code: "partner_unavailable" });

    const sid = newSid();
    const leaky = { ...(await boundView(sid)), stripeSessionId: "cs_test_secret" } as unknown as StayView;
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const bad = fakeStay({ [method]: async () => ok(leaky) });
    const out = await harness({ STAY_SESSION: bad.ns }, sid).request("POST", path, {});
    expect(out.status).toBe(500);
    expect(await out.text()).not.toContain("cs_test_secret");
    log.mockRestore();
  });
});

describe("OpenAPI", () => {
  it("lists the payment route", () => {
    const doc = buildOpenApiDocument() as { paths: Record<string, Record<string, unknown>>; components: { schemas: Record<string, unknown> } };
    expect(Object.keys(doc.paths["/api/stays/{id}/payment"] ?? {})).toEqual(["post"]);
    expect(doc.components.schemas).toHaveProperty("BeginPaymentRequest");
  });

  it("lists the payment check and restart routes and the redirect shape", () => {
    const doc = buildOpenApiDocument() as { paths: Record<string, Record<string, unknown>>; components: { schemas: Record<string, unknown> } };
    expect(Object.keys(doc.paths["/api/stays/{id}/payment/check"] ?? {})).toEqual(["post"]);
    expect(Object.keys(doc.paths["/api/stays/{id}/payment/restart"] ?? {})).toEqual(["post"]);
    for (const name of ["CheckPaymentRequest", "RestartPaymentRequest", "PaymentRedirect"]) expect(doc.components.schemas).toHaveProperty(name);
  });

  it("lists the seven stay routes with their methods", () => {
    const doc = buildOpenApiDocument() as { paths: Record<string, Record<string, unknown>>; components: { schemas: Record<string, unknown> } };
    expect(Object.keys(doc.paths["/api/stays"] ?? {})).toEqual(["post"]);
    const methods: Record<string, string> = {
      "/api/stays/{id}": "get",
      "/api/stays/{id}/fields": "get",
      "/api/stays/{id}/travelers": "put",
      "/api/stays/{id}/contact": "put",
      "/api/stays/{id}/prebook": "post",
      "/api/stays/{id}/acknowledge-price": "post",
    };
    for (const path of STAY_PATHS) expect(Object.keys(doc.paths[path] ?? {})).toEqual([methods[path]]);
    for (const name of ["StayView", "CreateStayRequest", "SaveTravelersRequest", "SaveContactRequest", "AcknowledgePriceRequest", "FieldsResponse"]) {
      expect(doc.components.schemas).toHaveProperty(name);
    }
    // Limits the zod refinements enforce are published too.
    expect(JSON.stringify(doc.components.schemas.SaveContactRequest)).toContain('"maxProperties":40');
    expect(JSON.stringify(doc.components.schemas.ErrorBody)).toContain('"maxProperties":50');
    const create = (doc.paths["/api/stays"]?.post as { responses: Record<string, unknown> }).responses;
    expect(Object.keys(create)).toEqual(expect.arrayContaining(["201", "400", "409", "410", "429"]));
  });
});
