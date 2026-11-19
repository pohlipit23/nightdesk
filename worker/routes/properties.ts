import { ImagesQuerySchema, ImagesResponseSchema, PropertyParamsSchema } from "../../shared/schemas/property";
import { buildCacheKey, putCached, readFresh, resolveProperty } from "../lib/cache";
import { normalizeImages } from "../partner/normalize";
import { LANGUAGE, dataResponse, guarded, invalidRequest, parseStored, type Ctx } from "./respond";

export async function getProperty(c: Ctx): Promise<Response> {
  const params = PropertyParamsSchema.safeParse({ id: c.req.param("id") });
  if (!params.success) return invalidRequest(c, params.error);
  const { id } = params.data;
  const key = buildCacheKey("property", { id, language: LANGUAGE });

  return guarded(c, "property", async () => {
    const { content, stale } = await resolveProperty(c.get("cache"), c.get("client"), key, c.get("clock"), {
      id,
      ctx: { language: LANGUAGE },
    });
    return dataResponse(content, { headers: stale ? { "X-Night-Desk-Stale": "1" } : {} });
  });
}

export async function getPropertyImages(c: Ctx): Promise<Response> {
  const params = PropertyParamsSchema.safeParse({ id: c.req.param("id") });
  if (!params.success) return invalidRequest(c, params.error);
  const page = c.req.query("page");
  const perPage = c.req.query("perPage");
  const query = ImagesQuerySchema.safeParse({
    ...(page === undefined ? {} : { page }),
    ...(perPage === undefined ? {} : { perPage }),
  });
  if (!query.success) return invalidRequest(c, query.error);
  const { id } = params.data;

  const store = c.get("cache");
  const clock = c.get("clock");
  const key = buildCacheKey("images", { id, page: query.data.page, perPage: query.data.perPage, language: LANGUAGE });
  const hit = parseStored(ImagesResponseSchema, await readFresh(store, "images", key, clock));
  if (hit) return dataResponse(hit);

  return guarded(c, "images", async () => {
    const raw = await c.get("client").images(id, query.data.page, query.data.perPage, { language: LANGUAGE });
    const body = normalizeImages(raw, query.data.perPage);
    await putCached(store, "images", key, { body: JSON.stringify(body), fetchedAt: clock.now() });
    return dataResponse(body);
  });
}
