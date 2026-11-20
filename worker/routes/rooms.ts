import { resolveCurrency } from "../../shared/currency";
import { RoomsParamsSchema, RoomsQuerySchema } from "../../shared/schemas/offer";
import { unbindSearchId } from "../lib/search-binding";
import { normalizeRooms } from "../partner/normalize";
import { LANGUAGE, dataResponse, guarded, invalidRequest, respondFailure, type Ctx } from "./respond";

// Offers are never cached. Prices and availability change within minutes.
export async function getRooms(c: Ctx): Promise<Response> {
  const params = RoomsParamsSchema.safeParse({ searchId: c.req.param("searchId") });
  if (!params.success) return invalidRequest(c, params.error);
  const propertyId = c.req.query("propertyId");
  const currencyParam = c.req.query("currency");
  const query = RoomsQuerySchema.safeParse({
    ...(propertyId === undefined ? {} : { propertyId }),
    ...(currencyParam === undefined ? {} : { currency: currencyParam }),
  });
  if (!query.success) return invalidRequest(c, query.error);
  const currency = resolveCurrency(query.data.currency);
  // A search id this session was not given looks the same as an expired one.
  const partnerSearchId = await unbindSearchId(params.data.searchId, c.get("sid"), c.env.SESSION_SECRET);
  if (partnerSearchId === undefined) {
    return respondFailure(c, { kind: "http", status: 404 }, "rooms", { searchContext: true });
  }
  return guarded(
    c,
    "rooms",
    async () => {
      const raw = await c.get("client").rooms(partnerSearchId, query.data.propertyId, { language: LANGUAGE, currency });
      return dataResponse(normalizeRooms(raw, currency), { noStore: true });
    },
    { searchContext: true },
  );
}
