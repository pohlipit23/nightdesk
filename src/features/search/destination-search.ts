// The pure part of the destination page's search door (.kiro/specs/destination-pages-seo, design component 6): the
// draft with the city fixed, the address Knock goes to, and the stay the sample hotel links carry.
import type { City } from "../../../shared/destinations/cities";
import { hotelHref, resultsHref } from "../../lib/handoff/hotel-nav-state";
import type { SearchState } from "../../lib/handoff/search-url";
import { draftFrom, toState } from "./form-draft";
import type { FormDraft } from "./form-draft";

/** The city as a search location: its partner place id, `place_id`, and its name. */
export const cityLocation = (city: Pick<City, "placeId" | "name">): SearchState["location"] => ({
  id: city.placeId,
  type: "place_id",
  name: city.name,
});

/** One room, two adults, no dates: the search door's own start, with the place already chosen. */
export const destinationDraft = (city: Pick<City, "placeId" | "name">): FormDraft => draftFrom({ location: cityLocation(city) });

/** `/results?...` for a valid draft against `todayIso`, else null. */
export function destinationHref(draft: FormDraft, todayIso: string): string | null {
  const result = toState(draft, todayIso);
  return result.ok ? resultsHref(result.state) : null;
}

/**
 * The stay a sample hotel's link carries once the draft holds valid dates: the dates, and the rooms when they are
 * valid too. No location, so the room door reads it as a partial search and shows Check rates filled in. Null while
 * the dates are missing or not valid, so the link stays the article's own `/hotel/<id>`.
 */
export function stayForCards(draft: FormDraft, todayIso: string): Partial<SearchState> | null {
  const result = toState(draft, todayIso);
  if (result.ok) return { checkIn: result.state.checkIn, checkOut: result.state.checkOut, rooms: result.state.rooms };
  if (draft.range === null || draft.rangeInvalid || result.datesInvalid) return null;
  return { checkIn: draft.range[0], checkOut: draft.range[1] };
}

/** The link of one sample hotel card for `stay`: `hotelHref` with the stay, or the bare room door. */
export const cardHref = (propertyId: string, stay: Partial<SearchState> | null): string =>
  hotelHref(propertyId, stay ?? {});

interface PressLike {
  defaultPrevented: boolean;
  button: number;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  target: EventTarget | null;
}

/**
 * The path of a press on one of the article's own links that the router should take: a plain left click on a link to
 * a path on this site, opened in place. Null for anything else (a source link, a new tab, a download).
 */
export function inAppPath(event: PressLike): string | null {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return null;
  const target = event.target as Element | null;
  const a = typeof target?.closest === "function" ? target.closest("a[href]") : null;
  if (a === null || a.getAttribute("target") || a.hasAttribute("download")) return null;
  const href = a.getAttribute("href") ?? "";
  return href.startsWith("/") && !href.startsWith("//") ? href : null;
}
