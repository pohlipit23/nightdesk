// Shared contracts of the search feature. Lanes A (search door), B (engine and results page) and
// C (hall) compile against these types only, so a change here lands in lane 0 first (tasks.md).
import type { ApiError } from "../../../shared/errors";
import type { HotelSummary } from "../../../shared/schemas/search";
import type { ListboxController } from "../../components/listbox";
import type { SearchParam, SearchState } from "../../lib/handoff/search-url";

/** Where a search run stands. `complete`, `empty`, `error`, `timed_out` and `stopped` are terminal. */
export type SearchStatus = "idle" | "searching" | "complete" | "empty" | "timed_out" | "stopped" | "error";

/** The record of one search (Search_Run). Built only by the reducer in `search-run.ts`. */
export interface SearchRun {
  status: SearchStatus;
  /** Exactly as received from the stream `meta` frame or a page. Session bound; never put in a URL. */
  searchId: string | null;
  /** Epoch ms from the injected clock when the search started. */
  startedAt: number | null;
  /** 0 to 1, a running maximum: never falls within a run. */
  progress: number;
  /** Arrival order, unique ids (P04.4). */
  hotels: HotelSummary[];
  /** Lit lamps, from `litLamps`. Never falls within a run and never exceeds `hotels.length` (P04.2, P04.7). */
  lit: number;
  totalCount: number;
  hasMore: boolean;
  /** Filter names the partner ignored, as received. Shown until the next restart (R04.8.4). */
  ignoredFilters: string[];
  error: ApiError | null;
  /** True once the one automatic rate-limit retry has been used (R04.9.2). */
  autoRetried: boolean;
}

/** One hotel as a door of the hall. `index` is 0-based; the guest sees `index + 1`. */
export interface Door {
  index: number;
  /** From `doorSideOf(index)`: even indexes on the left. */
  side: "left" | "right";
  hotel: HotelSummary;
  lampLit: boolean;
}

/**
 * A door slot with no hotel yet: one of the six Waiting_Doors the hall shows while the search runs
 * (R07.4.1). It takes the same place and key as the door its hotel will have, so a hotel landing hands
 * the slot over without a cut (R07.4.5).
 */
export interface WaitingDoor {
  index: number;
  side: "left" | "right";
  hotel: null;
  lampLit: false;
}

/** What the hall draws in one slot: a real door, or a waiting one. */
export type DoorSlot = Door | WaitingDoor;

/** A run held in memory when a door is opened, restored on the way back (R04.12.4). */
export interface HeldRun {
  /** `searchKey(state)` of the run's search. */
  key: string;
  run: SearchRun;
  /** 0-based index of the current door when the door was opened. */
  currentDoor: number;
  /** The reveal limit when the door was opened; same meaning as `HotelSearch.shown`. */
  shown: number;
}

/**
 * How the first answer of a search turned out. The Knock Promise settles with it (R04.4.6). It always
 * resolves; a missing answer after 30 s is `{ kind: "error" }`.
 */
export type SearchOutcome = { kind: "results" | "empty" | "error" | "timeout" };

/** What `useHotelSearch` returns to `ResultsPage`. */
export interface HotelSearch {
  run: SearchRun;
  /**
   * The reveal limit: a multiple of PAGE_SIZE, raised by "Show more hotels". It can exceed the hotels
   * received; the list and the hall show `run.hotels.slice(0, shown)`, that is
   * `Math.min(shown, run.hotels.length)` hotels.
   */
  shown: number;
  /** How this mount began: a new search, a held run restored, or an expired held run searched again. */
  restored: "no" | "fresh" | "expired";
  /**
   * The held door (`HeldRun.currentDoor`) when `restored` is "fresh", else null. ResultsPage sets the
   * current door and focuses its option from it (R04.12.4) without reading the held-run store itself.
   */
  restoredDoor: number | null;
  /** True after a "Show more hotels" request failed, until the next one (Requirement 7.9). */
  moreError: boolean;
  /** The notices' Knock again (Search again); runs even when nothing changed. Resolves with the first outcome. */
  restart(): Promise<SearchOutcome>;
  /** Reveals the next PAGE_SIZE hotels, requesting the next page when none are left to reveal. */
  showMore(): Promise<void>;
  /** Called by `useOpenDoor`: stops a running search (status `stopped`), then holds the run. */
  hold(currentDoor: number): void;
}

/** The search door: at `/` (page) or over the hall on `/results` (in place). */
export type SearchDoorProps =
  | { mode: "page"; initial: Partial<SearchState>; invalid: SearchParam[] }
  | {
      mode: "in-place";
      state: SearchState;
      /** From `countText`, shown on the door and announced by the page when it changes. */
      countText: string;
      /** Where focus goes when the door opens: its heading, or Stay dates for "Change dates". */
      focus: "heading" | "stay-dates";
      /** Knock with a search changed from `state`. */
      onKnockAgain(next: SearchState): Promise<SearchOutcome>;
      onSortOrFilterChange(next: SearchState): void;
      /** Knock with the search unchanged, or Escape: back to the hall with no new search. */
      onWalkTheHall(): void;
    };

/**
 * The hall: a picture of the same state as the list. Only the 3D scene (the view) is `aria-hidden`; the
 * status line and the bar of Buttons sit outside that subtree and stay in the accessibility tree.
 */
export interface HallProps {
  /** The same slice as HotelList, in the same order. */
  hotels: HotelSummary[];
  lit: number;
  current: number | null;
  status: SearchStatus;
  /** From `statusLine()`, or "Searching for hotels" before the first hotel. */
  statusLine: string;
  listFocused: boolean;
  /** The opened door; freezes all input (R04.12.3). */
  opened: number | null;
  /** True for the render that restores a held run: no walk is replayed (R04.12.7). */
  cut: boolean;
  /** 0 to 1, from `run.progress`: paces the Walker of the waiting hall (R07.4.2). */
  progress: number;
  /** Resets the scenery creep per search. */
  searchKey: string;
  /** Nights of the stay, for the wall tallies (Requirement 11.21). */
  nights: number;
  canShowMore: boolean;
  /** The search had filters: an empty hall's reason says so (R04.11.4, amended 2026-12-01). */
  filtered?: boolean;
  onShowMore(): Promise<void>;
  onWalkTo(index: number): void;
  onOpen(index: number): void;
}

/** The Listbox of hotels: the operable view at every fright level. */
export interface HotelListProps {
  /** `run.hotels.slice(0, shown)`. */
  hotels: HotelSummary[];
  /** `visible` at Lights On; `assistive` (sr-only, text only) when the hall is shown. */
  presentation: "visible" | "assistive";
  controller: ListboxController;
  /** True while the status is `searching`. */
  arriving: boolean;
  canShowMore: boolean;
  onShowMore(): Promise<void>;
  moreError: boolean;
  onHighlight(index: number): void;
  onActivate(index: number): void;
}
