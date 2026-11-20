import { describe, expect, it, vi } from "vitest";
import type { RoomsResponse } from "../../../shared/schemas/offer";
import type { ImagesResponse, PropertyContent } from "../../../shared/schemas/property";
import { ApiClientError, createApiClient } from "./client";
import { createPropertyApi } from "./property";

const content: PropertyContent = {
  id: "nd-h-1001",
  name: "Alder Quay Hotel",
  stars: 4,
  type: "hotel",
  address: "12 Quay Lane, Brindle Bay",
  coordinates: { lat: 51.4802, lon: -3.1801 },
  checkIn: "15:00",
  checkOut: "11:00",
  descriptions: { rooms: "Quiet rooms." },
  amenities: ["Lift"],
  fees: { mandatory: ["A cleaning fee of 12.00 per stay."], optional: [] },
  onsitePayments: { currency: "USD", types: ["Credit card"] },
  policies: [],
  guestRating: { overall: 8.6, count: 412 },
};

const images: ImagesResponse = {
  images: [{ id: "img-1", urls: { md: "https://img.example/1-md.jpg" }, caption: null }],
  hasMore: true,
  totalCount: 9,
};

const rooms: RoomsResponse = {
  offers: [
    {
      id: "offer-1",
      total: { amount: 41237, currency: "USD" },
      tax: null,
      refundable: true,
      freeCancellation: true,
      freeCancellationDeadline: "2026-12-08T18:00:00Z",
      cancellations: [{ from: "2026-12-08T18:00:00Z", to: null, fee: { amount: 41237, currency: "USD" } }],
      valueAdds: [],
      rooms: [
        {
          idx: 0,
          name: "Garden Twin",
          boardBasis: null,
          boardCode: null,
          beds: ["2 single beds"],
          occupancy: 2,
          areaSqm: null,
          amenities: [],
          images: [],
          propertyRoomId: "r-1",
        },
      ],
    },
  ],
  boardLabels: {},
};

function setup(respond: () => Response) {
  const calls: { url: string; init: RequestInit | undefined }[] = [];
  const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), init });
    return respond();
  }) as unknown as typeof fetch;
  const client = createApiClient({ fetchImpl, getToken: async () => "tok", siteKey: "site" });
  return { api: createPropertyApi(client.apiFetch), calls };
}

const ok = (data: unknown) => () => Response.json({ data });
const fail = (status: number, error: Record<string, unknown>) => () =>
  Response.json({ error: { message: "m", correlationId: "c1", ...error } }, { status });

async function caught(promise: Promise<unknown>): Promise<ApiClientError> {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(ApiClientError);
  return error as ApiClientError;
}

describe("getProperty", () => {
  it("gets the content and unwraps it", async () => {
    const { api, calls } = setup(ok(content));
    expect(await api.getProperty("nd-h-1001")).toEqual(content);
    expect(calls.map((c) => c.url)).toEqual(["/api/properties/nd-h-1001"]);
    expect(calls[0]?.init?.method).toBe("GET");
  });

  it("encodes the id so it stays one path segment", async () => {
    const { api, calls } = setup(ok(content));
    await api.getProperty("a/b?c#d e");
    expect(calls[0]?.url).toBe("/api/properties/a%2Fb%3Fc%23d%20e");
  });

  it("refuses a dot segment without a request", async () => {
    const { api, calls } = setup(ok(content));
    for (const id of ["", ".", ".."]) expect((await caught(api.getProperty(id))).body.code).toBe("invalid_request");
    expect(calls).toHaveLength(0);
  });

  it("refuses an id with a lone surrogate without a request", async () => {
    const { api, calls } = setup(ok(content));
    expect((await caught(api.getProperty("a\uD800b"))).body.code).toBe("invalid_request");
    expect((await caught(api.getRooms("s\uDC00", "nd-h-1001", "USD"))).body.code).toBe("invalid_request");
    expect(calls).toHaveLength(0);
  });

  it("throws partner_contract for a 200 whose body is not JSON", async () => {
    for (const body of ["<html>ok</html>", ""]) {
      const { api } = setup(() => new Response(body, { status: 200 }));
      expect((await caught(api.getProperty("nd-h-1001"))).body.code).toBe("partner_contract");
    }
  });

  it("passes an abort through unchanged", async () => {
    const abort = new DOMException("Aborted", "AbortError");
    const fetchImpl = (async () => {
      throw abort;
    }) as unknown as typeof fetch;
    const client = createApiClient({ fetchImpl, getToken: async () => "tok", siteKey: "site" });
    const error = await createPropertyApi(client.apiFetch).getProperty("nd-h-1001").catch((e: unknown) => e);
    expect(error).toBe(abort);
  });

  it("passes an abort with a caller-chosen SyntaxError reason through unchanged", async () => {
    const controller = new AbortController();
    const reason = new SyntaxError("stop");
    const fetchImpl = (async () => {
      controller.abort(reason);
      throw reason;
    }) as unknown as typeof fetch;
    const client = createApiClient({ fetchImpl, getToken: async () => "tok", siteKey: "site" });
    const error = await createPropertyApi(client.apiFetch)
      .getProperty("nd-h-1001", controller.signal)
      .catch((e: unknown) => e);
    expect(error).toBe(reason);
  });

  it("rejects with the abort reason when the client turned an aborted error body into another error", async () => {
    const controller = new AbortController();
    const fetchImpl = (async () => {
      controller.abort();
      return new Response("<html>gateway</html>", { status: 502 });
    }) as unknown as typeof fetch;
    const client = createApiClient({ fetchImpl, getToken: async () => "tok", siteKey: "site" });
    const error = await createPropertyApi(client.apiFetch)
      .getRooms("s.1", "nd-h-1001", "USD", controller.signal)
      .catch((e: unknown) => e);
    expect(error).toBe(controller.signal.reason);
  });

  it("passes the abort signal to fetch", async () => {
    const { api, calls } = setup(ok(content));
    const controller = new AbortController();
    await api.getProperty("nd-h-1001", controller.signal);
    expect(calls[0]?.init?.signal).toBe(controller.signal);
  });

  it("passes not_found through", async () => {
    const { api } = setup(fail(404, { code: "not_found" }));
    const error = await caught(api.getProperty("nd-fixture-404"));
    expect(error.body.code).toBe("not_found");
    expect(error.status).toBe(404);
  });

  it("throws partner_contract for a body that does not match the schema", async () => {
    for (const body of [{ data: { ...content, fees: [] } }, { data: null }, content, null]) {
      const { api } = setup(() => Response.json(body));
      const error = await caught(api.getProperty("nd-h-1001"));
      expect(error.body.code).toBe("partner_contract");
    }
  });
});

describe("getPropertyImages", () => {
  it("asks for one page with the Worker's default page size", async () => {
    const { api, calls } = setup(ok(images));
    expect(await api.getPropertyImages("nd-h-1001", 2)).toEqual(images);
    expect(calls[0]?.url).toBe("/api/properties/nd-h-1001/images?page=2");
  });

  it("passes rate_limited with retryAfter through", async () => {
    const { api } = setup(fail(429, { code: "rate_limited", retryAfter: 7 }));
    const error = await caught(api.getPropertyImages("nd-h-1001", 1));
    expect(error.body).toMatchObject({ code: "rate_limited", retryAfter: 7 });
  });

  it("throws partner_contract for a bad page", async () => {
    const { api } = setup(ok({ ...images, hasMore: "yes" }));
    expect((await caught(api.getPropertyImages("nd-h-1001", 1))).body.code).toBe("partner_contract");
  });
});

describe("getRooms", () => {
  it("sends the searchId exactly as given, with the property and currency in the query", async () => {
    const { api, calls } = setup(ok(rooms));
    const searchId = "eyJhbGciOi.Jz-dW_IiOi.Js0001";
    expect(await api.getRooms(searchId, "nd-h-1001", "EUR")).toEqual(rooms);
    expect(calls[0]?.url).toBe(`/api/search/${searchId}/rooms?propertyId=nd-h-1001&currency=EUR`);
  });

  it("encodes every segment and query value", async () => {
    const { api, calls } = setup(ok(rooms));
    await api.getRooms("a+b/c=", "id&x=1", "US D");
    expect(calls[0]?.url).toBe("/api/search/a%2Bb%2Fc%3D/rooms?propertyId=id%26x%3D1&currency=US+D");
  });

  it("refuses a query value with a lone surrogate without a request", async () => {
    const { api, calls } = setup(ok(rooms));
    expect((await caught(api.getRooms("s.1", "nd\uD800", "USD"))).body.code).toBe("invalid_request");
    expect(calls).toHaveLength(0);
  });

  it("passes search_expired through", async () => {
    const { api } = setup(fail(410, { code: "search_expired" }));
    const error = await caught(api.getRooms("s.1", "nd-h-1001", "USD"));
    expect(error.body.code).toBe("search_expired");
    expect(error.status).toBe(410);
  });

  it("passes rate_limited with retryAfter through", async () => {
    const { api } = setup(fail(429, { code: "rate_limited", retryAfter: 12 }));
    const error = await caught(api.getRooms("s.1", "nd-h-1001", "USD"));
    expect(error.body).toMatchObject({ code: "rate_limited", retryAfter: 12 });
  });

  it("throws partner_contract for offers that do not match the schema", async () => {
    const { api } = setup(ok({ offers: [{ id: "x" }], boardLabels: {} }));
    expect((await caught(api.getRooms("s.1", "nd-h-1001", "USD"))).body.code).toBe("partner_contract");
  });
});
