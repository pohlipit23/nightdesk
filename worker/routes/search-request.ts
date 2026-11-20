import { resolveCurrency } from "../../shared/currency";
import { createSearchRequestSchema, type SearchRequest } from "../../shared/schemas/search";
import { earliestTodayIso, parseIsoDate } from "../../shared/search-request-rules";
import type { SearchCriteria } from "../lib/search-binding";
import type { HotelContext } from "../partner/normalize";
import type { PartnerSearchBody } from "../partner/schemas";
import { invalidRequest, type Ctx } from "./respond";

export interface ReadSearch {
  body: PartnerSearchBody;
  currency: string;
  hotelContext: HotelContext;
  /** Bound into the issued search id, so a stay can only repeat these dates, this party and this currency. */
  criteria: SearchCriteria;
}

const DAY_MS = 86_400_000;

export function toPartnerBody(req: SearchRequest): PartnerSearchBody {
  const filter: Record<string, unknown> = {};
  // The partner key is `priceMax` (HotelSearchFilter on https://developers.altovo.io); an unknown key is silently ignored.
  if (req.filter?.priceMax !== undefined) filter.priceMax = req.filter.priceMax;
  if (req.filter?.stars !== undefined) filter.stars = req.filter.stars;
  if (req.filter?.name !== undefined) filter.name = req.filter.name;
  return {
    location_id: req.location.id,
    location_type: req.location.type,
    check_in_date: req.checkIn,
    check_out_date: req.checkOut,
    rooms: req.rooms.map((r) => ({ adults: r.adults, children: r.children })),
    ...(req.page === undefined ? {} : { page: req.page }),
    ...(req.perPage === undefined ? {} : { per_page: req.perPage }),
    ...(req.sort === undefined ? {} : { sort: req.sort }),
    ...(Object.keys(filter).length > 0 ? { filter } : {}),
  };
}

// Validates the strict request before any partner call. Returns the 400 response on failure.
export async function readSearchRequest(c: Ctx): Promise<ReadSearch | Response> {
  const raw: unknown = await c.req.json().catch(() => undefined);
  const today = earliestTodayIso(c.get("clock").now());
  const parsed = createSearchRequestSchema(() => today).safeParse(raw);
  if (!parsed.success) return invalidRequest(c, parsed.error);
  const req = parsed.data;
  const currency = resolveCurrency(req.currency);
  const checkIn = parseIsoDate(req.checkIn);
  const checkOut = parseIsoDate(req.checkOut);
  const nights = checkIn === undefined || checkOut === undefined ? 1 : Math.round((checkOut - checkIn) / DAY_MS);
  const criteria: SearchCriteria = {
    checkIn: req.checkIn,
    checkOut: req.checkOut,
    rooms: req.rooms.map((r) => ({ adults: r.adults, children: [...(r.children ?? [])] })),
    currency,
  };
  return { body: toPartnerBody(req), currency, hotelContext: { currency, nights }, criteria };
}
