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
/**
 * The pause before every search request after the first. The Worker allows 6 search requests per 10 s
 * per session (`RL_SEARCH` in wrangler.jsonc); one per 2 s stays under it.
 */
export const POLL_INTERVAL_MS = 2_000;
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

/**
 * Case, accents and spacing ignored: "Hôtel  Alder" equals "hotel alder", "Ξενοδοχείο" equals
 * "Ξενοδοχειο". Only the combining diacritical marks (U+0300 to U+036F, the accents of Latin, Greek and
 * Cyrillic) are dropped; other marks can be letters of their own (a Devanagari vowel sign) and stay.
 */
export function sameName(a: string, b: string): boolean {
  const fold = (s: string) =>
    s
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .normalize("NFC")
      .toLowerCase()
      .replace(/\u03c2/g, "\u03c3") // final sigma folds to sigma, as Unicode case folding does
      .trim()
      .replace(/\s+/g, " ");
  return fold(a) === fold(b);
}

/**
 * At most `max` UTF-16 code units (what the shared schemas count), never ending on half a surrogate pair.
 */
export function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  return /[\uD800-\uDBFF]$/.test(cut) ? cut.slice(0, -1) : cut;
}

function containsProperty(page: SearchPage, propertyId: string): boolean {
  return page.results.some((hotel) => hotel.id === propertyId);
}

type Found = { kind: "found"; searchId: string; startedAt: number };

/** One run: the ports, the run's own signal (caller abort or time limit) and its deadline by the clock. */
interface Run {
  port: SearchPort;
  clock: Clock;
  wait: Wait;
  signal: AbortSignal;
  deadline: number;
}

/**
 * Polls one search the way the partner-proxy contract asks: the same request again while `progress < 1`,
 * then the next result page while `hasMore`, one request per POLL_INTERVAL_MS so the session stays
 * inside the Worker's search quota. Stops at the first page that holds the property, and gives
 * `not_found` when the search completes without it or the deadline passes.
 */
async function pollFor(request: SearchRequest, propertyId: string, run: Run): Promise<Found | { kind: "not_found" }> {
  const { port, clock, wait, signal, deadline } = run;
  let page = 1;
  let startedAt: number | null = null;
  for (;;) {
    signal.throwIfAborted();
    if (startedAt !== null) {
      if (clock.now() + POLL_INTERVAL_MS >= deadline) return { kind: "not_found" };
      await wait(POLL_INTERVAL_MS, signal);
      signal.throwIfAborted();
    }
    if (clock.now() >= deadline) return { kind: "not_found" };
    startedAt ??= clock.now();
    const answer = await port.search(page === 1 ? request : { ...request, page }, signal);
    signal.throwIfAborted();
    if (clock.now() > deadline) return { kind: "not_found" };
    if (containsProperty(answer, propertyId)) return { kind: "found", searchId: answer.searchId, startedAt };
    if (answer.progress >= 1) {
      if (!answer.hasMore) return { kind: "not_found" };
      page += 1;
    }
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

type Strategy = (input: PropertySearchInput, run: Run) => Promise<PropertySearchResult>;

async function byPropertyId(input: PropertySearchInput, run: Run): Promise<PropertySearchResult> {
  // Turns itself on only if the shared schema ever admits "property_id" again (owner decision, OQ1).
  const type = LocationTypeSchema.safeParse("property_id");
  if (!type.success) return { kind: "unsearchable" };
  const location = { id: input.propertyId, type: type.data };
  const result = await pollFor(baseRequest(input, location), input.propertyId, run);
  return result.kind === "found" ? { ...result, location: { ...location, name: input.hotelName } } : result;
}

async function byDestination(input: PropertySearchInput, run: Run): Promise<PropertySearchResult> {
  const name = input.hotelName.trim();
  const filterName = clip(name, NAME_FILTER_MAX).trim();
  // Without a name the search cannot be limited to this hotel; an unfiltered destination search would
  // page through other hotels and then say no rooms are left without having looked.
  if (filterName === "") return { kind: "unsearchable" };
  let locations: SearchState["location"][];
  if (input.location !== null) {
    locations = [input.location];
  } else {
    // No destination to re-run (a shared link): look the hotel up as a place of its own. The places
    // endpoint returns destinations only, so this finds a hotel only when a place carries its exact name;
    // otherwise the page says it cannot be searched on its own (R05.8.4, OQ1).
    const q = clip(name, PLACES_QUERY_MAX).trim();
    if (q.length < PLACES_QUERY_MIN) return { kind: "unsearchable" };
    const { places } = await run.port.places(q, run.signal);
    run.signal.throwIfAborted();
    if (run.clock.now() >= run.deadline) return { kind: "not_found" };
    // Place names are not unique: every distinct matching place is tried, in the order returned.
    const seen = new Set<string>();
    locations = places
      .filter((p) => sameName(p.name, name))
      .filter((p) => {
        const key = JSON.stringify([p.id, p.locationType]);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .map((p) => ({ id: p.id, type: p.locationType, name: p.name }));
    if (locations.length === 0) return { kind: "unsearchable" };
  }
  for (const [index, location] of locations.entries()) {
    if (index > 0) {
      // The next destination is a new search: keep to the same request pace and the same deadline.
      if (run.clock.now() + POLL_INTERVAL_MS >= run.deadline) return { kind: "not_found" };
      await run.wait(POLL_INTERVAL_MS, run.signal);
      run.signal.throwIfAborted();
    }
    const request = baseRequest(input, { id: location.id, type: location.type });
    request.filter = { name: filterName };
    const result = await pollFor(request, input.propertyId, run);
    if (result.kind === "found") return { ...result, location };
  }
  return { kind: "not_found" };
}

const STRATEGIES: Readonly<Record<SearchStrategy, Strategy>> = {
  "property-id": byPropertyId,
  destination: byDestination,
};

const TIMED_OUT = Symbol("property search timed out");

/**
 * Searches the same dates, party and currency for this property alone. Resolves `found` with the new
 * `searchId`, its start time (the injected clock at the first search request) and the location searched;
 * `not_found` when the search completes without the property or when 45 s pass (lookup and polls
 * together, a request in flight included); `unsearchable` when no strategy can search it. Rejects with
 * the signal's reason on abort, and passes API errors on.
 */
export async function runPropertySearch(
  input: PropertySearchInput,
  port: SearchPort,
  clock: Clock,
  wait: Wait = waitFor,
): Promise<PropertySearchResult> {
  input.signal.throwIfAborted();
  const controller = new AbortController();
  const onAbort = () => controller.abort(input.signal.reason);
  input.signal.addEventListener("abort", onAbort, { once: true });
  // The clock bounds the run between requests; this timer also ends a request still in flight.
  const timer = setTimeout(() => controller.abort(TIMED_OUT), PROPERTY_SEARCH_TIMEOUT_MS);
  const run: Run = { port, clock, wait, signal: controller.signal, deadline: clock.now() + PROPERTY_SEARCH_TIMEOUT_MS };
  // A port call that does not watch its signal (the client waiting on a session, say) must not hold
  // the run past an abort or the deadline: race the strategy against the run's own signal.
  const aborted = new Promise<never>((_resolve, reject) => {
    controller.signal.addEventListener("abort", () => reject(controller.signal.reason), { once: true });
  });
  aborted.catch(() => {});
  const work = STRATEGIES[SEARCH_STRATEGY](input, run);
  work.catch(() => {}); // a strategy left behind by the race may still reject later
  try {
    return await Promise.race([work, aborted]);
  } catch (error) {
    if (!input.signal.aborted && controller.signal.reason === TIMED_OUT) return { kind: "not_found" };
    throw error;
  } finally {
    clearTimeout(timer);
    input.signal.removeEventListener("abort", onAbort);
  }
}
