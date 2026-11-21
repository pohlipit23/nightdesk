import { MAX_PLACES, PlacesQuerySchema, PlacesResponseSchema } from "../../shared/schemas/place";
import { buildCacheKey, putCached, readFresh } from "../lib/cache";
import { normalizePlaces } from "../partner/normalize";
import { LANGUAGE, dataResponse, guarded, invalidRequest, parseStored, type Ctx } from "./respond";

export async function getPlaces(c: Ctx): Promise<Response> {
  const parsed = PlacesQuerySchema.safeParse({ q: c.req.query("q") });
  if (!parsed.success) return invalidRequest(c, parsed.error);
  const { q } = parsed.data;

  const store = c.get("cache");
  const clock = c.get("clock");
  const key = buildCacheKey("places", { q, language: LANGUAGE });
  const hit = parseStored(PlacesResponseSchema, await readFresh(store, "places", key, clock));
  if (hit) return dataResponse(hit);

  return guarded(c, "places", async () => {
    const body = normalizePlaces(await c.get("client").places(q, { language: LANGUAGE }), { q, limit: MAX_PLACES });
    await putCached(store, "places", key, { body: JSON.stringify(body), fetchedAt: clock.now() });
    return dataResponse(body);
  });
}
