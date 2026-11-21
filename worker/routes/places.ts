import { MAX_PLACES, PlacesQuerySchema, PlacesResponseSchema } from "../../shared/schemas/place";
import { buildCacheKey, PLACES_CACHE_VERSION, putCached, readFresh } from "../lib/cache";
import { normalizePlaces } from "../partner/normalize";
import { LANGUAGE, dataResponse, guarded, invalidRequest, parseStored, type Ctx } from "./respond";

export async function getPlaces(c: Ctx): Promise<Response> {
  const parsed = PlacesQuerySchema.safeParse({ q: c.req.query("q") });
  if (!parsed.success) return invalidRequest(c, parsed.error);
  const { q } = parsed.data;

  const store = c.get("cache");
  const clock = c.get("clock");
  // `source` keeps an answer cached from the live partner out of fixture mode (and tests), and the other way round.
  const source = c.get("client").isFixture ? "fixture" : "live";
  const key = buildCacheKey("places", { q, language: LANGUAGE, version: PLACES_CACHE_VERSION, source });
  const hit = parseStored(PlacesResponseSchema, await readFresh(store, "places", key, clock));
  if (hit) return dataResponse(hit);

  return guarded(c, "places", async () => {
    const body = normalizePlaces(await c.get("client").places(q, { language: LANGUAGE }), { q, limit: MAX_PLACES });
    await putCached(store, "places", key, { body: JSON.stringify(body), fetchedAt: clock.now() });
    return dataResponse(body);
  });
}
