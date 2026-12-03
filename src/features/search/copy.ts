// Every guest-facing string of the search feature: the search door, the results page, the list and the
// hall. Voice and rules: .kiro/steering/copy-voice.md (plain meaning always present, errors state the fact
// then the next step, no exclamation marks, plain hyphens only). Money and dates arrive here already
// formatted (see hotel-text.ts); nothing here is raked.
import type { ApiError } from "../../../shared/errors";
import { MAX_CHILD_AGE, MAX_NIGHTS } from "../../../shared/search-request-rules";
import type { SearchParam, SortValue } from "../../lib/handoff/search-url";

/** "1 night", "3 nights": the singular noun for 1, the plural otherwise. */
export function counted(n: number, singular: string, plural: string): string {
  return `${n} ${n === 1 ? singular : plural}`;
}

/** A costume label or heading with its plain meaning (rendered by CostumeHeading or the door's label). */
export interface CostumePair {
  costume: string;
  plain: string;
}

/** A Button whose visible text is themed: the small plain line under it and its accessible name. */
export interface CostumeButton {
  text: string;
  small: string;
  name: string;
}

// The search door.

const PLATE_TITLE = "Night Desk";
const PLATE_SMALL = "Search hotels";

export const doorCopy = {
  routeName: "Search hotels",
  /**
   * The scene heading: h1 at `/`, h2 in place. It shows "Night Desk" over the small "Search hotels" (the
   * mock's plate); its accessible name joins the two lines as two phrases.
   */
  plate: { title: PLATE_TITLE, small: PLATE_SMALL, name: `${PLATE_TITLE}, ${PLATE_SMALL}` },
  destination: {
    costume: "Where",
    label: "Destination",
    helper: "It rakes in what you type.",
    placesGroup: "Places",
    hotelsGroup: "Hotels",
    empty: "No place by that name in our directory",
    loading: "Looking up places",
    /** After 2 s without an answer (R04.1.12, amended 2026-12-01). */
    slow: "Still looking. The directory is slow tonight.",
    error: "Destination - the place list could not be loaded.",
    retry: "Try again",
  },
  stayDates: {
    costume: "Arriving, leaving",
    label: "Stay dates",
    checkIn: "Check-in",
    checkOut: "Check-out",
  },
  guests: {
    costume: "Guests",
    small: "One mark each",
    legend: "Guests",
    rooms: "Rooms",
  },
  filters: { costume: "Only show the doors that", plain: "Filters" } satisfies CostumePair,
  stars: { costume: "Have stars", label: "Stars" },
  sort: { costume: "In the order", label: "Sort by" },
  clearFilters: "Clear filters",
  // Each name begins with the visible costume words, then the plain meaning (WCAG 2.5.3 label in name).
  // The one action at `/` and in place (owner ruling 2026-11-22): in place, an unchanged search goes back
  // to the hall already shown.
  knock: { text: "Knock", small: "Search hotels", name: "Knock, search hotels" } satisfies CostumeButton,
  reasons: {
    chooseDestination: "Choose a destination from the list.",
    chooseDates: "Choose check-in and check-out dates.",
  },
} as const;

// The destination pages (.kiro/specs/destination-pages-seo). The door on a city page is the search door with the place
// fixed: its plate names the city over the small "Search hotels" (owner, 2026-12-02); every other word is doorCopy's.

export const destinationCopy = {
  /** The plate: "London" over "Search hotels"; its name reads the two lines as two phrases. */
  plate: (city: string) => ({ title: city, small: PLATE_SMALL, name: `${city}, ${PLATE_SMALL}` }),
  /** The plain city list on `/`, the same list the static home page carries. */
  linksName: "Hotels by city",
  linksHeading: "Hotels by city",
  allCities: "All cities",
  cityLink: (city: string): string => `${city} hotels`,
} as const;

/** The five sort options of R04.8.1, in order. */
export const SORT_OPTIONS: readonly { value: SortValue; label: string }[] = [
  { value: "recommended", label: "Recommended" },
  { value: "price_asc", label: "Price low to high" },
  { value: "price_desc", label: "Price high to low" },
  { value: "stars_desc", label: "Stars" },
  { value: "rating_desc", label: "Guest rating" },
];

export const nightsText = (nights: number): string => counted(nights, "night", "nights");

/** "Room 2" (the room fieldset legend). */
export const roomLegend = (room: number): string => `Room ${room}`;
export const adultsLabel = (room: number): string => `Adults in room ${room}`;
export const childrenLabel = (room: number): string => `Children in room ${room}`;
export const ageLabel = (child: number, room: number): string => `Age of child ${child} in room ${room}`;

const lowerFirst = (text: string): string => text.charAt(0).toLowerCase() + text.slice(1);

/** Accessible names of the brass stepper studs beside a Number Input: "Decrease adults in room 1". */
export const stepDown = (label: string): string => `Decrease ${lowerFirst(label)}`;
export const stepUp = (label: string): string => `Increase ${lowerFirst(label)}`;

/** "2 adults, 1 child, 1 room". Children are left out when there are none (R04.3.3). */
export function partySummaryText(adults: number, children: number, rooms: number): string {
  const parts = [counted(adults, "adult", "adults")];
  if (children > 0) parts.push(counted(children, "child", "children"));
  parts.push(counted(rooms, "room", "rooms"));
  return parts.join(", ");
}

/** A Number Input outside its range: names the input and the range (R04.3.4). */
export const rangeError = (label: string, min: number, max: number): string =>
  `${label} - enter a whole number from ${min} to ${max}.`;

/** An empty or out-of-range child age (R04.3.2). */
export const ageError = (child: number, room: number): string =>
  `${ageLabel(child, room)} - enter a whole number from 0 to ${MAX_CHILD_AGE}.`;

/** The allowed stay, given the last allowed check-in already formatted ("20 Nov 2027"). */
export const stayDatesRule = (lastCheckIn: string): string =>
  `choose a check-in from today to ${lastCheckIn} and a stay of 1 to ${MAX_NIGHTS} nights`;

/** The Date Picker's Field error, and the Knock reason while the dates are not valid (R04.2.5). */
export const stayDatesError = (lastCheckIn: string): string => `Stay dates - ${stayDatesRule(lastCheckIn)}.`;

/** Knock reason for a missing child age. */
export const enterAgeReason = (child: number, room: number): string => `Enter the age of child ${child} in room ${room}.`;

/** The accessible name of one Stars checkbox: "3 stars". */
export const starsOptionLabel = (stars: number): string => counted(stars, "star", "stars");

/** Plain names of the search parameters, for the message after a redirect to `/` (R04.4.5). */
export const PARAM_NAMES: Readonly<Record<SearchParam, string>> = {
  loc: "Destination",
  lt: "Destination",
  ln: "Destination",
  in: "Stay dates",
  out: "Stay dates",
  rooms: "Guests",
  sort: "Sort by",
  stars: "Stars",
  cur: "Currency",
};

/** "Some details were missing or not valid: Stay dates, Guests." Each name once, in the order given. */
export function invalidParamsMessage(params: readonly SearchParam[]): string {
  const names = [...new Set(params.map((p) => PARAM_NAMES[p]))];
  return `Some details were missing or not valid: ${names.join(", ")}.`;
}

// The results page.

export const resultsCopy = {
  routeName: "Search results",
  heading: { costume: "The hall", plain: "Search results" } satisfies CostumePair,
  plateName: "Change search and filters",
  progressLabel: "Search progress",
  listName: "Hotels",
  showMore: "Show more hotels",
  moreFailed: "More hotels could not be loaded.",
  changeDates: "Change dates",
  clearFilters: "Clear filters",
  /** The notices' "Search again" action (R04.4.9). */
  knockAgain: { text: "Knock again", small: "Search again", name: "Knock again, search again" } satisfies CostumeButton,
  searching: "Searching for hotels",
} as const;

/** "10 Dec to 13 Dec" (dates already formatted). */
export const stayRange = (checkIn: string, checkOut: string): string => `${checkIn} to ${checkOut}`;

/** The separator between the parts of the brass plate summary. */
export const PLATE_SEPARATOR = ", ";

/** The parts of the brass plate summary, in order: place, stay dates, party (dates already formatted). */
export const plateSummaryParts = (place: string, checkIn: string, checkOut: string, party: string): string[] => [
  place,
  stayRange(checkIn, checkOut),
  party,
];

/** The brass plate summary: "Brindle Bay, 10 Dec to 13 Dec, 2 adults, 1 room" (dates already formatted). */
export const plateSummary = (place: string, checkIn: string, checkOut: string, party: string): string =>
  plateSummaryParts(place, checkIn, checkOut, party).join(PLATE_SEPARATOR);

/**
 * The count on the brass plate and the door (R04.8.7): "8 hotels so far" while running, "8 hotels found"
 * once complete, each ending "with your filters" while a filter is set. Singular for 1; "0 hotels so far"
 * before the first result.
 */
export function countText(received: number, complete: boolean, filtered: boolean): string {
  const base = `${counted(received, "hotel", "hotels")} ${complete ? "found" : "so far"}`;
  return filtered ? `${base} with your filters` : base;
}

/** The completion announcement: "8 hotels found", "1 hotel found", "No hotels found" (R04.5.6). */
export const foundText = (hotels: number): string => (hotels === 0 ? "No hotels found" : countText(hotels, true, false));

// Notices (the Error Handling table of the design).

export interface NoticeText {
  /** The themed line, shown first; null when the notice has none. */
  costume: string | null;
  /** The plain meaning, also what the live region announces. */
  plain: string;
}

export const notices = {
  empty: { costume: "Nobody answers", plain: "No hotels found for these dates." },
  emptyFiltered: { costume: "Nobody answers", plain: "No hotels match these dates and filters." },
  rateLimited: { costume: "The spirits are restless", plain: "Too many searches right now." },
  switchboard: { costume: "The switchboard is silent", plain: "The booking system is not reachable." },
  lineQuiet: { costume: "The line went quiet", plain: "The search took too long." },
  cannotRead: { costume: "The desk cannot read that", plain: "A search detail is not valid." },
  stopped: { costume: "The rest of the hall is dark", plain: "The search stopped when you opened a door." },
  expired: { costume: "The night has moved on", plain: "These prices have expired. Searching again." },
} as const satisfies Record<string, NoticeText>;

/** The rate-limit plain line with its countdown: "Too many searches right now - try again in 8 seconds." */
export const rateLimitedCountdown = (seconds: number): string =>
  `Too many searches right now - try again in ${counted(seconds, "second", "seconds")}.`;

/**
 * The notice for a failed search, by error code. Null for the session errors, which the app shell's
 * ApiErrorState handles. Codes the search does not expect read as the switchboard notice.
 */
export function errorNotice(error: Pick<ApiError, "code">): NoticeText | null {
  switch (error.code) {
    case "session_required":
    case "session_rejected":
      return null;
    case "rate_limited":
      return notices.rateLimited;
    case "partner_timeout":
      return notices.lineQuiet;
    case "invalid_request":
      return notices.cannotRead;
    default:
      return notices.switchboard;
  }
}

/**
 * What the live region says when a search fails for want of a session. The notice itself is the app shell's
 * own state (the night clerk's check, or the cold room key); this is its plain fact and next step.
 */
export const sessionAnnouncements = {
  session_rejected: "The night clerk could not verify you are human - press Try again.",
  /**
   * While the search door is shown in place, Try again and Reload are behind it, in the hall. Knock with the
   * search unchanged goes back there with no new search (owner ruling 2026-11-22: one button in place).
   */
  session_rejected_door_open: "The night clerk could not verify you are human - press Knock to return to the results, then press Try again.",
  session_required: "Your room key has gone cold. The search needs a new session - reload the page to get one.",
  session_required_door_open: "Your room key has gone cold. The search needs a new session - press Knock to return to the results, then press Reload.",
} as const;

/** The announcement for a session error, or null for any other error. */
export function sessionAnnouncement(error: Pick<ApiError, "code">, doorOpen = false): string | null {
  switch (error.code) {
    case "session_rejected":
      return doorOpen ? sessionAnnouncements.session_rejected_door_open : sessionAnnouncements.session_rejected;
    case "session_required":
      return doorOpen ? sessionAnnouncements.session_required_door_open : sessionAnnouncements.session_required;
    default:
      return null;
  }
}

/**
 * Plain names of the filters the partner can report as ignored; unknown names are shown as received. The door
 * sends only Stars now, but the partner names stay mapped in case the partner reports them.
 */
export const FILTER_NAMES: Readonly<Record<string, string>> = {
  priceMax: "Maximum total price",
  stars: "Stars",
  name: "Hotel name contains",
};

/** "The booking system ignored these filters: Maximum total price, Stars." (R04.8.4) */
export function ignoredFiltersText(ignored: readonly string[]): string {
  // Own keys only: a partner name such as "constructor" must not find an inherited property.
  const usable = ignored.map((f) => f.trim()).filter((f) => f !== "");
  if (usable.length === 0) return "The booking system ignored some filters.";
  const names = [...new Set(usable.map((f) => (Object.hasOwn(FILTER_NAMES, f) ? (FILTER_NAMES[f] as string) : f)))];
  const noun = names.length === 1 ? "this filter" : "these filters";
  return `The booking system ignored ${noun}: ${names.join(", ")}.`;
}

// The hall.

export const hallCopy = {
  walkOn: { text: "Walk on", name: "Next hotel" },
  stepBack: { text: "Step back", name: "Previous hotel" },
  openDoor: { text: "Open the door", name: "View this hotel" },
  reasons: {
    firstDoor: "This is the first door.",
    lastDoor: "This is the last door.",
    /** While the search runs with no door yet (R04.11.4, amended 2026-12-01). */
    stillAnswering: "The hotels are still answering.",
    /** A stopped, timed-out or failed search with no door; its notice says what to do next. */
    endedEmpty: "The search ended before any hotel answered.",
  },
  searching: resultsCopy.searching,
} as const;

/**
 * The status line while the search runs (R07.4.4): "Checking the rooms. N hotels have answered." with N the
 * hotels received, singular for one and "No hotels" at zero.
 */
export function waitingStatus(answered: number): string {
  const n = Number.isFinite(answered) ? Math.max(0, Math.floor(answered)) : 0;
  if (n === 0) return "Checking the rooms. No hotels have answered.";
  return `Checking the rooms. ${n} ${n === 1 ? "hotel has" : "hotels have"} answered.`;
}

/** The brass tag of the narrow tap target: "Open door 3" (1-based door number). */
export const openDoorTag = (doorNumber: number): string => `Open door ${doorNumber}`;

// Hotel text parts (assembled by hotel-text.ts from formatted values).

export const hotelCopy = {
  /** "4 stars", "1 star" (`text` is the formatted value of `value`). */
  stars: (text: string, value: number): string => `${text} ${value === 1 ? "star" : "stars"}`,
  /** "rated 8.6" */
  rated: (rating: string): string => `rated ${rating}`,
  /** "rated 8.6 by 412 guests" (`countText` is the formatted value of `count`). */
  ratedBy: (rating: string, countText: string, count: number): string =>
    `rated ${rating} by ${countText} ${count === 1 ? "guest" : "guests"}`,
  /** "USD 412 total for 3 nights" */
  totalFor: (total: string, nights: number): string => `${total} total for ${nightsText(nights)}`,
  /** "USD 412 for 3 nights" (the visible row line) */
  totalStay: (total: string, nights: number): string => `${total} for ${nightsText(nights)}`,
  from: (total: string): string => `from ${total}`,
  freeCancellation: (date: string): string => `Free cancellation until ${date}`,
  seeTerms: "See cancellation terms",
  /** "Door 2 of 9" */
  door: (doorNumber: number, count: number): string => `Door ${doorNumber} of ${count}`,
} as const;
