// Shared contracts of the room door (spec property-and-key-rack). Lanes A (pure offer logic), B (rates),
// C (house, photographs, walking) and D (data and page state) compile against these types only, so a
// change here lands in lane 0 first (tasks.md). Types only, no logic.
import type { ReactNode } from "react";
import type { UnconfirmedWhy } from "../../../shared/cancellation-timeline";
import type { SupportedCurrency } from "../../../shared/currency";
import type { Money } from "../../../shared/money";
import type { ClosetBreakdownProps, CurseClauseProps, PriceBreakdown, TimelineStep } from "../../../shared/offer-terms";
import type { Offer, OfferRoom, RoomsResponse } from "../../../shared/schemas/offer";
import type { PlacesResponse } from "../../../shared/schemas/place";
import type { ImagesResponse, PropertyContent } from "../../../shared/schemas/property";
import type { SearchPage, SearchRequest } from "../../../shared/schemas/search";
import type { HotelNavState } from "../../lib/handoff/hotel-nav-state";
import type { SearchState } from "../../lib/handoff/search-url";

export type { ClosetBreakdownProps, CurseClauseProps, PriceBreakdown, TimelineStep };

// Offers as the page shows them (implemented in lane A: offer-view.ts, room-groups.ts).

/**
 * Why an offer is not Selectable. `blockedReasonOf` checks them in this order (design.md "Selectability"),
 * and the first match wins: `no_free_window` (no end to a free window) before `deadline_passed` (an end
 * that is not after now, or cannot be read).
 */
export type BlockedReason = "expired" | "no_terms" | "non_refundable" | "no_free_window" | "deadline_passed";

/** One offer as one key. */
export interface OfferView {
  offer: Offer;
  selectable: boolean;
  /** Null exactly when `selectable` is true (P05.3). Only `expired` blocks a key. */
  blockedReason: BlockedReason | null;
  /** The cancellation terms when they are not an open free window (`termsNoteOf`); shown on the fob, never blocking. */
  termsNote: Exclude<BlockedReason, "expired"> | null;
  /** The full accessible label of R05.3.2: group name, board, beds, cancellation phrase, total. */
  label: string;
  /**
   * The board basis shown on the key and in the reserve bar: `boardOf(room, boardLabels)` of each room in
   * `idx` order, distinct values joined with " and "; null when no room has one. Resolved here because
   * `boardLabels` comes with the rooms response, which the key and the bar do not receive.
   */
  board: string | null;
  /** The room group name: room names in `idx` order joined with " and ". */
  groupName: string;
  /**
   * For a key whose `termsNote` is `deadline_passed`, the formatted deadline `blockedReasonText` names (`endedDeadlineOf`, with
   * the same clock as the label): null when the window's end could not be confirmed, and for any other key.
   */
  endedDeadline: string | null;
  /**
   * For a key whose `termsNote` is `deadline_passed`, why its free window is not confirmed (`freeWindowStatus`):
   * null when the window certainly ended, and for any other key. (amended 2026-12-01, bugfix cancellation-unconfirmed)
   */
  unconfirmedWhy?: UnconfirmedWhy | null;
}

/** Every offer whose rooms have the same `propertyRoomId` values in the same order (one room plate). */
export interface RoomGroup {
  /**
   * `groupKeyOf(first offer)`. Must never equal the House_Tab value "house" (`tabsCopy.houseValue`), and
   * different room id tuples must never give the same key, whatever characters the partner ids hold.
   */
  key: string;
  /** Room names in `idx` order joined with " and ". */
  name: string;
  /** From the group's first offer, in `idx` order. */
  rooms: OfferRoom[];
  /** Sum of the rooms' occupancy; null when any room has none. */
  occupancy: number | null;
  /** Union of `rooms[].images`, first room first, no duplicates. */
  images: string[];
  /** Total ascending, stable (ties keep arrival order). */
  offers: OfferView[];
  /** The lowest Selectable total; null when no offer of the group is Selectable. */
  fromTotal: Money | null;
}

// The search the offers came from (implemented in lane A: search-context.ts).

export interface SearchContext {
  /** `decodeSearch(params, todayIso).state`, location included. */
  state: SearchState;
  /** `state.currency ?? DEFAULT_CURRENCY`. */
  currency: SupportedCurrency;
  /** `HotelNavState.searchId` (or the page's own search) exactly as received. Never in a URL. */
  searchId: string;
  /** `HotelNavState.searchStartedAt` (or the page's own search start), epoch ms. */
  startedAt: number;
}

/** Re-export of `HotelNavState` from `src/lib/handoff/hotel-nav-state.ts`. Valid means "reached from the hall". */
export type NavState = HotelNavState;

// Photographs.

/**
 * One photograph of a Photo_Viewer, built from a `PropertyImage` or from a room image URL (all three the
 * same). Every size of `PropertyImage.urls` is optional (the Worker sends `{ lg }` alone for a URL-only
 * image), so: `src` = `md ?? lg ?? sm`, `fullSrc` = `lg ?? src`, `thumbSrc` = `sm ?? src`. An image with
 * no URL at all is not a Photo.
 */
export interface Photo {
  id: string;
  src: string;
  fullSrc: string;
  thumbSrc: string;
  /** The caption, or "Photo N of <name>" when there is none (R05.2.2). */
  alt: string;
  caption: string | null;
}

// Ports. The page binds them in the closing integration; lanes test with stubs.

/**
 * Same shape as 06's `CreateStayRequest` (`POST /api/stays`), so `createStay` from `src/lib/api/stays.ts`
 * takes it unchanged. `currency` is always sent. `searchId` passes byte for byte.
 */
export interface CreateStayInput {
  propertyId: string;
  searchId: string;
  offerId: string;
  search: {
    checkIn: string;
    checkOut: string;
    rooms: { adults: number; children: number[] }[];
    currency: SupportedCurrency;
  };
}

/** Bound to `createStay` (06); a `StayView` satisfies the result. Throws `ApiClientError`. */
export type CreateStay = (input: CreateStayInput) => Promise<{ stayId: string }>;

/** What one press of "Take this key" came to. `retryAfter` is in seconds, from the error body. */
export type ReserveOutcome =
  | { kind: "created"; stayId: string }
  | { kind: "taken" }
  | { kind: "expired" }
  | { kind: "limited"; retryAfter: number }
  | { kind: "too_many"; retryAfter: number }
  | { kind: "failed" };

/**
 * `found` carries the location the search ran with: the context's own, or the place the destination
 * strategy looked up when the page had none (R05.8), so the page can build its `SearchContext` from it.
 */
export type PropertySearchResult =
  | { kind: "found"; searchId: string; startedAt: number; location: SearchState["location"] }
  | { kind: "not_found" }
  | { kind: "unsearchable" };

export interface PropertySearchInput {
  propertyId: string;
  hotelName: string;
  location: SearchState["location"] | null;
  checkIn: string;
  checkOut: string;
  rooms: SearchState["rooms"];
  currency: SupportedCurrency;
  signal: AbortSignal;
}

/** Bound to the front-desk-search client in `src/lib/api/` by the page. */
export interface SearchPort {
  /** One page; repeat the same request while `progress < 1`. */
  search(request: SearchRequest, signal: AbortSignal): Promise<SearchPage>;
  places(q: string, signal: AbortSignal): Promise<PlacesResponse>;
}

/** The typed calls of `src/lib/api/property.ts`. Each throws `ApiClientError`. */
export type PropertyApi = {
  getProperty(id: string, signal?: AbortSignal): Promise<PropertyContent>;
  getPropertyImages(id: string, page: number, signal?: AbortSignal): Promise<ImagesResponse>;
  getRooms(searchId: string, propertyId: string, currency: string, signal?: AbortSignal): Promise<RoomsResponse>;
};

/** The injected clock. Tests never read the real time. */
export interface Clock {
  now(): number;
}

/** Offers to keys and plates. The page binds it to `toOfferView` and `groupOffers` (lane A). */
export type DeriveOffers = (rooms: RoomsResponse, nowMs: number, expired: boolean) => { views: OfferView[]; groups: RoomGroup[] };

/** The property-limited search (`runPropertySearch`, lane D). */
export type RunPropertySearch = (input: PropertySearchInput, port: SearchPort, clock: Clock) => Promise<PropertySearchResult>;

// Presentation components (design.md "Presentation components"). `ClosetBreakdownProps` and
// `CurseClauseProps` live in `shared/offer-terms.ts` (re-exported above) because those components sit in
// `src/components/` and brief 06 renders them too.

export interface PropertyHeaderProps {
  /** The content name, else the navigation state's `hotelName`, else "Hotel details unavailable". */
  name: string;
  content: PropertyContent | null;
  onBack(): Promise<void> | void;
}

export interface RoomTabsProps {
  groups: RoomGroup[];
  /** The groups of the revealed batches, in tab order. */
  visibleGroups: RoomGroup[];
  /** "house" or a group key. */
  tab: string;
  onTab(tab: string): void;
  hasMoreRooms: boolean;
  onShowMoreRooms(): void;
  /** The House_Tab panel. */
  house: ReactNode;
  /** One Room_Tab panel. */
  panel(group: RoomGroup): ReactNode;
}

export interface RoomRatesProps {
  group: RoomGroup;
  selectedOfferId: string | null;
  /** True once "Show more rates" was pressed for this group. */
  expanded: boolean;
  onSelect(offerId: string): void;
  onShowMore(): void;
  /** The curse clause and closet of the selected offer; rendered only when it is in this group. */
  terms: ReactNode;
  /** RakedText height in px: `mark["--nd-mark-3"]`, or `mark["--nd-mark-2"]` below 768 px. */
  markHeight: number;
}

export interface RateOptionProps {
  view: OfferView;
  selected: boolean;
  /** True for the first RAKED_PER_GROUP keys of a group: the total is raked (when presentation is full). */
  drawn: boolean;
  markHeight: number;
}

export interface DoorSceneryProps {
  anchor: "selected-key";
}

export interface ReserveBarProps {
  selected: OfferView | null;
  breakdown: PriceBreakdown | null;
  /** The lowest Selectable total of the page, for "Rooms from <amount>" while nothing is selected. */
  fromTotal: Money | null;
  groupName: string | null;
  nights: number;
  guests: number;
  disabled: boolean;
  /** Returned from the Button's `onClick`. */
  onReserve(): Promise<void>;
}

export interface HousePanelProps {
  content: PropertyContent | null;
  /** True when the content request failed: shows the notice and "Try again". */
  failed: boolean;
  onRetry(): Promise<void>;
}

export interface DescriptionSectionsProps {
  descriptions: Record<string, string>;
}

export interface PhotoViewerProps {
  /** "house" or a group key; the page state keeps one current page per gallery. */
  galleryKey: string;
  /** The hotel or room group name, for "Photos of <name>". */
  name: string;
  photos: Photo[];
  /** The current photograph, from 1. */
  page: number;
  onPage(page: number): void;
  hasMore: boolean;
  onNeedMore(): void;
  onFailed(id: string): void;
  /** The last image page request failed for a reason the shared states do not show: the loaded photographs stay. */
  moreFailed?: boolean;
  /** Requests the page that failed again. */
  onRetryMore?(): void;
  /** `opener` gets focus back when the dialog closes. */
  onFullSize(photo: Photo, opener: HTMLElement): void;
}

export interface PhotoDialogProps {
  photo: Photo | null;
  onClose(): void;
}

export interface WalkInProps {
  hotelName: string;
  doorIndex: number;
  onDone(): void;
}

/** What the Check rates form submits: dates and party. The currency comes from the query. */
export interface CheckRatesValues {
  checkIn: string;
  checkOut: string;
  rooms: SearchState["rooms"];
}

export interface CheckRatesFormProps {
  /**
   * The prefill: `prefillOf(params, todayIso)`, which is a partial search state (06's links back carry
   * dates, rooms and currency only). design.md writes `Partial<SearchContext>`; a partial state is what
   * `prefillOf` returns and what a form can hold, so the prop takes that.
   */
  initial: Partial<SearchState> | null;
  /** Returned from the submit Button's `onClick`. */
  onSubmit(values: CheckRatesValues): Promise<void>;
}
