// The Destination lookup: GET /api/places?q=. The only places code that calls the network (through apiFetch).
import { z } from "zod";
import { PlacesResponseSchema } from "../../../shared/schemas/place";
import type { Place } from "../../../shared/schemas/place";
import { apiFetch } from "./client";

/** At most this many places are listed (R04.1.3). */
export const MAX_PLACES = 8;
/** The Worker accepts a query of 3 to 80 characters after trimming. */
export const MIN_PLACES_QUERY = 3;
export const MAX_PLACES_QUERY = 80;

const PlacesEnvelopeSchema = z.object({ data: PlacesResponseSchema });

type Fetcher = <T>(path: string, init?: RequestInit) => Promise<T>;

/**
 * The places matching `q`, in the order the response gave them. Rows with a blank id or name are dropped
 * (they could not be chosen or shown), a repeated id keeps its first row, and at most MAX_PLACES are kept.
 * Rejects with the ApiClientError of a failed request, or an Error for a body that is not a places list.
 */
export async function fetchPlaces(q: string, signal: AbortSignal, get: Fetcher = apiFetch): Promise<Place[]> {
  const query = Array.from(q.trim()).slice(0, MAX_PLACES_QUERY).join("");
  const body = await get<unknown>(`/api/places?q=${encodeURIComponent(query)}`, { signal });
  const parsed = PlacesEnvelopeSchema.safeParse(body);
  if (!parsed.success) throw new Error("The places response was not a list of places.");
  const seen = new Set<string>();
  const places: Place[] = [];
  for (const place of parsed.data.data.places) {
    if (place.id.trim() === "" || place.name.trim() === "" || seen.has(place.id)) continue;
    seen.add(place.id);
    places.push(place);
    if (places.length === MAX_PLACES) break;
  }
  return places;
}
