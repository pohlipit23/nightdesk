import fc from "fast-check";
import { describe, expect, it, vi } from "vitest";
import type { ApiErrorCode } from "../../../shared/errors";
import type { Offer } from "../../../shared/schemas/offer";
import { ApiClientError } from "../../lib/api/client";
import { createStayInput, reserve } from "./reserve";
import type { CreateStay, CreateStayInput, OfferView, SearchContext } from "./types";

const offer = { id: "offer-7", total: { amount: 41237, currency: "EUR" } } as Offer;

const view = (over: Partial<OfferView> = {}): OfferView => ({
  offer,
  selectable: true,
  blockedReason: null,
  termsNote: null,
  label: "Garden Twin, USD 412.37 total",
  board: null,
  groupName: "Garden Twin",
  endedDeadline: null,
  ...over,
});

const ctx = (over: Partial<SearchContext> = {}): SearchContext => ({
  state: {
    location: { id: "pl-1", type: "place_id", name: "Brindle Bay" },
    checkIn: "2026-12-08",
    checkOut: "2026-12-11",
    rooms: [
      { adults: 2, children: [4, 9] },
      { adults: 1, children: [] },
    ],
    sort: "price_asc",
    filter: { stars: [4] },
  },
  currency: "EUR",
  searchId: "eyJ.sid-_~x/=+",
  startedAt: 1_000,
  ...over,
});

const apiError = (code: ApiErrorCode, retryAfter?: number) =>
  new ApiClientError({ code, message: code, correlationId: "c", ...(retryAfter === undefined ? {} : { retryAfter }) }, 400);

describe("reserve", () => {
  it("passes the exact input and returns the stay id", async () => {
    const port = vi.fn<CreateStay>(() => Promise.resolve({ stayId: "stay-1" }));
    await expect(reserve(view(), ctx(), "nd-h-1001", port)).resolves.toEqual({ kind: "created", stayId: "stay-1" });
    expect(port).toHaveBeenCalledTimes(1);
    expect(port.mock.calls[0]?.[0]).toStrictEqual({
      propertyId: "nd-h-1001",
      searchId: "eyJ.sid-_~x/=+",
      offerId: "offer-7",
      search: {
        checkIn: "2026-12-08",
        checkOut: "2026-12-11",
        rooms: [
          { adults: 2, children: [4, 9] },
          { adults: 1, children: [] },
        ],
        currency: "EUR",
      },
    } satisfies CreateStayInput);
  });

  it("always sends the context currency, the default included", async () => {
    const port = vi.fn<CreateStay>(() => Promise.resolve({ stayId: "s" }));
    const c = ctx({ currency: "USD" });
    delete c.state.currency;
    await reserve(view(), c, "p", port);
    expect(port.mock.calls[0]?.[0].search.currency).toBe("USD");
  });

  it("does not share the rooms arrays with the context", () => {
    const c = ctx();
    const input = createStayInput(view(), c, "p");
    expect(input.search.rooms).not.toBe(c.state.rooms);
    expect(input.search.rooms[0]?.children).not.toBe(c.state.rooms[0]?.children);
  });

  it("refuses a view that is not selectable without calling the port", async () => {
    const port = vi.fn<CreateStay>();
    await expect(reserve(view({ selectable: false, blockedReason: "non_refundable" }), ctx(), "p", port)).resolves.toEqual({
      kind: "failed",
    });
    await expect(reserve(view({ selectable: false, blockedReason: "expired" }), ctx(), "p", port)).resolves.toEqual({ kind: "expired" });
    expect(port).not.toHaveBeenCalled();
  });

  it.each([
    ["offer_unavailable", { kind: "taken" }],
    ["search_expired", { kind: "expired" }],
    ["invalid_request", { kind: "failed" }],
    ["partner_timeout", { kind: "failed" }],
    ["internal", { kind: "failed" }],
  ] as const)("maps %s", async (code, outcome) => {
    const port: CreateStay = () => Promise.reject(apiError(code));
    await expect(reserve(view(), ctx(), "p", port)).resolves.toEqual(outcome);
  });

  it("maps rate_limited with its retryAfter, and a default when it has none", async () => {
    await expect(reserve(view(), ctx(), "p", () => Promise.reject(apiError("rate_limited", 7.2)))).resolves.toEqual({
      kind: "limited",
      retryAfter: 8,
    });
    await expect(reserve(view(), ctx(), "p", () => Promise.reject(apiError("rate_limited")))).resolves.toEqual({
      kind: "limited",
      retryAfter: 10,
    });
  });

  it("maps too_many_stays with the seconds until a hold lapses", async () => {
    await expect(reserve(view(), ctx(), "p", () => Promise.reject(apiError("too_many_stays", 840)))).resolves.toEqual({
      kind: "too_many",
      retryAfter: 840,
    });
    // A value outside the contract (whole seconds 1 to 3600) gives no time at all, never a made-up one.
    for (const bad of [99_999, 0, -5, 12.5, Number.NaN, undefined]) {
      await expect(reserve(view(), ctx(), "p", () => Promise.reject(apiError("too_many_stays", bad)))).resolves.toEqual({
        kind: "too_many",
        retryAfter: 0,
      });
    }
  });

  it("maps a network failure to failed and never rejects", async () => {
    await expect(reserve(view(), ctx(), "p", () => Promise.reject(new TypeError("Failed to fetch")))).resolves.toEqual({ kind: "failed" });
  });

  it("keeps any searchId byte for byte", async () => {
    await fc.assert(
      fc.asyncProperty(fc.string({ minLength: 1, unit: "binary" }), async (searchId) => {
        const port = vi.fn<CreateStay>(() => Promise.resolve({ stayId: "s" }));
        await reserve(view(), ctx({ searchId }), "p", port);
        expect(port.mock.calls[0]?.[0].searchId).toBe(searchId);
      }),
      { numRuns: 100 },
    );
  });
});
