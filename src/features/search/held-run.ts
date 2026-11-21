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

/**
 * The run held under `key`: `fresh` while its age (`now - run.startedAt`) is within SEARCH_LIFETIME_MS,
 * `expired` past it (and the entry is removed), `none` when nothing is held. A fresh entry stays, so the
 * hall can be left and found again.
 */
export function takeHeldRun(store: HeldStore, key: string, now: number): TakeResult {
  const entry = store.entries.get(key);
  if (!entry) return { kind: "none" };
  const { held, extra } = entry;
  const startedAt = held.run.startedAt;
  if (startedAt === null || !Number.isFinite(now) || now - startedAt > SEARCH_LIFETIME_MS) {
    store.entries.delete(key);
    return { kind: "expired" };
  }
  return { kind: "fresh", held: copy(held), extra: copyExtra(extra) };
}

/** The app's one store. */
export const heldRuns: HeldStore = createHeldStore();
