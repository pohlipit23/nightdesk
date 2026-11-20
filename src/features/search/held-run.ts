// Held runs: the search kept in memory when a door is opened, so the way back finds the hall as it was
// (R04.12.4). A reload empties the store, which is the "none" case of Requirement 12.10.
import { SEARCH_LIFETIME_MS } from "../../../shared/search-lifetime";
import type { HeldRun } from "./types";

export interface HeldStore {
  readonly limit: number;
  /** Insertion order is age order: the first key is the oldest. */
  readonly entries: Map<string, HeldRun>;
}

export type TakeResult = { kind: "fresh"; held: HeldRun } | { kind: "expired" } | { kind: "none" };

export function createHeldStore(limit = 3): HeldStore {
  return { limit: Math.max(1, Math.floor(limit)), entries: new Map() };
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
export function holdRun(store: HeldStore, held: HeldRun): void {
  store.entries.delete(held.key);
  store.entries.set(held.key, copy(held));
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
  const held = store.entries.get(key);
  if (!held) return { kind: "none" };
  const startedAt = held.run.startedAt;
  if (startedAt === null || !Number.isFinite(now) || now - startedAt > SEARCH_LIFETIME_MS) {
    store.entries.delete(key);
    return { kind: "expired" };
  }
  return { kind: "fresh", held: copy(held) };
}

/** The app's one store. */
export const heldRuns: HeldStore = createHeldStore();
