import errorRateLimited from "../../fixtures/partner/error.rate-limited.json";
import errorUpstreamFailure from "../../fixtures/partner/error.upstream-failure.json";
import imagesPage1 from "../../fixtures/partner/images.page-1.json";
import placesDefault from "../../fixtures/partner/places.default.json";
import propertyDefault from "../../fixtures/partner/property.default.json";
import roomsRefundable from "../../fixtures/partner/rooms.refundable.json";
import searchComplete from "../../fixtures/partner/search.complete.json";
import searchEmpty from "../../fixtures/partner/search.empty.json";
import searchStreamScript from "../../fixtures/partner/search-stream.script.json";
import { DEFAULT_CURRENCY, currencyExponent } from "../../shared/currency";
import type { PartnerClient } from "./partner-client";
import { parseWith } from "./partner-client";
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

export type FixtureLoader = (name: string) => unknown;

const BUNDLE: Record<string, unknown> = {
  "places.default.json": placesDefault,
  "search.complete.json": searchComplete,
  "search.empty.json": searchEmpty,
  "search-stream.script.json": searchStreamScript,
  "property.default.json": propertyDefault,
  "images.page-1.json": imagesPage1,
  "rooms.refundable.json": roomsRefundable,
  "error.rate-limited.json": errorRateLimited,
  "error.upstream-failure.json": errorUpstreamFailure,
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
  _clock: { now(): number },
  sleep: (ms: number) => Promise<void>,
): PartnerClient {
  function raw(name: string): unknown {
    const value = loader(name);
    if (value === undefined) return fail({ kind: "fixture_missing", name });
    return value;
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
    const page = parseWith(PartnerSearchDataSchema, data("search.complete.json"));
    for (const raw of page.results) {
      const hotel = PartnerHotelResultSchema.safeParse(raw);
      if (hotel.success && hotel.data.id === id) return hotel.data;
    }
    return undefined;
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

    async places() {
      return parseWith(PartnerPlacesDataSchema, data("places.default.json"));
    },

    async search(req) {
      throwIfReserved(req.location_id);
      const name = req.location_id === EMPTY_DESTINATION ? "search.empty.json" : "search.complete.json";
      return parseWith(PartnerSearchDataSchema, data(name));
    },

    async searchStream(req) {
      throwIfReserved(req.location_id);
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
      if (searchId === EXPIRED_SEARCH_ID) return fail({ kind: "http", status: 410, searchContext: true });
      const rooms = parseWith(PartnerRoomsDataSchema, data("rooms.refundable.json"));
      const hotel = searchHotel(propertyId);
      return hotel ? roomsFor(rooms, hotel) : rooms;
    },
  };
}
