import { normalizeSearchPage } from "../partner/normalize";
import { LANGUAGE, dataResponse, guarded, type Ctx } from "./respond";
import { readSearchRequest } from "./search-request";

// RL_SEARCH is applied by the rate limit middleware, keyed on the session id, before this handler runs.
export async function postSearch(c: Ctx): Promise<Response> {
  const read = await readSearchRequest(c);
  if (read instanceof Response) return read;
  return guarded(c, "search", async () => {
    const page = await c.get("client").search(read.body, { language: LANGUAGE, currency: read.currency });
    return dataResponse(normalizeSearchPage(page, read.hotelContext), { noStore: true });
  });
}
