// The search API: the stream (POST /api/search/stream) and one page (POST /api/search). The engine in
// src/features/search/use-hotel-search.ts decides between them (R04.6.2).
import { SearchPageSchema } from "../../../shared/schemas/search";
import type { SearchPage, SearchRequest, StreamFrame } from "../../../shared/schemas/search";
import { ApiClientError, apiFetch, apiFetchResponse, StreamUnavailableError } from "./client";
import type { ApiClient } from "./client";
import { createSseParser } from "./sse";

export { StreamUnavailableError };

export interface StreamCallbacks {
  onFrame: (frame: StreamFrame) => void;
}

/** "done" after a `done` frame; "ended" when the body ended (or broke after the first frame) without one. */
export type StreamEnd = "done" | "ended";

// Errors raised before a request is sent that are about the session, not the transport. They must reach
// the guest as the session states, never as a silent polling fallback.
const SESSION_ERRORS: ReadonlySet<string> = new Set([
  "turnstile_failed",
  "turnstile_expired",
  "turnstile_blocked",
  "turnstile_missing",
]);

function abortError(signal: AbortSignal): unknown {
  return signal.reason;
}

function isPassThrough(error: unknown, signal: AbortSignal): boolean {
  if (signal.aborted) return true;
  if (error instanceof ApiClientError || error instanceof StreamUnavailableError) return true;
  return error instanceof Error && SESSION_ERRORS.has(error.message);
}

export function createSearchApi(client: Pick<ApiClient, "apiFetch" | "apiFetchResponse">) {
  /**
   * Reads the search stream and calls `onFrame` for each valid frame, in order.
   * Before the first frame: throws StreamUnavailableError for a network error, a non-ok response without
   * an ApiError body, a response that is not an event stream, or a body that cannot be read or breaks;
   * throws ApiClientError for an ApiError response. Resolves "done" after a `done` frame, "ended" when the
   * body ends without one. Stops reading on abort and rejects with the abort reason.
   */
  async function streamSearch(req: SearchRequest, cb: StreamCallbacks, signal: AbortSignal): Promise<StreamEnd> {
    if (signal.aborted) throw abortError(signal);
    let res: Response;
    try {
      res = await client.apiFetchResponse("/api/search/stream", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "text/event-stream" },
        body: JSON.stringify(req),
        signal,
      });
    } catch (error) {
      if (signal.aborted) throw abortError(signal);
      if (isPassThrough(error, signal)) throw error;
      throw new StreamUnavailableError("network");
    }
    // A body this function will not read is cancelled, so the connection does not stay open.
    const discard = () => {
      if (res.body && !res.body.locked) void res.body.cancel().catch(() => undefined);
    };
    if (signal.aborted) {
      discard();
      throw abortError(signal);
    }
    // A 200 that is not an event stream (a gateway page) is a transport problem, not results.
    const mediaType = (res.headers.get("content-type") ?? "").split(";")[0]?.trim().toLowerCase();
    if (mediaType !== "text/event-stream") {
      discard();
      throw new StreamUnavailableError("not_event_stream");
    }
    if (!res.body || res.bodyUsed || res.body.locked) throw new StreamUnavailableError("no_body");

    let reader: ReadableStreamDefaultReader<Uint8Array>;
    try {
      reader = res.body.getReader();
    } catch {
      throw new StreamUnavailableError("no_body");
    }
    const parser = createSseParser();
    let framesSeen = 0;
    let finished = false;
    const onAbort = () => {
      void reader.cancel().catch(() => undefined);
    };

    // Returns true once a `done` frame has been delivered. An abort during delivery (a callback that
    // aborts) stops here, so it follows the same contract as an abort during a read.
    const deliver = (frames: StreamFrame[]): boolean => {
      for (const frame of frames) {
        if (signal.aborted) throw abortError(signal);
        framesSeen += 1;
        cb.onFrame(frame);
        if (signal.aborted) throw abortError(signal);
        if (frame.type === "done") return true;
      }
      return false;
    };

    try {
      // Inside the cleanup scope, and checked after adding, so an abort that came while the response was
      // awaited still cancels the reader.
      signal.addEventListener("abort", onAbort, { once: true });
      if (signal.aborted) throw abortError(signal);
      for (;;) {
        let chunk: ReadableStreamReadResult<Uint8Array>;
        try {
          chunk = await reader.read();
        } catch {
          if (signal.aborted) throw abortError(signal);
          if (framesSeen === 0) throw new StreamUnavailableError("read");
          return "ended";
        }
        if (signal.aborted) throw abortError(signal);
        if (chunk.done) {
          finished = true;
          // A clean end of an event stream without done (even with no frame) is the server's answer.
          return deliver(parser.end()) ? "done" : "ended";
        }
        if (deliver(parser.push(chunk.value))) return "done";
      }
    } finally {
      signal.removeEventListener("abort", onAbort);
      if (!finished) void reader.cancel().catch(() => undefined);
      try {
        reader.releaseLock();
      } catch {
        // A read still pending keeps the lock; the cancel above ends it.
      }
    }
  }

  /** One page of results. Unwraps `{ data }` and checks it with SearchPageSchema. */
  async function fetchSearchPage(req: SearchRequest, signal: AbortSignal): Promise<SearchPage> {
    const body = await client.apiFetch<{ data?: unknown }>("/api/search", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(req),
      signal,
    });
    const page = SearchPageSchema.safeParse(body?.data);
    if (!page.success) {
      throw new ApiClientError({ code: "partner_contract", message: "Unexpected search page.", correlationId: "client" }, 200);
    }
    return page.data;
  }

  return { streamSearch, fetchSearchPage };
}

const api = createSearchApi({ apiFetch, apiFetchResponse });
export const streamSearch = api.streamSearch;
export const fetchSearchPage = api.fetchSearchPage;