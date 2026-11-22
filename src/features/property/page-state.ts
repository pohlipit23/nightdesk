// The room door's page state: what the guest chose (tab, key, closet, reveals, photographs) and the one
// notice of a reserve outcome. A pure reducer. Nothing here depends on the presentation flag, so a dial
// change cannot touch it (R05.10.2, P05.16), and no system event ever selects a key (R05.3.12, P05.10).
import { tabsCopy } from "./copy";

export interface PageState {
  /** "house" or a group key. */
  tab: string;
  selectedOfferId: string | null;
  closetOpen: boolean;
  /** How many reveal batches of room plates are shown; 1 at first. */
  revealedBatches: number;
  /** Groups whose "Show more rates" was pressed. */
  expandedGroups: ReadonlySet<string>;
  /** Gallery key ("house" or a group key) to its current photograph, from 1. */
  photoPage: Readonly<Record<string, number>>;
  /** The House_Tab's Photo_Viewer under the mosaic is open (amended 2026-11-22, image mosaic). */
  housePhotosOpen: boolean;
  notice: "taken" | "reserve_failed" | null;
  /** True once the guest picked a tab; offers loads then leave the tab alone. */
  tabChosenByGuest: boolean;
  /** From the last `offers_loaded`; empty while the offers are Expired. */
  selectableIds: ReadonlySet<string>;
}

export type PageEvent =
  /** System: the offers arrived (or were re-derived, as on expiry). */
  | { type: "offers_loaded"; initialTab: string; selectableIds: ReadonlySet<string> }
  | { type: "tab"; tab: string }
  | { type: "select"; offerId: string }
  | { type: "clear_selection" }
  | { type: "closet"; open: boolean }
  | { type: "show_more_rooms" }
  | { type: "show_more_rates"; group: string }
  | { type: "photo"; gallery: string; page: number }
  | { type: "house_photos"; open: boolean }
  /** System: the outcome of a reserve press, or null to clear it. */
  | { type: "notice"; notice: PageState["notice"] };

const NO_IDS: ReadonlySet<string> = new Set();

export function initialPageState(): PageState {
  return {
    tab: tabsCopy.houseValue,
    selectedOfferId: null,
    closetOpen: false,
    revealedBatches: 1,
    expandedGroups: new Set(),
    photoPage: {},
    housePhotosOpen: false,
    notice: null,
    tabChosenByGuest: false,
    selectableIds: NO_IDS,
  };
}

/**
 * Applies one event. An event that changes nothing returns the same state object, so React skips the
 * render. A select of an id outside `selectableIds` is ignored.
 */
export function pageReducer(state: PageState, event: PageEvent): PageState {
  switch (event.type) {
    case "offers_loaded": {
      const tab = state.tabChosenByGuest ? state.tab : event.initialTab;
      // Keep a selection only while it is still Selectable; never make one.
      const selectedOfferId =
        state.selectedOfferId !== null && event.selectableIds.has(state.selectedOfferId) ? state.selectedOfferId : null;
      if (tab === state.tab && selectedOfferId === state.selectedOfferId && event.selectableIds === state.selectableIds) return state;
      return { ...state, tab, selectedOfferId, selectableIds: event.selectableIds };
    }
    case "tab":
      if (state.tab === event.tab && state.tabChosenByGuest) return state;
      return { ...state, tab: event.tab, tabChosenByGuest: true };
    case "select":
      if (!state.selectableIds.has(event.offerId) || state.selectedOfferId === event.offerId) return state;
      return { ...state, selectedOfferId: event.offerId };
    case "clear_selection":
      return state.selectedOfferId === null ? state : { ...state, selectedOfferId: null };
    case "closet":
      return state.closetOpen === event.open ? state : { ...state, closetOpen: event.open };
    case "show_more_rooms":
      return { ...state, revealedBatches: state.revealedBatches + 1 };
    case "show_more_rates": {
      if (state.expandedGroups.has(event.group)) return state;
      const expandedGroups = new Set(state.expandedGroups);
      expandedGroups.add(event.group);
      return { ...state, expandedGroups };
    }
    case "photo":
      if (!Number.isInteger(event.page) || event.page < 1 || photoPageOf(state, event.gallery) === event.page) return state;
      return { ...state, photoPage: { ...state.photoPage, [event.gallery]: event.page } };
    case "house_photos":
      return state.housePhotosOpen === event.open ? state : { ...state, housePhotosOpen: event.open };
    case "notice":
      return state.notice === event.notice ? state : { ...state, notice: event.notice };
  }
}

/** The current photograph of a gallery, 1 when the guest has not moved it. Own keys only: a group key is partner data. */
export function photoPageOf(state: Pick<PageState, "photoPage">, gallery: string): number {
  return Object.hasOwn(state.photoPage, gallery) ? (state.photoPage[gallery] as number) : 1;
}
