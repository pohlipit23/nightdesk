// Held runs: the search kept in memory when a door is opened, so the way back finds the hall as it was
// (R04.12.4). A reload empties the store, which is the "none" case of Requirement 12.10.
import { SEARCH_LIFETIME_MS } from "../../../shared/search-lifetime";
import type { HeldRun } from "./types";

/**
 * What the engine keeps beside the shared HeldRun: the search id of each hotel that came from a page with
 * its own id (a poll or Show more), and the last page number returned, so a reopened hotel after Back
 * still carries its own search id and paging goes on from the right page.
 */
export interface HeldExtra {
  searchIds: ReadonlyMap<string, string>;
  /** When the Show more request that brought a hotel began; a hotel without an entry uses the run's start. */
  pageStartedAt?: ReadonlyMap<string, number>;
  lastPage: number;
}

export interface HeldStore {
  readonly limit: number;
  /** Insertion order is age order: the first key is the oldest. */
  readonly entries: Map<string, { held: HeldRun; extra: HeldExtra }>;
}

export type TakeResult = { kind: "fresh"; held: HeldRun; extra: HeldExtra } | { kind: "expired" } | { kind: "none" };

const NO_EXTRA: HeldExtra = { searchIds: new Map(), lastPage: 0 };

export function createHeldStore(limit = 3): HeldStore {
  return { limit: Math.max(1, Math.floor(limit)), entries: new Map() };
}

function copyExtra(extra: HeldExtra): HeldExtra {
  return { searchIds: new Map(extra.searchIds), pageStartedAt: new Map(extra.pageStartedAt), lastPage: extra.lastPage };
}
function copy(held: HeldRun): HeldRun {
  return {
    key: held.key,
    currentDoor: held.currentDoor,
    shown: held.shown,
    run: { ...held.run, hotels: [...held.run.hotels], ignoredFilters: [...held.run.ignoredFilters] },
  };
}

/** Holds a run under its key, replacing any run held under the same key; the oldest goes past the limit. */
export function holdRun(store: HeldStore, held: HeldRun, extra: HeldExtra = NO_EXTRA): void {
  store.entries.delete(held.key);
  store.entries.set(held.key, { held: copy(held), extra: copyExtra(extra) });
  while (store.entries.size > store.limit) {
    const oldest = store.entries.keys().next();
    if (oldest.done) break;
    store.entries.delete(oldest.value);
  }
}

/** Whether a held run is still within its lifetime at `now` (a run with no start time never is). */
function isFresh(held: HeldRun, now: number): boolean {
  const startedAt = held.run.startedAt;
  return startedAt !== null && Number.isFinite(now) && now - startedAt <= SEARCH_LIFETIME_MS;
}

/**
 * The run held under `key`: `fresh` while its age (`now - run.startedAt`) is within SEARCH_LIFETIME_MS,
 * `expired` past it (and the entry is removed), `none` when nothing is held. A fresh entry stays, so the
 * hall can be left and found again. This is the one call that removes an expired entry: the results page's
 * activation makes it, so the expiry notice is shown once.
 */
export function takeHeldRun(store: HeldStore, key: string, now: number): TakeResult {
  const entry = store.entries.get(key);
  if (!entry) return { kind: "none" };
  const { held, extra } = entry;
  if (!isFresh(held, now)) {
    store.entries.delete(key);
    return { kind: "expired" };
  }
  return { kind: "fresh", held: copy(held), extra: copyExtra(extra) };
}

/** The hotel a room belongs to: what the room's URL and its navigation state say. */
export interface HeldMatch {
  propertyId: string;
  hotelName: string;
  doorIndex: number;
  /** The id of the search (or page) the hotel came from, as the navigation state carries it. */
  searchId: string;
  /** When that search (or page request) began. */
  startedAt: number;
}

/**
 * The held run a room was opened from, or null: the newest fresh entry whose opened door is this hotel (same
 * property id and name at the door's index) and whose search for that hotel is the one the navigation state names
 * (its search id and start time, which `extra` carries for hotels from Show more). Two held searches can put the
 * same hotel at the same index; only the one the room came from matches. It never changes the store, so a
 * render that asks (the Hall_Stage's) cannot consume an expiry that the results page has to report.
 */
export function findHeldRun(store: HeldStore, now: number, match: HeldMatch): HeldRun | null {
  for (const { held, extra } of [...store.entries.values()].reverse()) {
    if (!isFresh(held, now) || held.currentDoor !== match.doorIndex) continue;
    const hotel = held.run.hotels[match.doorIndex];
    if (hotel === undefined || hotel.id !== match.propertyId || hotel.name !== match.hotelName) continue;
    const searchId = extra.searchIds.get(hotel.id) ?? held.run.searchId;
    const startedAt = extra.pageStartedAt?.get(hotel.id) ?? held.run.startedAt;
    if (searchId === match.searchId && startedAt === match.startedAt) return copy(held);
  }
  return null;
}

/**
 * The newest run held, as `takeHeldRun` would give it (insertion order is age order, and `hold` replaces its own
 * key, so the last entry is the latest). `none` when nothing is held, `expired` (and the entry removed) when it
 * is past its lifetime. The Hall_Stage no longer reads it (it uses `findHeldRun`, which names the room's own
 * search and changes nothing).
 */
export function latestHeldRun(store: HeldStore, now: number): TakeResult {
  let key: string | null = null;
  for (const k of store.entries.keys()) key = k;
  return key === null ? { kind: "none" } : takeHeldRun(store, key, now);
}

/** The app's one store. */
export const heldRuns: HeldStore = createHeldStore();
