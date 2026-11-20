import { describe, expect, it, vi } from "vitest";
import type { SearchPage, SearchRequest, StreamFrame } from "../../../shared/schemas/search";
import { ApiClientError, createApiClient } from "./client";
import { createSearchApi, StreamUnavailableError } from "./search";

const req: SearchRequest = {
  location: { id: "nd-place-brindle", type: "place_id" },
  checkIn: "2026-12-10",
  checkOut: "2026-12-13",
  rooms: [{ adults: 2, children: [] }],
};

const enc = new TextEncoder();
const sse = (frame: StreamFrame) => `event: ${frame.type}\ndata: ${JSON.stringify(frame)}\n\n`;

/** A body that hands out the given chunks one read at a time, then ends (or errors). */
function body(chunks: string[], end: "close" | "error" | "hang" = "close") {
  let i = 0;
  let cancelled = false;
  const stream = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        if (i < chunks.length) {
          controller.enqueue(enc.encode(chunks[i++] as string));
          return;
        }
        if (end === "close") controller.close();
        else if (end === "error") controller.error(new TypeError("network lost"));
        else return new Promise<void>(() => undefined);
      },
      cancel() {
        cancelled = true;
      },
    },
    { highWaterMark: 0 },
  );
  return { stream, wasCancelled: () => cancelled };
}

const sseResponse = (stream: ReadableStream<Uint8Array> | null) =>
  new Response(stream, { status: 200, headers: { "content-type": "text/event-stream; charset=utf-8" } });

function api(respond: (input: string, init?: RequestInit) => Response | Promise<Response>) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), ...(init ? { init } : {}) });
    return respond(String(input), init);
  }) as unknown as typeof fetch;
  const client = createApiClient({ fetchImpl, getToken: async () => "tok", siteKey: "site" });
  return { ...createSearchApi(client), calls };
}

const meta: StreamFrame = { type: "meta", searchId: "nd-search-1" };
const results: StreamFrame = {
  type: "results",
  progress: 0.4,
  hotels: [
    {
      id: "h1",
      name: "Alder Quay Hotel",
      stars: 4,
      address: null,
      coordinates: null,
      thumbnail: null,
      guestRating: null,
      nights: 3,
      total: { amount: 48600, currency: "USD" },
      tax: null,
      freeCancellationDeadline: null,
    },
  ],
};
const done: StreamFrame = { type: "done", totalCount: 1 };

describe("streamSearch", () => {
  it("posts the request and delivers frames in order, resolving done", async () => {
    const b = body([sse(meta), sse(results).slice(0, 30), sse(results).slice(30) + sse(done)]);
    const { streamSearch, calls } = api(() => sseResponse(b.stream));
    const frames: StreamFrame[] = [];
    await expect(streamSearch(req, { onFrame: (f) => frames.push(f) }, new AbortController().signal)).resolves.toBe("done");
    expect(frames).toEqual([meta, results, done]);
    expect(calls[0]?.url).toBe("/api/search/stream");
    expect(calls[0]?.init?.method).toBe("POST");
    expect(JSON.parse(String(calls[0]?.init?.body))).toEqual(req);
  });

  it("resolves ended when the body ends without a done frame", async () => {
    const b = body([sse(meta), sse(results)]);
    const { streamSearch } = api(() => sseResponse(b.stream));
    await expect(streamSearch(req, { onFrame: () => undefined }, new AbortController().signal)).resolves.toBe("ended");
  });

  it("resolves ended when the connection breaks after the first frame", async () => {
    const b = body([sse(meta)], "error");
    const { streamSearch } = api(() => sseResponse(b.stream));
    await expect(streamSearch(req, { onFrame: () => undefined }, new AbortController().signal)).resolves.toBe("ended");
  });

  it("throws StreamUnavailableError for a network error before the first frame", async () => {
    const { streamSearch } = api(() => {
      throw new TypeError("Failed to fetch");
    });
    await expect(streamSearch(req, { onFrame: () => undefined }, new AbortController().signal)).rejects.toBeInstanceOf(
      StreamUnavailableError,
    );
  });

  it("throws StreamUnavailableError for a response with no body, or a non-ok one without an ApiError body", async () => {
    const empty = api(() => sseResponse(null));
    await expect(empty.streamSearch(req, { onFrame: () => undefined }, new AbortController().signal)).rejects.toBeInstanceOf(
      StreamUnavailableError,
    );
    const gateway = api(() => new Response("<html>502</html>", { status: 502 }));
    await expect(gateway.streamSearch(req, { onFrame: () => undefined }, new AbortController().signal)).rejects.toBeInstanceOf(
      StreamUnavailableError,
    );
  });

  it("throws StreamUnavailableError when the body breaks before any frame", async () => {
    const b = body([": connected\n\n"], "error");
    const { streamSearch } = api(() => sseResponse(b.stream));
    await expect(streamSearch(req, { onFrame: () => undefined }, new AbortController().signal)).rejects.toBeInstanceOf(
      StreamUnavailableError,
    );
  });

  it("throws StreamUnavailableError for a 200 that is not an event stream", async () => {
    const { streamSearch } = api(() => new Response("<html>hello</html>", { status: 200, headers: { "content-type": "text/html" } }));
    await expect(streamSearch(req, { onFrame: () => undefined }, new AbortController().signal)).rejects.toBeInstanceOf(
      StreamUnavailableError,
    );
  });

  it("resolves ended for an event stream that closes cleanly with no frame", async () => {
    const b = body([": keep-alive\n\n"]);
    const { streamSearch } = api(() => sseResponse(b.stream));
    await expect(streamSearch(req, { onFrame: () => undefined }, new AbortController().signal)).resolves.toBe("ended");
  });

  it("rejects when the frame callback aborts, even on done", async () => {
    const b = body([sse(meta) + sse(done)]);
    const { streamSearch } = api(() => sseResponse(b.stream));
    const ctrl = new AbortController();
    const frames: StreamFrame[] = [];
    const run = streamSearch(req, { onFrame: (f) => (frames.push(f), f.type === "done" && ctrl.abort()) }, ctrl.signal);
    await expect(run).rejects.toBeDefined();
    expect(frames).toEqual([meta, done]);
  });

  it("does not read a body when the caller aborted while the response was awaited", async () => {
    const b = body([sse(meta)], "hang");
    const ctrl = new AbortController();
    const { streamSearch } = api(() => {
      ctrl.abort();
      return sseResponse(b.stream);
    });
    const frames: StreamFrame[] = [];
    await expect(streamSearch(req, { onFrame: (f) => frames.push(f) }, ctrl.signal)).rejects.toBeDefined();
    expect(frames).toEqual([]);
  });

  it("throws ApiClientError for an ApiError response", async () => {
    const { streamSearch } = api(() =>
      Response.json({ error: { code: "rate_limited", message: "m", correlationId: "c", retryAfter: 8 } }, { status: 429 }),
    );
    const err = await streamSearch(req, { onFrame: () => undefined }, new AbortController().signal).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiClientError);
    expect((err as ApiClientError).body.code).toBe("rate_limited");
  });

  it("stops reading on abort and delivers nothing after it", async () => {
    const b = body([sse(meta)], "hang");
    const { streamSearch } = api(() => sseResponse(b.stream));
    const ctrl = new AbortController();
    const frames: StreamFrame[] = [];
    const pending = streamSearch(req, { onFrame: (f) => frames.push(f) }, ctrl.signal);
    await vi.waitFor(() => expect(frames).toHaveLength(1));
    ctrl.abort();
    await expect(pending).rejects.toBeDefined();
    expect(b.wasCancelled()).toBe(true);
    expect(frames).toEqual([meta]);
  });

  it("passes a session failure through instead of reporting the stream unavailable", async () => {
    const fetchImpl = vi.fn(async () =>
      Response.json({ error: { code: "session_required", message: "m", correlationId: "c" } }, { status: 401 }),
    ) as unknown as typeof fetch;
    const client = createApiClient({
      fetchImpl,
      getToken: async () => {
        throw new Error("turnstile_failed");
      },
      siteKey: "s",
    });
    const { streamSearch } = createSearchApi(client);
    await expect(streamSearch(req, { onFrame: () => undefined }, new AbortController().signal)).rejects.toThrow("turnstile_failed");
  });
});

describe("fetchSearchPage", () => {
  const page: SearchPage = {
    searchId: "nd-search-1",
    progress: 1,
    results: [],
    totalCount: 0,
    page: 1,
    perPage: 20,
    hasMore: false,
    ignoredFilters: [],
  };

  it("unwraps { data } and checks the page", async () => {
    const { fetchSearchPage, calls } = api(() => Response.json({ data: page }));
    await expect(fetchSearchPage({ ...req, page: 1, perPage: 20 }, new AbortController().signal)).resolves.toEqual(page);
    expect(calls[0]?.url).toBe("/api/search");
  });

  it("rejects a page that fails the schema as partner_contract", async () => {
    const { fetchSearchPage } = api(() => Response.json({ data: { ...page, progress: 3 } }));
    const err = await fetchSearchPage(req, new AbortController().signal).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiClientError);
    expect((err as ApiClientError).body.code).toBe("partner_contract");
  });

  it("throws the ApiError of a failed request", async () => {
    const { fetchSearchPage } = api(() =>
      Response.json({ error: { code: "partner_unavailable", message: "m", correlationId: "c" } }, { status: 502 }),
    );
    await expect(fetchSearchPage(req, new AbortController().signal)).rejects.toMatchObject({ body: { code: "partner_unavailable" } });
  });
});
