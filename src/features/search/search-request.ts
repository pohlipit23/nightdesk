// The search request built from the URL state (R04.8.5). Filters and sort go to the partner; nothing is
// filtered or sorted in the browser.
import type { SearchRequest } from "../../../shared/schemas/search";
import type { SearchState } from "../../lib/handoff/search-url";

/** Hotels per page, for polling and for "Show more hotels" (R04.7.5). */
export const PAGE_SIZE = 20;

/**
 * Maps the state one to one. `filter` only when the state has a filter value, with exactly those keys
 * (P04.10); `priceMax` is already the whole-stay price in major units of the search currency. `currency`
 * and `sort` only when set. The stream request has no `page` or `perPage`.
 */
export function toSearchRequest(state: SearchState, page?: number, perPage?: number): SearchRequest {
  const req: SearchRequest = {
    location: { id: state.location.id, type: state.location.type },
    checkIn: state.checkIn,
    checkOut: state.checkOut,
    rooms: state.rooms.map((room) => ({ adults: room.adults, children: [...room.children] })),
  };
  if (page !== undefined) req.page = page;
  if (perPage !== undefined) req.perPage = perPage;
  if (state.currency !== undefined) req.currency = state.currency;
  if (state.sort !== undefined) req.sort = state.sort;
  const filter: NonNullable<SearchRequest["filter"]> = {};
  if (state.filter?.stars !== undefined) filter.stars = [...state.filter.stars];
  if (state.filter?.priceMax !== undefined) filter.priceMax = state.filter.priceMax;
  if (state.filter?.name !== undefined) filter.name = state.filter.name;
  if (Object.keys(filter).length > 0) req.filter = filter;
  return req;
}
