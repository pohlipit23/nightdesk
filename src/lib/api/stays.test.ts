import { describe, expect, expectTypeOf, it, vi } from "vitest";
import type { SupportedCurrency } from "../../../shared/currency";
import { SAMPLE_STAY_ID, sampleStayView } from "../../../shared/testing/stay-view";
import { ApiClientError, createApiClient } from "./client";
import { createStaysApi, type CreateStayInput } from "./stays";

interface Sent {
  url: string;
  method: string;
  body: unknown;
  contentType: string | null;
  signal: AbortSignal | null | undefined;
}

function setup(respond: () => Response) {
  const sent: Sent[] = [];
  const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    sent.push({
      url: String(input),
      method: init?.method ?? "GET",
      body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
      contentType: new Headers(init?.headers).get("content-type"),
      signal: init?.signal,
    });
    return respond();
  }) as unknown as typeof fetch;
  const client = createApiClient({ fetchImpl, getToken: async () => "tok", siteKey: "site" });
  return { api: createStaysApi(client.apiFetch), sent };
}

const view = sampleStayView();
const okView = () => Response.json({ data: view });

const input: CreateStayInput = {
  propertyId: "nd-h-1001",
  searchId: "nd-search-0001.sig",
  offerId: "nd-offer-1",
  search: { checkIn: "2026-12-10", checkOut: "2026-12-12", rooms: [{ adults: 2, children: [7] }], currency: "USD" },
};

describe("stays client", () => {
  it("createStay posts the brief 05 shape and returns the parsed view", async () => {
    const { api, sent } = setup(() => Response.json({ data: view }, { status: 201 }));
    expect(await api.createStay(input)).toEqual(view);
    expect(sent).toEqual([{ url: "/api/stays", method: "POST", body: input, contentType: "application/json", signal: undefined }]);
  });

  it("CreateStayInput is exactly brief 05's CreateStayInput", () => {
    // Copied from the property-and-key-rack design (Ports): the two must stay interchangeable.
    interface Brief05CreateStayInput {
      propertyId: string;
      searchId: string;
      offerId: string;
      search: { checkIn: string; checkOut: string; rooms: { adults: number; children: number[] }[]; currency: SupportedCurrency };
    }
    expectTypeOf<CreateStayInput>().toEqualTypeOf<Brief05CreateStayInput>();
  });

  it("getStay reads the stay by id and passes the abort signal", async () => {
    const { api, sent } = setup(okView);
    const controller = new AbortController();
    expect(await api.getStay(SAMPLE_STAY_ID, controller.signal)).toEqual(view);
    expect(sent[0]).toMatchObject({ url: `/api/stays/${SAMPLE_STAY_ID}`, method: "GET", signal: controller.signal });
  });

  it("refuses an id that is not a stay id without a request, so it cannot re-aim the path", async () => {
    const { api, sent } = setup(okView);
    for (const id of ["..", "../session", "a/b", SAMPLE_STAY_ID.toUpperCase()]) {
      await expect(api.getStay(id)).rejects.toMatchObject({ status: 404, body: { code: "not_found" } });
      await expect(api.prebook(id)).rejects.toBeInstanceOf(ApiClientError);
    }
    expect(sent).toEqual([]);
  });

  it("turns a non-JSON success body and a failed connection into ApiClientError, and lets aborts through", async () => {
    const { api } = setup(() => new Response("<html>", { status: 200 }));
    await expect(api.getStay(SAMPLE_STAY_ID)).rejects.toMatchObject({ body: { code: "internal" } });
    const offline = createStaysApi(async () => {
      throw new TypeError("Failed to fetch");
    });
    await expect(offline.getStay(SAMPLE_STAY_ID)).rejects.toBeInstanceOf(ApiClientError);
    const aborted = createStaysApi(async () => {
      throw new DOMException("aborted", "AbortError");
    });
    await expect(aborted.getStay(SAMPLE_STAY_ID)).rejects.toMatchObject({ name: "AbortError" });
  });

  it("getStayFields unwraps the field list", async () => {
    const fields = [{ key: "first_name", label: "Given name", scope: "traveler", required: true, type: "text", maxLength: 60, autocomplete: "given-name" }];
    const { api, sent } = setup(() => Response.json({ data: { fields } }));
    expect(await api.getStayFields(SAMPLE_STAY_ID)).toEqual(fields);
    expect(sent[0]?.url).toBe(`/api/stays/${SAMPLE_STAY_ID}/fields`);
  });

  it("sends travelers, contact, prebook and acknowledgement with the right method and body", async () => {
    const { api, sent } = setup(okView);
    const travelers = [{ room: 0, type: "adult" as const, values: { first_name: "Ada" } }];
    await api.saveTravelers(SAMPLE_STAY_ID, travelers);
    await api.saveContact(SAMPLE_STAY_ID, { values: { email: "ada@example.test" } });
    await api.prebook(SAMPLE_STAY_ID);
    await api.acknowledgePrice(SAMPLE_STAY_ID, { amount: 52000, currency: "USD" });
    expect(sent.map(({ url, method, body, contentType }) => ({ url, method, body, contentType }))).toEqual([
      { url: `/api/stays/${SAMPLE_STAY_ID}/travelers`, method: "PUT", body: { travelers }, contentType: "application/json" },
      { url: `/api/stays/${SAMPLE_STAY_ID}/contact`, method: "PUT", body: { values: { email: "ada@example.test" } }, contentType: "application/json" },
      { url: `/api/stays/${SAMPLE_STAY_ID}/prebook`, method: "POST", body: {}, contentType: "application/json" },
      { url: `/api/stays/${SAMPLE_STAY_ID}/acknowledge-price`, method: "POST", body: { total: { amount: 52000, currency: "USD" } }, contentType: "application/json" },
    ]);
  });

  it("startPayment posts exactly {acceptTerms: true} and returns the parsed view", async () => {
    const booking = sampleStayView({ state: "booking", payment: { mode: "test-balance", status: "paid" } });
    const { api, sent } = setup(() => Response.json({ data: booking }));
    expect(await api.startPayment(SAMPLE_STAY_ID)).toEqual(booking);
    expect(sent).toEqual([
      { url: `/api/stays/${SAMPLE_STAY_ID}/payment`, method: "POST", body: { acceptTerms: true }, contentType: "application/json", signal: undefined },
    ]);
  });

  it("startPayment refuses a bad id without a request, a view for another stay, and carries a 409 as ApiClientError", async () => {
    const { api, sent } = setup(() => Response.json({ error: { code: "invalid_state", message: "m", correlationId: "c1" } }, { status: 409 }));
    await expect(api.startPayment("../session")).rejects.toMatchObject({ status: 404, body: { code: "not_found" } });
    expect(sent).toEqual([]);
    await expect(api.startPayment(SAMPLE_STAY_ID)).rejects.toMatchObject({ status: 409, body: { code: "invalid_state" } });
    const other = setup(() => Response.json({ data: sampleStayView({ stayId: "ffffffff-2222-4333-8444-555555555555" }) }));
    await expect(other.api.startPayment(SAMPLE_STAY_ID)).rejects.toMatchObject({ body: { code: "internal" } });
  });

  it("beginPayment posts {acceptTerms: true} and returns the view with the checkout redirect beside it", async () => {
    const paying = sampleStayView({ state: "paying", payment: { mode: "stripe-test", status: "pending" } });
    const redirect = { kind: "redirect", url: "https://checkout.stripe.com/c/pay/cs_test_fx_paid" };
    const { api, sent } = setup(() => Response.json({ data: paying, redirect }));
    expect(await api.beginPayment(SAMPLE_STAY_ID)).toEqual({ view: paying, redirect });
    expect(sent).toEqual([
      { url: `/api/stays/${SAMPLE_STAY_ID}/payment`, method: "POST", body: { acceptTerms: true }, contentType: "application/json", signal: undefined },
    ]);
  });

  it("beginPayment reads no redirect as none, and refuses a redirect to any other origin, a bad id and another stay's view", async () => {
    const booking = sampleStayView({ state: "booking", payment: { mode: "test-balance", status: "paid" } });
    expect(await setup(() => Response.json({ data: booking })).api.beginPayment(SAMPLE_STAY_ID)).toEqual({ view: booking, redirect: null });
    for (const url of ["https://checkout.stripe.com.evil.test/x", "http://checkout.stripe.com/x", "https://pay.example.test/x"]) {
      const bad = setup(() => Response.json({ data: booking, redirect: { kind: "redirect", url } }));
      await expect(bad.api.beginPayment(SAMPLE_STAY_ID)).rejects.toMatchObject({ body: { code: "internal" } });
    }
    const { api, sent } = setup(() => Response.json({ data: booking }));
    await expect(api.beginPayment("../session")).rejects.toMatchObject({ status: 404, body: { code: "not_found" } });
    expect(sent).toEqual([]);
    const other = setup(() => Response.json({ data: sampleStayView({ stayId: "ffffffff-2222-4333-8444-555555555555" }) }));
    await expect(other.api.beginPayment(SAMPLE_STAY_ID)).rejects.toMatchObject({ body: { code: "internal" } });
  });

  it("checkPayment and restartPayment post an empty body to their own paths and return the parsed view", async () => {
    const next = sampleStayView({ state: "booking", payment: { mode: "stripe-test", status: "paid" } });
    const { api, sent } = setup(() => Response.json({ data: next }));
    expect(await api.checkPayment(SAMPLE_STAY_ID)).toEqual(next);
    expect(await api.restartPayment(SAMPLE_STAY_ID)).toEqual(next);
    expect(sent.map(({ url, method, body, contentType }) => ({ url, method, body, contentType }))).toEqual([
      { url: `/api/stays/${SAMPLE_STAY_ID}/payment/check`, method: "POST", body: {}, contentType: "application/json" },
      { url: `/api/stays/${SAMPLE_STAY_ID}/payment/restart`, method: "POST", body: {}, contentType: "application/json" },
    ]);
    await expect(api.checkPayment("../session")).rejects.toMatchObject({ status: 404 });
    expect(sent).toHaveLength(2);
  });

  it("sends trimmed values, as the rules check them", async () => {
    const { api, sent } = setup(okView);
    await api.saveTravelers(SAMPLE_STAY_ID, [{ room: 0, type: "adult", values: { first_name: "  Ada " } }]);
    await api.saveContact(SAMPLE_STAY_ID, { values: { email: ` ${"e".repeat(240)}@example.test ` } });
    expect(sent[0]?.body).toEqual({ travelers: [{ room: 0, type: "adult", values: { first_name: "Ada" } }] });
    expect(sent[1]?.body).toEqual({ values: { email: `${"e".repeat(240)}@example.test` } });
  });

  it("rejects a view for another stay than the one asked for", async () => {
    const { api } = setup(() => Response.json({ data: sampleStayView({ stayId: "ffffffff-2222-4333-8444-555555555555" }) }));
    await expect(api.getStay(SAMPLE_STAY_ID)).rejects.toMatchObject({ body: { code: "internal" } });
    await expect(api.prebook(SAMPLE_STAY_ID)).rejects.toMatchObject({ body: { code: "internal" } });
  });

  it("keeps a custom abort reason", async () => {
    const reason = new TypeError("left the page");
    const controller = new AbortController();
    const api = createStaysApi(async () => {
      controller.abort(reason);
      throw reason;
    });
    await expect(api.getStay(SAMPLE_STAY_ID, controller.signal)).rejects.toBe(reason);
  });

  it("throws ApiClientError carrying the field map", async () => {
    const error = { code: "invalid_request", message: "Check the marked details.", fields: { "c.email": "Enter a valid email address" }, correlationId: "c1" };
    const { api } = setup(() => Response.json({ error }, { status: 400 }));
    const err = await api.saveContact(SAMPLE_STAY_ID, { values: { email: "x" } }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiClientError);
    expect((err as ApiClientError).status).toBe(400);
    expect((err as ApiClientError).body.fields).toEqual({ "c.email": "Enter a valid email address" });
  });

  it("throws ApiClientError with retryAfter on 429 and too_many_stays", async () => {
    const error = { code: "too_many_stays", message: "m", retryAfter: 91, correlationId: "c1" };
    const { api } = setup(() => Response.json({ error }, { status: 429 }));
    await expect(api.createStay(input)).rejects.toMatchObject({ status: 429, body: { code: "too_many_stays", retryAfter: 91 } });
  });

  it("treats a body that does not match the shared schema as an internal failure", async () => {
    for (const body of [{}, { data: { ...view, shoppingId: "x" } }, { data: { ...view, state: "teleported" } }]) {
      const { api } = setup(() => Response.json(body));
      await expect(api.getStay(SAMPLE_STAY_ID)).rejects.toMatchObject({ body: { code: "internal" } });
    }
  });
});
