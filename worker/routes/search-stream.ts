import { IDLE_TIMEOUT_MS, createStreamProxy } from "../partner/stream";
import { normalizeHotel } from "../partner/normalize";
import { realTimers } from "../partner/partner-client";
import { PartnerFailureError, type PartnerStream } from "../partner/schemas";
import { newCorrelationId } from "../lib/errors";
import { LANGUAGE, guarded, type Ctx } from "./respond";
import { readSearchRequest } from "./search-request";

// Waits for the first upstream chunk so a failure before it can still be a JSON error response.
async function withFirstChunk(upstream: PartnerStream): Promise<PartnerStream> {
  const reader = upstream.body.getReader();
  let timer: unknown;
  const timeout = new Promise<never>((_, reject) => {
    timer = realTimers.set(() => reject(new PartnerFailureError({ kind: "timeout" })), IDLE_TIMEOUT_MS);
  });
  let first: ReadableStreamReadResult<Uint8Array>;
  try {
    first = await Promise.race([reader.read(), timeout]);
  } catch (err) {
    upstream.abort();
    reader.cancel().catch(() => undefined);
    throw err instanceof PartnerFailureError ? err : new PartnerFailureError({ kind: "network" });
  } finally {
    realTimers.clear(timer);
  }
  if (first.done) {
    upstream.abort();
    throw new PartnerFailureError({ kind: "network" });
  }
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(first.value);
    },
    async pull(controller) {
      const next = await reader.read();
      if (next.done) controller.close();
      else controller.enqueue(next.value);
    },
    cancel(reason) {
      return reader.cancel(reason);
    },
  });
  return { body, abort: () => upstream.abort() };
}

export async function postSearchStream(c: Ctx): Promise<Response> {
  const read = await readSearchRequest(c);
  if (read instanceof Response) return read;
  return guarded(
    c,
    "search_stream",
    async () => {
      const upstream = await c.get("client").searchStream(read.body, { language: LANGUAGE, currency: read.currency });
      const ready = await withFirstChunk(upstream);
      const stream = createStreamProxy({
        upstream: ready,
        timers: realTimers,
        normalizeHotel: (input) => normalizeHotel(input, read.hotelContext),
        genId: () => c.get("correlationId") ?? newCorrelationId(),
      });
      return new Response(stream, {
        headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-store" },
      });
    },
    { searchContext: true },
  );
}
