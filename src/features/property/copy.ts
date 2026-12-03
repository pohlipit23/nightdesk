// Every guest-facing string of the room door at /hotel/:id. Voice and rules: .kiro/steering/copy-voice.md
// (plain meaning always present, errors state the fact then the next step, no exclamation marks, plain
// hyphens only). Money and times arrive here already formatted (`formatMoney`, `formatPartnerTime`);
// nothing here is raked. Money, dates and cancellation terms are never themed.
//
// The closet and curse clause words live in `shared/offer-terms.ts`, because the shared modules and
// `src/components/` that use them may not import a feature; they are re-exported here.
import { offerTermsCopy } from "../../../shared/offer-terms";
import { MAX_CHILD_AGE, MAX_NIGHTS } from "../../../shared/search-request-rules";
import type { UnconfirmedWhy } from "../../../shared/cancellation-timeline";
import type { BlockedReason } from "./types";

/** "1 night", "3 nights": the singular noun for 1, the plural otherwise. */
export function counted(n: number, singular: string, plural: string): string {
  return `${n} ${n === 1 ? singular : plural}`;
}

/** A costume heading with its plain meaning (rendered by CostumeHeading). */
export interface CostumePair {
  costume: string;
  plain: string;
}

/** A Button whose visible text is themed and whose accessible name is the plain meaning. */
export interface CostumeButton {
  text: string;
  name: string;
}

/** Joins room names ("Garden Twin and Attic Single") and bed descriptions the same way; blank parts are skipped. */
export const joinWithAnd = (parts: readonly string[]): string =>
  parts
    .map((part) => part.trim())
    .filter((part) => part !== "")
    .join(" and ");

// The top strip.

export const headerCopy = {
  /** Announced and shown until the hotel name is known. */
  routeFallback: "Hotel",
  back: { text: "Back to the hall", name: "Back to results" } satisfies CostumeButton,
  /** The `h1` when the content failed and the navigation state holds no hotel name (R05.1.5). */
  nameUnavailable: "Hotel details unavailable",
} as const;

/** "4 stars", "1 star". */
export const starsFact = (stars: number): string => counted(stars, "star", "stars");
/** "Rated 8.6 by 1,204 guests" (`rating` and `countText` already formatted; `count` picks the noun). */
export const ratedByFact = (rating: string, countText: string, count: number): string =>
  `Rated ${rating} by ${countText} ${count === 1 ? "guest" : "guests"}`;
export const checkInFact = (time: string): string => `Check-in from ${time}`;
export const checkOutFact = (time: string): string => `Check-out by ${time}`;
/**
 * "4 stars. 12 Harbour Street. Check-in from 15:00." Only the facts the content has; "" when none. A fact
 * that already ends a sentence ("12 Harbour St.") gets no second full stop.
 */
export const factsLine = (facts: readonly string[]): string =>
  facts
    .map((f) => f.trim())
    .filter((f) => f !== "")
    .map((f) => (/[.!?]$/.test(f) ? f : `${f}.`))
    .join(" ");

// Tabs and room plates.

export const tabsCopy = {
  name: "The house and its rooms",
  /** The House_Tab's value; never a group key. */
  houseValue: "house",
  house: { name: "The house", from: "Photographs and details" },
  showMoreRooms: "Show more rooms",
  noBookableRate: "no bookable rate",
} as const;

/** "sleeps 2" on a room plate. */
export const sleepsText = (occupancy: number): string => `sleeps ${occupancy}`;
/** "from USD 412" on a room plate. */
export const plateFrom = (total: string): string => `from ${total}`;

// Keys and rates.

export const ratesCopy = {
  heading: { costume: "Raked into the door", plain: "Rates, lowest total first" } satisfies CostumePair,
  showMoreRates: "Show more rates",
  /** The state text beside an unselected and a selected key's total (R05.3.15). */
  state: { total: "total", inYourHand: "in your hand" },
  nonRefundable: "Non-refundable",
} as const;

/** The Listbox name: "Rates for Garden Twin". */
export const ratesFor = (groupName: string): string => `Rates for ${groupName}`;

/** The fob of a key with an open free window: "Free to cancel until 12 Dec 2026, 18:00 UTC". */
export const freeToCancelFob = offerTermsCopy.curseClause.freeUntil;


/**
 * Why a key's free window is not confirmed (amended 2026-12-01, bugfix cancellation-unconfirmed). Plain words:
 * these are terms, so they are never themed (copy-voice.md). Each says what is wrong. The curse clause
 * adds the next step (`offerTermsCopy.curseClause.unconfirmed`).
 */
export const unconfirmedReason: Record<UnconfirmedWhy, string> = {
  unreadable: "The free cancellation deadline could not be read",
  contradicted: "The cancellation terms disagree about when free cancellation ends",
  straddles: "The free cancellation deadline has no time zone, so it may have passed",
};
const lowerFirst = (s: string): string => `${s.charAt(0).toLowerCase()}${s.slice(1)}`;

/**
 * The reason line of a key that cannot be taken (R05.3.4, R05.3.14). `deadline` is the formatted end of
 * the free window, used by `deadline_passed`; pass null when the window did not certainly end, with `why`
 * (`UnconfirmedWhy`), so the line says what is wrong and never claims a window that may not have ended.
 */
export function blockedReasonText(reason: BlockedReason, deadline: string | null, why: UnconfirmedWhy = "unreadable"): string {
  switch (reason) {
    case "expired":
      return "This price has expired";
    case "no_terms":
      return offerTermsCopy.curseClause.noTerms;
    case "non_refundable":
      return ratesCopy.nonRefundable;
    case "deadline_passed":
      return deadline === null ? unconfirmedReason[why] : `Free cancellation ended ${deadline}`;
    case "no_free_window":
      return "No free cancellation";
  }
}

/** The cancellation phrases of a key's accessible label (R05.3.2 criterion 4), lower case inside the label. */
export const labelPhrases = {
  freeUntil: (deadline: string): string => `free cancellation until ${deadline}`,
  freeEnded: (deadline: string): string => `free cancellation ended ${deadline}`,
  /** For a `deadline_passed` offer whose window is not confirmed: its reason in the key's words, never the raw value. */
  deadlineUnconfirmed: (why: UnconfirmedWhy): string => lowerFirst(unconfirmedReason[why]),
  noFreeWindow: "no free cancellation",
  nonRefundable: "non-refundable",
  /** The last part of the label: "USD 412.37 total". */
  total: (total: string): string => `${total} total`,
} as const;

/** The accessible label of a key: the parts it has, separated by commas (R05.3.2 criterion 3). */
export const keyLabel = (parts: readonly (string | null)[]): string =>
  parts.filter((p): p is string => p !== null && p !== "").join(", ");

// The reserve bar.

export const reserveCopy = {
  take: { text: "Take this key", name: "Reserve this room" } satisfies CostumeButton,
  chooseFirst: "Choose a key first",
  chooseToSee: "Choose a key to see its total",
  /** Under the total once a key is chosen (amended 2026-12-03, owner): the press accepts the terms shown. */
  acceptsTerms: "Taking this key accepts its cancellation terms.",
} as const;

/** "Rooms from USD 412" while no key is selected (R05.4.1), and in the house panel's foot. */
export const roomsFrom = (total: string): string => `Rooms from ${total}`;
/** "An average of USD 137.46 per night" (R05.4.7). */
export const averagePerNight = (amount: string): string => `An average of ${amount} per night`;
export const nightsText = (nights: number): string => counted(nights, "night", "nights");
export const guestsText = (guests: number): string => counted(guests, "guest", "guests");

/** "Garden Twin, breakfast included. Charged now for 3 nights, 2 guests." The board part is left out when null. */
export function reservePlainLine(groupName: string, board: string | null, nights: number, guests: number): string {
  const head = [groupName, board ?? ""]
    .map((part) => part.trim())
    .filter((part) => part !== "")
    .join(", ");
  return factsLine([head, `Charged now for ${nightsText(nights)}, ${guestsText(guests)}.`]);
}

// The closet and the curse clause (owned by shared/offer-terms.ts, see the header).

export const closetCopy = offerTermsCopy.closet;
export const curseClauseCopy = offerTermsCopy.curseClause;

// Photographs.

export const photoCopy = {
  /** The `aria-label` of a photographs section. */
  section: "Photographs",
  previous: "Previous photograph",
  next: "Next photograph",
  fullSize: "Full size",
  close: "Close",
  /** The thumbnail strip's group name. */
  thumbs: "Photographs",
  /** Fact, then the next step (the later photographs, not the ones already shown). */
  moreFailed: "More photographs did not load.",
  retryMore: "Try again",
  /** The disclosure under the mosaic that opens the Photo_Viewer on every photograph (amended 2026-11-22, image mosaic). */
  browseAll: "Browse every photograph",
} as const;

/** The mosaic's group name: "Photographs of Alder Quay Hotel" (amended 2026-11-22, image mosaic). */
export const mosaicOf = (name: string): string => `Photographs of ${name}`;

/** The Carousel name: "Photos of Alder Quay Hotel", "Photos of Garden Twin". */
export const photosOf = (name: string): string => `Photos of ${name}`;
/** `alt` of a photograph without a caption: "Photo 3 of Alder Quay Hotel" (N from 1, R05.2.2). */
export const photoAlt = (n: number, name: string): string => `Photo ${n} of ${name}`;
/** The name of the photograph button that opens the full size dialog: "Full size, The breakfast room". */
export const fullSizeOf = (alt: string): string => `Full size, ${alt}`;
/** The caption row count: "Photograph 2", or "Photograph 2 of 5" once the last page said `hasMore: false`. */
export const photoCount = (n: number, total: number | null): string =>
  total === null ? `Photograph ${n}` : `Photograph ${n} of ${total}`;
/** A thumbnail's name: "Photograph 1, The house from the street", or "Photograph 1" without a caption. */
export const thumbName = (n: number, caption: string | null): string =>
  caption === null || caption === "" ? `Photograph ${n}` : `Photograph ${n}, ${caption}`;

// The house panel.

/** Description keys shown first, in this order, with these headings (R05.1.3). */
export const KNOWN_DESCRIPTIONS: readonly { key: string; heading: string }[] = [
  { key: "overview", heading: "Overview" },
  { key: "rooms", heading: "Rooms" },
  { key: "dining", heading: "Dining" },
  { key: "location", heading: "Location" },
  { key: "amenities", heading: "Amenities" },
];

/** The heading of any other description key, in sentence case ("Details" when no words remain): "know_before_you_go" and "knowBeforeYouGo" to "Know before you go". */
export function descriptionHeading(key: string): string {
  const words = key.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").trim().replace(/\s+/g, " ").toLowerCase();
  return words === "" ? "Details" : words.charAt(0).toUpperCase() + words.slice(1);
}

export const houseCopy = {
  /** The name of the scrollable region that holds the hotel's text (amended 2026-11-22, image mosaic). */
  details: "Hotel details",
  amenities: "Amenities",
  policies: "Policies",
  dueAtHotel: offerTermsCopy.closet.dueHeading,
} as const;

// Notices (design.md "Error Handling"). A rate limit anywhere is shown by the shared `ApiErrorState`
// ("The spirits are restless" with its live countdown), so it has no text here.

export interface NoticeText {
  /** The themed line, shown first; null when the notice has none. */
  costume: string | null;
  /** The plain meaning. The live region announces the costume line (the fact) and then this line. */
  plain: string;
}

export const notices = {
  contentFailed: { costume: null, plain: "Hotel details are unavailable right now" },
  notFound: { costume: "No such door on this floor", plain: "Hotel not found" },
  offersFailed: { costume: "Nothing answers behind this door", plain: "Room prices could not be loaded" },
  expired: { costume: "The night has moved on", plain: "These prices have expired" },
  empty: { costume: "Nothing is raked on this door", plain: "No rooms left for these dates" },
  noneSelectable: {
    costume: null,
    plain: "None of these rates can be booked here. Search again for fresh prices.",
  },
  taken: { costume: "That key has just been taken", plain: "This room is no longer available. Choose another key." },

  tooManyStays: { costume: "The desk can only hold three rooms for you", plain: "Wait until a hold lapses." },
  reserveFailed: { costume: "The desk could not hold this room", plain: "Something went wrong while reserving. Try again." },
  unsearchable: { costume: "This door cannot be searched on its own yet", plain: "Search for its city at the front desk" },
} as const satisfies Record<string, NoticeText>;


/** The `too_many_stays` plain line: "Wait until 21:40, when a hold lapses." (`time` is local, 24-hour). */
export const tooManyStaysWait = (time: string): string => `Wait until ${time}, when a hold lapses.`;

export const actionsCopy = {
  tryAgain: "Try again",
  backToResults: "Back to results",
  searchAgain: "Search again",
  changeDates: "Change dates",
  frontDesk: "Go to the front desk",
} as const;

/** The polite live region text while offers load or a property search runs (R05.7.5, R05.11.3). */
export const checkingRooms = "Checking the rooms";

// The rooms beside the photographs on the house overview, and the wait in their place while the offers load
// (amended 2026-11-22, hotel overview). The wait states what is loading and for what, and nothing the data lacks.

export const roomListCopy = {
  heading: { costume: "Behind this door", plain: "Rooms and rates" } satisfies CostumePair,
  /** The visible words of the button that opens a room's plate; its name adds the room (visible words first). */
  openRoom: "Open this room",
  /** The visible state beside a rate's total. */
  total: "total",
  /**
   * The control under the first rooms (amended 2026-11-22, owner: the list is capped). Costume words, then the plain
   * meaning in small type; the accessible name is the visible words, so it starts with them (WCAG 2.5.3).
   */
  moreRooms: "More behind this door",
  fewerRooms: { text: "Fold the rest away", small: "Show fewer rooms" },
} as const;

/** "View more rooms (6 more)": the plain meaning of the control that shows the rooms past the first ones. */
export const moreRoomsSmall = (n: number): string => `View more rooms (${n} more)`;

/** "Open this room, Garden Twin": the room button's accessible name, its visible words first (WCAG 2.5.3). */
export const openRoomName = (groupName: string): string => `${roomListCopy.openRoom}, ${groupName}`;
/** "2 rates", "1 rate": how many keys the room's plate holds. */
export const ratesCount = (n: number): string => counted(n, "rate", "rates");
/** "and 3 more rates in the room": the keys of a room the overview does not list. */
export const moreRatesInRoom = (n: number): string => `and ${counted(n, "more rate", "more rates")} in the room`;

export const roomsWaitCopy = {
  /** The status line in the wait. The live region above announces the same words. */
  status: checkingRooms,
  /** Without dates and a party to name (a search by name before its context arrives). */
  plain: "The house and its photographs are here meanwhile.",
} as const;

/** "For 3 nights and 2 guests. The house and its photographs are here meanwhile." */
export const roomsWaitFor = (nights: number, guests: number): string =>
  `For ${counted(nights, "night", "nights")} and ${counted(guests, "guest", "guests")}. ${roomsWaitCopy.plain}`;

// The Check rates form (R05.8), with the field rules and messages of the front desk (R04.2, R04.3).

export const checkRatesCopy = {
  heading: "Check rates",
  stayDates: "Stay dates",
  checkIn: "Check-in",
  checkOut: "Check-out",
  guests: "Guests",
  rooms: "Rooms",
  submit: "Check rates",
  chooseDates: "Choose check-in and check-out dates.",
} as const;

/** "Room 2" (the room fieldset legend). */
export const roomLegend = (room: number): string => `Room ${room}`;
export const adultsLabel = (room: number): string => `Adults in room ${room}`;
export const childrenLabel = (room: number): string => `Children in room ${room}`;
export const ageLabel = (child: number, room: number): string => `Age of child ${child} in room ${room}`;
/** A Number Input outside its range: names the input and the range. */
export const rangeError = (label: string, min: number, max: number): string =>
  `${label} - enter a whole number from ${min} to ${max}.`;
/** An empty or out-of-range child age. */
export const ageError = (child: number, room: number): string =>
  `${ageLabel(child, room)} - enter a whole number from 0 to ${MAX_CHILD_AGE}.`;
/** The stay dates message, given the last allowed check-in already formatted ("20 Nov 2027"). */
export const stayDatesError = (lastCheckIn: string): string =>
  `Stay dates - choose a check-in from today to ${lastCheckIn} and a stay of 1 to ${MAX_NIGHTS} nights.`;
/** The submit reason for a missing child age. */
export const enterAgeReason = (child: number, room: number): string => `Enter the age of child ${child} in room ${room}.`;
