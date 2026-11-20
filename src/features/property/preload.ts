// Starts the room door's requests the moment a door opens in the hall, before the lazy route has loaded
// (R05.1.1, R05.9.1). Each entry holds one request's promise (which may already have settled when the
// page claims it): the page claims it once, and an entry nobody claims is dropped (and its request
// aborted) after PRELOAD_TTL_MS. Offers are never cached: nothing here keeps a rooms response after its
// one claim or after the TTL.
import type { SupportedCurrency } from "../../../shared/currency";
import type { RoomsResponse } from "../../../shared/schemas/offer";
import type { ImagesResponse, PropertyContent } from "../../../shared/schemas/property";
import { getProperty, getPropertyImages, getRooms } from "../../lib/api/property";
import type { Clock, PropertyApi } from "./types";

export const PRELOAD_TTL_MS = 10_000;

export type PreloadKind = "content" | "images" | "rooms";

interface Entry {
  promise: Promise<unknown>;
  createdAt: number;
  clock: Clock;
  controller: AbortController;
  timer: ReturnType<typeof setTimeout>;
}

const defaultApi: PropertyApi = { getProperty, getPropertyImages, getRooms };
const systemClock: Clock = { now: () => Date.now() };

const entries = new Map<string, Entry>();

// JSON keeps the parts apart whatever characters the ids hold.
const entryKey = (kind: PreloadKind, key: string): string => JSON.stringify([kind, key]);

/** The claim key of a rooms preload: the same search, property and currency, or no claim. */
export function roomsKey(searchId: string, propertyId: string, currency: string): string {
  return JSON.stringify([searchId, propertyId, currency]);
}

function drop(id: string, entry: Entry): void {
  clearTimeout(entry.timer);
  if (entries.get(id) === entry) entries.delete(id);
}

function isFresh(entry: Entry): boolean {
  return entry.clock.now() - entry.createdAt <= PRELOAD_TTL_MS;
}

function start(kind: PreloadKind, key: string, clock: Clock, request: (signal: AbortSignal) => Promise<unknown>): void {
  const id = entryKey(kind, key);
  const existing = entries.get(id);
  if (existing && isFresh(existing)) return; // one request per kind while one is waiting for its claim
  if (existing) {
    drop(id, existing);
    existing.controller.abort();
  }
  const controller = new AbortController();
  const promise = request(controller.signal);
  // Marks the promise handled: an entry nobody claims must not report an unhandled rejection. The
  // claimer still receives the rejection from the promise itself.
  promise.catch(() => {});
  const entry: Entry = {
    promise,
    createdAt: clock.now(),
    clock,
    controller,
    timer: setTimeout(() => {
      drop(id, entry);
      controller.abort();
    }, PRELOAD_TTL_MS),
  };
  entries.set(id, entry);
}

/**
 * Starts the content, the first image page and, with a `searchId` and `currency`, the offers of that
 * search. Called by `src/app/door-preload.ts` with the `DoorOpened` signal.
 */
export function preloadProperty(
  input: { propertyId: string; searchId?: string; currency?: SupportedCurrency },
  api: PropertyApi = defaultApi,
  clock: Clock = systemClock,
): void {
  const { propertyId, searchId, currency } = input;
  start("content", propertyId, clock, (signal) => api.getProperty(propertyId, signal));
  start("images", propertyId, clock, (signal) => api.getPropertyImages(propertyId, 1, signal));
  if (searchId !== undefined && searchId !== "" && currency !== undefined) {
    start("rooms", roomsKey(searchId, propertyId, currency), clock, (signal) => api.getRooms(searchId, propertyId, currency, signal));
  }
}

/**
 * Takes the preloaded promise of one kind, once. Returns null when nothing was preloaded for that key,
 * when it was already claimed, or when it waited longer than PRELOAD_TTL_MS. `key` is the property id
 * for content and images, and `roomsKey(...)` for rooms. The claimer's `signal` takes the request over:
 * when it aborts (the guest left), so does the preloaded request.
 */
export function claimPreloaded(kind: "content", key: string, signal?: AbortSignal): Promise<PropertyContent> | null;
export function claimPreloaded(kind: "images", key: string, signal?: AbortSignal): Promise<ImagesResponse> | null;
export function claimPreloaded(kind: "rooms", key: string, signal?: AbortSignal): Promise<RoomsResponse> | null;
export function claimPreloaded(kind: PreloadKind, key: string, signal?: AbortSignal): Promise<unknown> | null;
export function claimPreloaded(kind: PreloadKind, key: string, signal?: AbortSignal): Promise<unknown> | null {
  const id = entryKey(kind, key);
  const entry = entries.get(id);
  if (!entry) return null;
  drop(id, entry);
  if (!isFresh(entry) || signal?.aborted) {
    entry.controller.abort();
    return null;
  }
  if (signal) {
    const onAbort = () => entry.controller.abort(signal.reason);
    signal.addEventListener("abort", onAbort, { once: true });
    // A long-lived signal must not keep the settled entry alive.
    const forget = () => signal.removeEventListener("abort", onAbort);
    entry.promise.then(forget, forget);
  }
  return entry.promise;
}

/** Drops every waiting entry and aborts its request. For tests, and for a page that must start clean. */
export function dropAllPreloaded(): void {
  for (const [id, entry] of [...entries]) {
    drop(id, entry);
    entry.controller.abort();
  }
}
