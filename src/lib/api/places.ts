// The Destination lookup: GET /api/places?q=. The only places code that calls the network (through apiFetch).
import { z } from "zod";
import { MAX_PLACES, PlacesResponseSchema } from "../../../shared/schemas/place";
import type { Place } from "../../../shared/schemas/place";
import { apiFetch } from "./client";

/** At most this many places are listed (R04.1.3). */
export { MAX_PLACES };
/** The Worker accepts a query of 3 to 80 characters after trimming. */
export const MIN_PLACES_QUERY = 3;
export const MAX_PLACES_QUERY = 80;

const PlacesEnvelopeSchema = z.object({ data: PlacesResponseSchema });

type Fetcher = <T>(path: string, init?: RequestInit) => Promise<T>;

/**
 * The trimmed query cut to the Worker's limit. The Worker counts UTF-16 code units (zod `max`), so this
 * does too, without splitting a surrogate pair.
 */
export function placesQuery(q: string): string {
  const trimmed = q.trim();
  if (trimmed.length <= MAX_PLACES_QUERY) return trimmed;
  const cut = trimmed.slice(0, MAX_PLACES_QUERY);
  const last = cut.charCodeAt(cut.length - 1);
  return last >= 0xd800 && last <= 0xdbff ? cut.slice(0, -1) : cut;
}

/** The identity of a place: a city code and an airport code may share an id, so the type is part of it. */
export const placeKey = (place: Pick<Place, "id" | "locationType">): string => `${place.locationType}:${place.id}`;

/**
 * The places matching `q`, in the order the response gave them. Rows with a blank id or name are dropped
 * (they could not be chosen or shown), a repeated place keeps its first row, and at most MAX_PLACES are
 * kept. Rejects with the ApiClientError of a failed request, or an Error for a body that is not a list.
 */
export async function fetchPlaces(q: string, signal: AbortSignal, get: Fetcher = apiFetch): Promise<Place[]> {
  const query = placesQuery(q);
  // URLSearchParams replaces a lone surrogate instead of throwing, as encodeURIComponent would.
  const body = await get<unknown>(`/api/places?${new URLSearchParams({ q: query })}`, { signal });
  const parsed = PlacesEnvelopeSchema.safeParse(body);
  if (!parsed.success) throw new Error("The places response was not a list of places.");
  const seen = new Set<string>();
  const places: Place[] = [];
  for (const place of parsed.data.data.places) {
    const key = placeKey(place);
    if (place.id.trim() === "" || place.name.trim() === "" || seen.has(key)) continue;
    seen.add(key);
    places.push(place);
    if (places.length === MAX_PLACES) break;
  }
  return places;
}
