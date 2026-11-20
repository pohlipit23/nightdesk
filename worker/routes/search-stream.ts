import { createStreamProxy, openStream } from "../partner/stream";
import { normalizeHotel } from "../partner/normalize";
import { realTimers } from "../partner/partner-client";
import { newCorrelationId } from "../lib/errors";
import { bindSearchId } from "../lib/search-binding";
import { LANGUAGE, guarded, type Ctx } from "./respond";
import { readSearchRequest } from "./search-request";

export async function postSearchStream(c: Ctx): Promise<Response> {
  const read = await readSearchRequest(c);
  if (read instanceof Response) return read;
  // No searchContext: this call starts a search, so no partner failure here means a search expired.
  return guarded(c, "search_stream", async () => {
    const upstream = await c.get("client").searchStream(read.body, { language: LANGUAGE, currency: read.currency });
    const ready = await openStream(upstream, realTimers);
    const stream = createStreamProxy({
      upstream: ready,
      timers: realTimers,
      normalizeHotel: (input, currency) => normalizeHotel(input, currency ? { ...read.hotelContext, currency } : read.hotelContext),
      genId: () => c.get("correlationId") ?? newCorrelationId(),
      mapSearchId: (id) => bindSearchId(id, c.get("sid"), c.env.SESSION_SECRET, read.criteria),
    });
    return new Response(stream, {
      headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-store" },
    });
  });
}
