import bookingsFailed from "../../fixtures/partner/bookings.failed.json";
import bookingsProcessing from "../../fixtures/partner/bookings.processing.json";
import bookingsSuccess from "../../fixtures/partner/bookings.success.json";
import errorRateLimited from "../../fixtures/partner/error.rate-limited.json";
import optionsBookingContacts from "../../fixtures/partner/options.booking-contacts.json";
import optionsTravelers from "../../fixtures/partner/options.travelers.json";
import roomsTrials from "../../fixtures/partner/rooms.trials.json";
import searchTrials from "../../fixtures/partner/search.trials.json";
import shoppingBookInsufficient from "../../fixtures/partner/shopping-book.insufficient.json";
import shoppingBookProcessing from "../../fixtures/partner/shopping-book.processing.json";
import shoppingBookingsFound from "../../fixtures/partner/shopping-bookings.found.json";
import shoppingBookingsNotFound from "../../fixtures/partner/shopping-bookings.not-found.json";
import shoppingCartHeld from "../../fixtures/partner/shopping-cart.held.json";
import shoppingCartPriceChanged from "../../fixtures/partner/shopping-cart.price-changed.json";
import shoppingContactRejected from "../../fixtures/partner/shopping-contact.rejected.json";
import shoppingContactSaved from "../../fixtures/partner/shopping-contact.saved.json";
import shoppingPrebookConfirmed from "../../fixtures/partner/shopping-prebook.confirmed.json";
import shoppingPrebookErrorItems from "../../fixtures/partner/shopping-prebook.error-items.json";
import shoppingPrebookPriceDown from "../../fixtures/partner/shopping-prebook.price-down.json";
import shoppingPrebookPriceUp from "../../fixtures/partner/shopping-prebook.price-up.json";
import shoppingTravelersSaved from "../../fixtures/partner/shopping-travelers.saved.json";
import errorUpstreamFailure from "../../fixtures/partner/error.upstream-failure.json";
import imagesPage1 from "../../fixtures/partner/images.page-1.json";
import placesDefault from "../../fixtures/partner/places.default.json";
import placesBangkok from "../../fixtures/partner/places.bangkok.json";
import placesKualaLumpur from "../../fixtures/partner/places.kuala-lumpur.json";
import placesLondon from "../../fixtures/partner/places.london.json";
import placesSingapore from "../../fixtures/partner/places.singapore.json";
import propertyDefault from "../../fixtures/partner/property.default.json";
import roomsRefundable from "../../fixtures/partner/rooms.refundable.json";
import searchComplete from "../../fixtures/partner/search.complete.json";
import searchEmpty from "../../fixtures/partner/search.empty.json";
import searchStreamScript from "../../fixtures/partner/search-stream.script.json";
import type { PartnerCallContext, PartnerClient } from "./partner-client";
import { optionEntries, parseWith } from "./partner-client";
import {
  PartnerBookSchema,
  PartnerBookingSchema,
  PartnerCartSchema,
  PartnerPrebookSchema,
  SCOPE_OF_GROUP,
  noBookingForCart,
  normalizeBook,
  normalizeBooking,
  normalizeCart,
  normalizeOptions,
  normalizePrebook,
  type BookingResult,
  type PartnerCart,
} from "./shopping";
import { DEFAULT_CURRENCY, currencyExponent, resolveCurrency } from "../../shared/currency";
import {
  PartnerEnvelopeSchema,
  PartnerErrorObjectSchema,
  PartnerFailureError,
  PartnerHotelResultSchema,
  PartnerOfferSchema,
  PartnerImagesDataSchema,
  PartnerPlacesDataSchema,
  PartnerPropertySchema,
  PartnerRoomsDataSchema,
  PartnerSearchDataSchema,
  type PartnerFailure,
  type PartnerHotelResult,
  type PartnerImagesData,
  type PartnerOffer,
  type PartnerProperty,
  type PartnerRoomsData,
  type PartnerSearchData,
  type PartnerStream,
} from "./schemas";
import { z } from "zod";

// Destination ids that select an error fixture. Normal browsing never errors.
export const RESERVED_DESTINATIONS = { rateLimited: "nd-fixture-429", upstreamFailure: "nd-fixture-500" } as const;
// A destination that returns zero results.
export const EMPTY_DESTINATION = "nd-fixture-empty";
// A property id that the fixture partner does not know.
export const UNKNOWN_PROPERTY_ID = "nd-fixture-404";
// A search id that the fixture partner treats as expired.
export const EXPIRED_SEARCH_ID = "nd-fixture-expired";
export const FIXTURE_ETAG = '"nd-fixture-property-1"';
export const FIXTURE_FRAME_GAP_MS = 400;
const FIXTURE_RETRY_AFTER = "8";

// The trials hotel (brief 06): one invented hotel whose offers each select a stay scenario. It appears only for this
// destination, so every other fixture search, hotel and snapshot is unchanged.
export const TRIALS_DESTINATION = "nd-fixture-trials";
export const TRIALS_HOTEL_ID = "nd-h-trials";
// The search id of search.trials.json: the trials offers are served only to the search that listed the hotel.
export const TRIALS_SEARCH_ID = "nd-search-trials";
export const TRIALS_PLACE = { id: TRIALS_DESTINATION, code: null, type: "administrative_area_level_4", name: "The Trial Rooms" } as const;
// Reserved offer ids nd-fixture-offer-<scenario>. Any other offer is the happy path.
export const FIXTURE_OFFER_PREFIX = "nd-fixture-offer-";
export const FIXTURE_SCENARIOS = [
  "cart-price", // the cart reports a higher price
  "prebook-up", // the prebook total rises
  "prebook-down", // the prebook total falls
  "slips", // prebook error_items
  "quiet", // prebook timeout, at once
  "busy", // prebook 429, Retry-After 8
  "rejected", // contact 422 naming postcode
  "cart-fails", // cart 502
  "gone", // the cart is gone (404) on every later call
  "balance-short", // book 402 BFF-PAY-INSUFFICIENT: nothing is debited
  "book-failed", // book is accepted, then the booking reads failed
  "book-pending", // book is accepted, and the booking reads processing for ever
  "book-quiet", // book times out at once; a booking exists for the cart
  "book-unplaced", // book times out at once; no booking exists for the cart
] as const;
export type FixtureScenario = (typeof FIXTURE_SCENARIOS)[number] | "happy";
const PREBOOK_FIXTURE: Partial<Record<FixtureScenario, string>> = {
  slips: "shopping-prebook.error-items.json",
  "prebook-up": "shopping-prebook.price-up.json",
  "prebook-down": "shopping-prebook.price-down.json",
};
// The fixture cart carries its scenario in the shopping id, so every later call is stateless and deterministic.
export const FIXTURE_CART_PREFIX = "nd-fixture-cart.";

export function scenarioOfOffer(offerId: string): FixtureScenario {
  if (!offerId.startsWith(FIXTURE_OFFER_PREFIX)) return "happy";
  const name = offerId.slice(FIXTURE_OFFER_PREFIX.length);
  return (FIXTURE_SCENARIOS as readonly string[]).includes(name) ? (name as FixtureScenario) : "happy";
}

export function scenarioOfShoppingId(shoppingId: string): FixtureScenario {
  if (!shoppingId.startsWith(FIXTURE_CART_PREFIX)) return "happy";
  const name = shoppingId.slice(FIXTURE_CART_PREFIX.length);
  return (FIXTURE_SCENARIOS as readonly string[]).includes(name) ? (name as FixtureScenario) : "happy";
}

// A fixture booking carries its scenario in its reference, as the cart does in its shopping id, so reading it by code
// (GET /bookings/{code} sends no shopping id) is stateless too.
export const FIXTURE_BOOKING_PREFIX = "nd-fixture-booking.";

export function scenarioOfBookingCode(code: string): FixtureScenario {
  if (!code.startsWith(FIXTURE_BOOKING_PREFIX)) return "happy";
  const name = code.slice(FIXTURE_BOOKING_PREFIX.length);
  return (FIXTURE_SCENARIOS as readonly string[]).includes(name) ? (name as FixtureScenario) : "happy";
}

// A cart fixture writes its expiry as a duration from now ("+PT20M"); the fixture client resolves it on its clock,
// written as staging writes it: microseconds and a numeric offset ("2026-11-21T04:39:32.123000+00:00").
export function resolveExpireMarker(value: unknown, now: number): unknown {
  if (typeof value !== "string") return value;
  const m = /^\+PT(\d{1,4})M$/.exec(value);
  return m ? new Date(now + Number(m[1]) * 60_000).toISOString().replace(/\.(\d{3})Z$/, ".$1000+00:00") : value;
}

// The fixtures are written as of this UTC day: check-in 20 days on (2026-12-10), free cancellation until 18 days
// 18 hours on, fee windows from this day. The fixture client moves every date in them by whole days, from this day
// to the day its clock reads, so a free window is open and a fee lies ahead whatever day the run is on.
export const FIXTURE_ANCHOR_MS = Date.UTC(2026, 10, 20);
const DAY_MS = 86_400_000;

// A whole calendar date, or a date-time in every form `shared/partner-time.ts` reads ("2026-12-08",
// "2026-12-08T18:00:00Z", "2026-12-08 18:00+09", "...T18:00:00.000000+01:00").
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})([T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:Z|[+-](\d{2})(?::?(\d{2}))?)?)?$/;

/** Whole UTC days from the fixtures' anchor day to the day `now` falls on (negative before it). */
export function fixtureDayShift(now: number): number {
  return Math.floor((now - FIXTURE_ANCHOR_MS) / DAY_MS);
}

/**
 * The fixture value with every ISO date string moved `days` days, the rest of each string (time, fraction, zone)
 * kept as written. Strings that are not a whole real calendar date are returned as they are.
 */
export function shiftFixtureDates(value: unknown, days: number): unknown {
  if (days === 0 || !Number.isSafeInteger(days)) return value;
  if (typeof value === "string") {
    const m = ISO_DATE.exec(value);
    if (!m) return value;
    const [, y, mo, d, rest = "", hh = "0", mi = "0", ss = "0", oh = "0", om = "0"] = m;
    // A time or offset out of range ("T99:00") is not a date-time: left alone.
    if (Number(hh) > 23 || Number(mi) > 59 || Number(ss) > 59 || Number(oh) > 23 || Number(om) > 59) return value;
    // setUTCFullYear keeps years 0000-0099 as written (Date.UTC would read them as 1900-1999).
    const date = new Date(0);
    const base = date.setUTCFullYear(Number(y), Number(mo) - 1, Number(d));
    // Not a real calendar day ("2026-02-30"): left alone rather than rolled over.
    if (date.getUTCDate() !== Number(d) || date.getUTCMonth() !== Number(mo) - 1) return value;
    const moved = new Date(base + days * DAY_MS);
    const year = moved.getUTCFullYear();
    if (!Number.isFinite(year) || year < 0 || year > 9999) return value;
    return `${moved.toISOString().slice(0, 10)}${rest}`;
  }
  if (Array.isArray(value)) return value.map((v) => shiftFixtureDates(v, days));
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, shiftFixtureDates(v, days)]));
  }
  return value;
}

const LIVE_PLACES: readonly [RegExp, string][] = [
  [/\bkuala\s+lumpur\b/i, "places.kuala-lumpur.json"],
  [/\bbangkok\b/i, "places.bangkok.json"],
  [/\blondon\b/i, "places.london.json"],
  [/\bsingapore\b/i, "places.singapore.json"],
];

export type FixtureLoader = (name: string) => unknown;

const BUNDLE: Record<string, unknown> = {
  "places.default.json": placesDefault,
  "places.bangkok.json": placesBangkok,
  "places.kuala-lumpur.json": placesKualaLumpur,
  "places.london.json": placesLondon,
  "places.singapore.json": placesSingapore,
  "search.complete.json": searchComplete,
  "search.empty.json": searchEmpty,
  "search-stream.script.json": searchStreamScript,
  "property.default.json": propertyDefault,
  "images.page-1.json": imagesPage1,
  "rooms.refundable.json": roomsRefundable,
  "error.rate-limited.json": errorRateLimited,
  "error.upstream-failure.json": errorUpstreamFailure,
  "search.trials.json": searchTrials,
  "rooms.trials.json": roomsTrials,
  "shopping-cart.held.json": shoppingCartHeld,
  "shopping-cart.price-changed.json": shoppingCartPriceChanged,
  "options.travelers.json": optionsTravelers,
  "options.booking-contacts.json": optionsBookingContacts,
  "shopping-travelers.saved.json": shoppingTravelersSaved,
  "shopping-contact.saved.json": shoppingContactSaved,
  "shopping-contact.rejected.json": shoppingContactRejected,
  "shopping-prebook.confirmed.json": shoppingPrebookConfirmed,
  "shopping-prebook.price-up.json": shoppingPrebookPriceUp,
  "shopping-prebook.price-down.json": shoppingPrebookPriceDown,
  "shopping-prebook.error-items.json": shoppingPrebookErrorItems,
  "shopping-book.processing.json": shoppingBookProcessing,
  "shopping-book.insufficient.json": shoppingBookInsufficient,
  "bookings.success.json": bookingsSuccess,
  "bookings.processing.json": bookingsProcessing,
  "bookings.failed.json": bookingsFailed,
  "shopping-bookings.found.json": shoppingBookingsFound,
  "shopping-bookings.not-found.json": shoppingBookingsNotFound,
};

export const FIXTURE_NAMES: readonly string[] = Object.keys(BUNDLE);

// Fixtures are bundled at build time, so the Worker needs no file I/O.
export const bundledFixtureLoader: FixtureLoader = (name) => BUNDLE[name];

const StreamScriptSchema = z.object({
  frames: z.array(z.object({ event: z.string(), data: z.unknown() })),
});
type ScriptFrame = z.infer<typeof StreamScriptSchema>["frames"][number];

// Inputs are read this many digits past the minor unit, so a sub-cent search total keeps its ratio.
const EXTRA_DIGITS = 6;

// A partner decimal as an exact integer count of 10^-digits units, read the way `toMinorUnits` reads it.
function decimalUnits(amount: number, digits: number): bigint {
  const scaled = Math.round(Number((Math.abs(amount) * 10 ** digits).toPrecision(15)));
  return amount < 0 ? -BigInt(scaled) : BigInt(scaled);
}

// `amount * total / first` in whole minor units, exact in BigInt and rounded half away from zero by the
// integer remainder. Scaling in float major units let a result exactly on half a cent round either way
// on float noise.
function scaleMinor(amount: number, total: number, first: number, exponent: number): number {
  const digits = exponent + EXTRA_DIGITS;
  const product = decimalUnits(amount, digits) * decimalUnits(total, digits);
  const den = decimalUnits(first, digits) * 10n ** BigInt(EXTRA_DIGITS);
  const negative = product < 0n !== den < 0n;
  const p = product < 0n ? -product : product;
  const d = den < 0n ? -den : den;
  const quotient = p / d + (2n * (p % d) >= d ? 1n : 0n);
  return Number(negative ? -quotient : quotient);
}

// The template fixtures describe one hotel. These give each hotel in search.complete.json its own copy,
// and make the first offer cost what the search said, so the hall and the room door agree.
export function propertyFor(template: PartnerProperty, hotel: PartnerHotelResult): PartnerProperty {
  return {
    ...template,
    id: hotel.id,
    name: hotel.name,
    star: hotel.star ?? null,
    address: hotel.address ?? hotel.street_address ?? null,
    location: hotel.location ?? null,
    ratings: hotel.ratings ?? null,
  };
}

function suffixOf(id: string): string {
  return id.replace(/^nd-h-/, "");
}

export function imagesFor(template: PartnerImagesData, hotelId: string): PartnerImagesData {
  const suffix = suffixOf(hotelId);
  const move = (url: string | null | undefined) => (url ? url.replace("/p/", `/p/${suffix}/`) : url);
  return {
    ...template,
    images: template.images.map((img) => ({
      ...img,
      id: img.id ? `${img.id}-${suffix}` : img.id,
      ...(img.url === undefined ? {} : { url: move(img.url) ?? img.url }),
      sm: move(img.sm),
      md: move(img.md),
      lg: move(img.lg),
    })),
  };
}

// Amounts stay in major units, as the partner sends them; the scaling itself runs in minor units.
export function roomsFor(template: PartnerRoomsData, hotel: PartnerHotelResult, currency: string = DEFAULT_CURRENCY): PartnerRoomsData {
  const offers = template.data
    .map((raw) => PartnerOfferSchema.safeParse(raw))
    .filter((p) => p.success)
    .map((p) => p.data);
  const first = offers[0];
  const exponent = currencyExponent(currency);
  if (!first || decimalUnits(first.price_info.total_amount, exponent + EXTRA_DIGITS) <= 0n) return template;
  const firstTotal = first.price_info.total_amount;
  const scaled = (amount: number) => scaleMinor(amount, hotel.price_info.total_amount, firstTotal, exponent) / 10 ** exponent;
  const suffix = suffixOf(hotel.id);
  const scale = (offer: PartnerOffer, index: number): PartnerOffer => {
    const total = index === 0 ? hotel.price_info.total_amount : scaled(offer.price_info.total_amount);
    const tax = offer.price_info.tax_amount;
    return {
      ...offer,
      id: `${offer.id}-${suffix}`,
      price_info: { total_amount: total, ...(typeof tax === "number" ? { tax_amount: scaled(tax) } : {}) },
      // A fee equal to the old total stays equal to the new one; the rest keep their ratio.
      cancellations: (offer.cancellations ?? []).map((c) => ({
        ...c,
        amount: c.amount === offer.price_info.total_amount ? total : scaled(c.amount),
      })),
    };
  };
  return { ...template, data: offers.map(scale) };
}

function fail(failure: PartnerFailure): never {
  throw new PartnerFailureError(failure);
}

export function encodeSseFrame(frame: ScriptFrame): Uint8Array {
  return new TextEncoder().encode(`event: ${frame.event}\ndata: ${JSON.stringify(frame.data)}\n\n`);
}

export function createFixtureClient(
  loader: FixtureLoader,
  clock: { now(): number },
  sleep: (ms: number) => Promise<void>,
): PartnerClient {
  function raw(name: string): unknown {
    const value = loader(name);
    if (value === undefined) return fail({ kind: "fixture_missing", name });
    // Dates follow the clock (see FIXTURE_ANCHOR_MS), read once per fixture read.
    return shiftFixtureDates(value, fixtureDayShift(clock.now()));
  }

  function data(name: string): unknown {
    const value = raw(name);
    const envelope = PartnerEnvelopeSchema.safeParse(value);
    if (!envelope.success || typeof value !== "object" || value === null || !("data" in value)) {
      return fail({ kind: "contract", fieldPath: "data" });
    }
    return envelope.data.data;
  }

  function errorFixture(name: string, searchContext?: boolean): never {
    const parsed = PartnerErrorObjectSchema.safeParse(raw(name));
    if (!parsed.success) return fail({ kind: "contract", fieldPath: "$" });
    const status = parsed.data.httpStatus ?? 500;
    return fail({
      kind: "http",
      status,
      ...(status === 429 ? { retryAfterHeader: FIXTURE_RETRY_AFTER } : {}),
      partnerError: parsed.data,
      ...(searchContext ? { searchContext: true } : {}),
    });
  }

  function searchHotel(id: string): PartnerHotelResult | undefined {
    const name = id === TRIALS_HOTEL_ID ? "search.trials.json" : "search.complete.json";
    const page = parseWith(PartnerSearchDataSchema, data(name));
    for (const raw of page.results) {
      const hotel = PartnerHotelResultSchema.safeParse(raw);
      if (hotel.success && hotel.data.id === id) return hotel.data;
    }
    return undefined;
  }

  function roomsOf(searchId: string, propertyId: string): PartnerRoomsData {
    if (searchId === EXPIRED_SEARCH_ID) return fail({ kind: "http", status: 410, searchContext: true });
    // The trials offers keep their reserved ids, so they are served as written, and only to the search that listed
    // the trials hotel; any other search has no offers for it.
    if (propertyId === TRIALS_HOTEL_ID) {
      return searchId === TRIALS_SEARCH_ID ? parseWith(PartnerRoomsDataSchema, data("rooms.trials.json")) : { data: [], meta: null };
    }
    // The trials search listed only the trials hotel.
    if (searchId === TRIALS_SEARCH_ID) return { data: [], meta: null };
    const rooms = parseWith(PartnerRoomsDataSchema, data("rooms.refundable.json"));
    const hotel = searchHotel(propertyId);
    return hotel ? roomsFor(rooms, hotel) : rooms;
  }

  // The major-unit price the fixture rooms call quotes for an offer, so a happy cart holds exactly that price.
  function offerPrice(searchId: string, propertyId: string, offerId: string): number | undefined {
    // A failed lookup (an expired search) fails the cart as it would the rooms call. An offer the lookup does not list
    // keeps the cart fixture's own amounts.
    for (const raw of roomsOf(searchId, propertyId).data) {
      const offer = PartnerOfferSchema.safeParse(raw);
      if (offer.success && offer.data.id === offerId) return offer.data.price_info.total_amount;
    }
    return undefined;
  }

  function scenarioOf(ctx: PartnerCallContext): FixtureScenario {
    if (typeof ctx.shoppingId !== "string" || ctx.shoppingId.length === 0) return fail({ kind: "config" });
    return scenarioOfShoppingId(ctx.shoppingId);
  }

  // The booking record a scenario reads as. A booking is always in the stay currency, as a fixture cart is.
  function bookingFixture(scenario: FixtureScenario, doneName: string, knownCode?: string, ctx?: PartnerCallContext): BookingResult {
    const name = scenario === "book-failed" ? "bookings.failed.json" : scenario === "book-pending" ? "bookings.processing.json" : doneName;
    const currency = resolveCurrency(ctx?.currency);
    const code = knownCode ?? `${FIXTURE_BOOKING_PREFIX}${scenario}`;
    const booking = parseWith(PartnerBookingSchema, data(name));
    return normalizeBooking({ ...booking, code, currency_code: currency }, code, currency);
  }

  function goneIfVanished(scenario: FixtureScenario): void {
    if (scenario === "gone") fail({ kind: "http", status: 404, partnerError: { errorId: "nd-fixture-cart-gone", httpStatus: 404 } });
  }

  function framesFor(page: PartnerSearchData): ScriptFrame[] {
    return [
      { event: "meta", data: { search_id: page.search_id, ...(page.currency ? { currency: page.currency } : {}) } },
      { event: "results", data: { search_id: page.search_id, progress: 1, results: page.results } },
      { event: "done", data: { total_count: page.results.length } },
    ];
  }

  function throwIfReserved(destination: string): void {
    if (destination === RESERVED_DESTINATIONS.rateLimited) errorFixture("error.rate-limited.json");
    if (destination === RESERVED_DESTINATIONS.upstreamFailure) errorFixture("error.upstream-failure.json");
  }

  function framesToStream(frames: readonly ScriptFrame[]): PartnerStream {
    let i = 0;
    let aborted = false;
    const body = new ReadableStream<Uint8Array>({
      async pull(controller) {
        const frame = frames[i];
        if (aborted || frame === undefined) {
          controller.close();
          return;
        }
        if (i > 0) await sleep(FIXTURE_FRAME_GAP_MS);
        if (aborted) {
          controller.close();
          return;
        }
        i += 1;
        controller.enqueue(encodeSseFrame(frame));
      },
      cancel() {
        aborted = true;
      },
    }, { highWaterMark: 0 });
    return {
      body,
      abort() {
        aborted = true;
      },
    };
  }

  return {
    isFixture: true,

    async places(q) {
      // Four queries answer with what the live partner returned for them (captured 2026-11-22): cities, airports,
      // districts, parent regions and points of interest, so the Worker's filter has real rows to narrow.
      for (const [pattern, name] of LIVE_PLACES) if (pattern.test(q)) return parseWith(PartnerPlacesDataSchema, data(name));
      const places = parseWith(PartnerPlacesDataSchema, data("places.default.json"));
      // The trials destination is offered only to a query that asks for it.
      return /\btrials?\b/i.test(q) ? { ...places, places: [...places.places, { ...TRIALS_PLACE }] } : places;
    },

    async search(req) {
      throwIfReserved(req.location_id);
      if (req.location_id === TRIALS_DESTINATION) return parseWith(PartnerSearchDataSchema, data("search.trials.json"));
      const name = req.location_id === EMPTY_DESTINATION ? "search.empty.json" : "search.complete.json";
      return parseWith(PartnerSearchDataSchema, data(name));
    },

    async searchStream(req) {
      throwIfReserved(req.location_id);
      if (req.location_id === TRIALS_DESTINATION) {
        return framesToStream(framesFor(parseWith(PartnerSearchDataSchema, data("search.trials.json"))));
      }
      if (req.location_id === EMPTY_DESTINATION) {
        const page = parseWith(PartnerSearchDataSchema, data("search.empty.json"));
        return framesToStream([
          { event: "meta", data: { search_id: page.search_id } },
          { event: "results", data: { search_id: page.search_id, progress: 1, results: [] } },
          { event: "done", data: { total_count: 0 } },
        ]);
      }
      const script = parseWith(StreamScriptSchema, data("search-stream.script.json"));
      return framesToStream(script.frames);
    },

    async property(id, _ctx, etag) {
      if (id === UNKNOWN_PROPERTY_ID) return fail({ kind: "http", status: 404 });
      if (etag === FIXTURE_ETAG) return { notModified: true, etag: FIXTURE_ETAG };
      const property = parseWith(PartnerPropertySchema, data("property.default.json"));
      const hotel = searchHotel(id);
      return { notModified: false, property: hotel ? propertyFor(property, hotel) : { ...property, id }, etag: FIXTURE_ETAG };
    },

    async images(id, page) {
      if (id === UNKNOWN_PROPERTY_ID) return fail({ kind: "http", status: 404 });
      const images = imagesFor(parseWith(PartnerImagesDataSchema, data("images.page-1.json")), id);
      return page > 1 ? { ...images, images: [], has_more: false } : images;
    },

    async rooms(searchId, propertyId) {
      return roomsOf(searchId, propertyId);
    },

    async openCart(propertyId, input, ctx) {
      const scenario = scenarioOfOffer(input.offerId);
      if (scenario === "cart-fails") errorFixture("error.upstream-failure.json");
      const template = parseWith(
        PartnerCartSchema,
        data(scenario === "cart-price" ? "shopping-cart.price-changed.json" : "shopping-cart.held.json"),
      );
      // The cart holds what the rooms call quoted; the price-changed case moves it by the fixture's own difference.
      const quoted = offerPrice(input.searchId, propertyId, input.offerId);
      const price = template.product?.price_info;
      const delta = (price?.total_amount ?? 0) - (price?.old_amount ?? price?.total_amount ?? 0);
      // Major units, rounded once by normalizeCart exactly as the rooms call's amounts are.
      const total = quoted === undefined ? price?.total_amount : quoted + delta;
      const cart: PartnerCart = {
        ...template,
        shoppingId: `${FIXTURE_CART_PREFIX}${scenario}`,
        shopping: {
          ...template.shopping,
          expire_at: resolveExpireMarker(template.shopping?.expire_at, clock.now()) as string | null | undefined,
          // A fixture cart is always in the stay currency.
          currency_code: resolveCurrency(ctx.currency),
        },
        product: { price_info: { ...price, total_amount: total, old_amount: quoted ?? price?.old_amount } },
      };
      return normalizeCart(cart, resolveCurrency(ctx.currency));
    },

    async shoppingOptions(group, ctx) {
      goneIfVanished(scenarioOf(ctx));
      const name = group === "travelers" ? "options.travelers.json" : "options.booking-contacts.json";
      return normalizeOptions(optionEntries(data(name)), SCOPE_OF_GROUP[group]);
    },

    async setTravelers(_travelers, _fields, ctx) {
      goneIfVanished(scenarioOf(ctx));
      data("shopping-travelers.saved.json");
    },

    async setContact(_contact, _fields, ctx) {
      const scenario = scenarioOf(ctx);
      goneIfVanished(scenario);
      if (scenario === "rejected") errorFixture("shopping-contact.rejected.json");
      data("shopping-contact.saved.json");
    },

    async prebook(ctx) {
      const scenario = scenarioOf(ctx);
      goneIfVanished(scenario);
      // A timeout at once: the 30 s partner wait is not replayed.
      if (scenario === "quiet") return fail({ kind: "timeout" });
      if (scenario === "busy") errorFixture("error.rate-limited.json");
      const name = PREBOOK_FIXTURE[scenario] ?? "shopping-prebook.confirmed.json";
      return normalizePrebook(parseWith(PartnerPrebookSchema, data(name)), resolveCurrency(ctx.currency));
    },

    async book(_input, ctx) {
      const scenario = scenarioOf(ctx);
      goneIfVanished(scenario);
      if (scenario === "balance-short") errorFixture("shopping-book.insufficient.json");
      // A timeout at once: the 240 s partner wait is not replayed.
      if (scenario === "book-quiet" || scenario === "book-unplaced") return fail({ kind: "timeout" });
      const book = parseWith(PartnerBookSchema, data("shopping-book.processing.json"));
      return normalizeBook({ ...book, booking_code: `${FIXTURE_BOOKING_PREFIX}${scenario}` });
    },

    async bookingByShopping(ctx) {
      const scenario = scenarioOf(ctx);
      if (scenario === "book-unplaced") {
        try {
          errorFixture("shopping-bookings.not-found.json");
        } catch (e) {
          if (e instanceof PartnerFailureError && noBookingForCart(e.failure)) return null;
          throw e;
        }
      }
      return bookingFixture(scenario, "shopping-bookings.found.json", undefined, ctx);
    },

    async getBooking(code, ctx) {
      return bookingFixture(scenarioOfBookingCode(code), "bookings.success.json", code, ctx);
    },
  };
}
