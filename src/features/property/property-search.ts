// The property-limited search behind "Search again" and Check rates (R05.7.3, R05.8.2). Partner-proxy
// R5.16 rejects `property_id` (OQ1, owner decision), so the default strategy re-runs a destination search
// with the hotel name as a filter and polls until the property appears. The strategy is chosen here only.
import { LocationTypeSchema } from "../../../shared/schemas/place";
import type { SearchPage, SearchRequest } from "../../../shared/schemas/search";
import type { SearchState } from "../../lib/handoff/search-url";
import type { Clock, PropertySearchInput, PropertySearchResult, SearchPort } from "./types";

export type SearchStrategy = "property-id" | "destination";

/** "destination" until the owner decides OQ1. */
export const SEARCH_STRATEGY: SearchStrategy = "destination";

/** The search gives up after this long with `not_found`, the same limit as the hall's search timeout. */
export const PROPERTY_SEARCH_TIMEOUT_MS = 45_000;
/** The pause between two polls of the same request while `progress < 1`. */
export const POLL_INTERVAL_MS = 1_000;
/** `filter.name` limit of `SearchRequestShape`. */
const NAME_FILTER_MAX = 80;
/** `PlacesQuerySchema` limits. */
const PLACES_QUERY_MIN = 3;
const PLACES_QUERY_MAX = 80;

/** Waits `ms`, or rejects with the signal's reason when it aborts first. */
export type Wait = (ms: number, signal: AbortSignal) => Promise<void>;

export const waitFor: Wait = (ms, signal) =>
  new Promise<void>((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason);
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });

/** Case, accents and spacing ignored: "Hôtel  Alder" equals "hotel alder". */
export function sameName(a: string, b: string): boolean {
  const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim().replace(/\s+/g, " ");
  return fold(a) === fold(b);
}

/** At most `max` code points, never splitting a surrogate pair. */
function clip(text: string, max: number): string {
  return Array.from(text).slice(0, max).join("");
}

function containsProperty(page: SearchPage, propertyId: string): boolean {
  return page.results.some((hotel) => hotel.id === propertyId);
}

type Found = { kind: "found"; searchId: string; startedAt: number };

/**
 * Polls one search the way the partner-proxy contract asks: the same request again while `progress < 1`,
 * then the next result page while `hasMore`. Stops at the first page that holds the property, and gives
 * `not_found` when the search completes without it or the time limit passes.
 */
async function pollFor(
  request: SearchRequest,
  propertyId: string,
  port: SearchPort,
  clock: Clock,
  signal: AbortSignal,
  wait: Wait,
): Promise<Found | { kind: "not_found" }> {
  const startedAt = clock.now();
  const deadline = startedAt + PROPERTY_SEARCH_TIMEOUT_MS;
  let page = 1;
  for (;;) {
    signal.throwIfAborted();
    if (clock.now() >= deadline) return { kind: "not_found" };
    const answer = await port.search(page === 1 ? request : { ...request, page }, signal);
    signal.throwIfAborted();
    if (containsProperty(answer, propertyId)) return { kind: "found", searchId: answer.searchId, startedAt };
    if (answer.progress >= 1) {
      if (!answer.hasMore) return { kind: "not_found" };
      page += 1;
      continue;
    }
    if (clock.now() + POLL_INTERVAL_MS >= deadline) return { kind: "not_found" };
    await wait(POLL_INTERVAL_MS, signal);
  }
}

function baseRequest(input: PropertySearchInput, location: SearchRequest["location"]): SearchRequest {
  return {
    location,
    checkIn: input.checkIn,
    checkOut: input.checkOut,
    rooms: input.rooms.map((room) => ({ adults: room.adults, children: [...room.children] })),
    currency: input.currency,
  };
}

async function byPropertyId(input: PropertySearchInput, port: SearchPort, clock: Clock, wait: Wait): Promise<PropertySearchResult> {
  // Turns itself on only if the shared schema ever admits "property_id" again (owner decision, OQ1).
  const type = LocationTypeSchema.safeParse("property_id");
  if (!type.success) return { kind: "unsearchable" };
  const location = { id: input.propertyId, type: type.data };
  const result = await pollFor(baseRequest(input, location), input.propertyId, port, clock, input.signal, wait);
  return result.kind === "found" ? { ...result, location: { ...location, name: input.hotelName } } : result;
}

async function byDestination(input: PropertySearchInput, port: SearchPort, clock: Clock, wait: Wait): Promise<PropertySearchResult> {
  const name = input.hotelName.trim();
  let location: SearchState["location"] | null = input.location;
  if (location === null) {
    // No destination to re-run (a shared link): look the hotel up as a place of its own.
    const q = clip(name, PLACES_QUERY_MAX).trim();
    if (Array.from(q).length < PLACES_QUERY_MIN) return { kind: "unsearchable" };
    const { places } = await port.places(q, input.signal);
    input.signal.throwIfAborted();
    const place = places.find((p) => sameName(p.name, name));
    if (!place) return { kind: "unsearchable" };
    location = { id: place.id, type: place.locationType, name: place.name };
  }
  const request = baseRequest(input, { id: location.id, type: location.type });
  const filterName = clip(name, NAME_FILTER_MAX).trim();
  if (filterName !== "") request.filter = { name: filterName };
  const result = await pollFor(request, input.propertyId, port, clock, input.signal, wait);
  return result.kind === "found" ? { ...result, location } : result;
}

/**
 * Searches the same dates, party and currency for this property alone. Resolves `found` with the new
 * `searchId`, its start time (the injected clock at the first request) and the location searched;
 * `not_found` when the search completes without the property or gives up after 45 s; `unsearchable`
 * when no strategy can search it. Rejects with the signal's reason on abort, and passes API errors on.
 */
export async function runPropertySearch(
  input: PropertySearchInput,
  port: SearchPort,
  clock: Clock,
  wait: Wait = waitFor,
): Promise<PropertySearchResult> {
  input.signal.throwIfAborted();
  return SEARCH_STRATEGY === "property-id" ? byPropertyId(input, port, clock, wait) : byDestination(input, port, clock, wait);
}
