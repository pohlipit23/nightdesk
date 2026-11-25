import { z } from "zod";

// Tolerant schemas written from https://developers.altovo.io (OpenAPI 3.1). Unknown fields are dropped,
// and only the fields Night Desk reads are required.

export const PartnerEnvelopeSchema = z.object({ data: z.unknown() });

export const PartnerErrorObjectSchema = z.object({
  errorId: z.string().optional(),
  httpStatus: z.number().optional(),
  message: z.string().optional(),
  context: z.unknown().optional(),
  correlationId: z.string().optional(),
});
export type PartnerErrorObject = z.infer<typeof PartnerErrorObjectSchema>;

const NullableString = z.string().nullable().optional();

export const PartnerPlaceSchema = z.object({
  id: z.string(),
  code: NullableString,
  type: z.string(),
  name: z.string(),
  /** "London, England, United Kingdom": tells apart places that share a name. */
  long_name: NullableString,
  /** An airport's `city_code` is the `code` of the city it serves ("LON" for "LCY"). Read leniently: an odd shape is ignored, not a failed row. */
  location: z.object({ country_code: NullableString, city_code: NullableString }).nullable().optional().catch(undefined),
  /** 1 for the places the partner ranks as most popular, else 0. */
  popular_score: z.number().nullable().optional().catch(undefined),
});

export const PartnerPlacesDataSchema = z.object({
  places: z.array(PartnerPlaceSchema).default([]),
});
export type PartnerPlacesData = z.infer<typeof PartnerPlacesDataSchema>;

export const PartnerPriceSchema = z.object({
  total_amount: z.number(),
  tax_amount: z.number().nullable().optional(),
});

export const PartnerImageSizesSchema = z.object({
  sm: NullableString,
  md: NullableString,
  lg: NullableString,
});

export const PartnerLocationSchema = z.object({
  point: z.object({ coordinates: z.array(z.number()).nullable().optional() }).nullable().optional(),
});

export const PartnerRatingsSchema = z.object({
  guest: z.object({ overall: z.number(), count: z.number() }).nullable().optional(),
});

export const PartnerHotelResultSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  star: z.number().nullable().optional(),
  address: NullableString,
  street_address: NullableString,
  location: PartnerLocationSchema.nullable().optional(),
  avatar: PartnerImageSizesSchema.nullable().optional(),
  ratings: PartnerRatingsSchema.nullable().optional(),
  checkin_date: z.string().optional(),
  checkout_date: z.string().optional(),
  night_count: z.number().optional(),
  free_cancellation_deadline: NullableString,
  price_info: PartnerPriceSchema,
});
export type PartnerHotelResult = z.infer<typeof PartnerHotelResultSchema>;

// Results stay unknown here so one bad hotel is dropped by the normalizer instead of failing the page.
export const PartnerSearchDataSchema = z.object({
  search_id: z.string(),
  currency: z.string().optional(),
  results: z.array(z.unknown()).default([]),
  total_count: z.number().default(0),
  page: z.number().default(1),
  per_page: z.number().default(20),
  has_more: z.boolean().default(false),
  progress: z.number().default(1),
  ignored_filters: z.array(z.string()).nullable().optional(),
});
export type PartnerSearchData = z.infer<typeof PartnerSearchDataSchema>;

export const PartnerStreamMetaSchema = z.object({ search_id: z.string(), currency: z.string().optional() });
export const PartnerStreamResultsSchema = z.object({
  search_id: z.string().optional(),
  progress: z.number().optional(),
  results: z.array(z.unknown()).default([]),
});
export const PartnerStreamDoneSchema = z.object({ total_count: z.number().default(0) });

export const PartnerPropertySchema = z.object({
  id: z.string().min(1),
  name: NullableString,
  star: z.number().nullable().optional(),
  type: NullableString,
  address: NullableString,
  location: PartnerLocationSchema.nullable().optional(),
  checkin: z.object({ begin_time: NullableString }).nullable().optional(),
  checkout: z.object({ time: NullableString }).nullable().optional(),
  descriptions: z.record(z.string(), z.string().nullable()).nullable().optional(),
  amenities: z.array(z.object({ name: NullableString })).nullable().optional(),
  fees: z.object({ mandatory: NullableString, optional: NullableString }).nullable().optional(),
  policies: z.object({ know_before_you_go: NullableString }).nullable().optional(),
  onsite_payments: z
    .object({
      currency: NullableString,
      types: z.array(z.object({ name: NullableString })).nullable().optional(),
    })
    .nullable()
    .optional(),
  ratings: PartnerRatingsSchema.nullable().optional(),
});
export type PartnerProperty = z.infer<typeof PartnerPropertySchema>;

export const PartnerImageSchema = z.object({
  id: NullableString,
  url: z.string().optional(),
  sm: NullableString,
  md: NullableString,
  lg: NullableString,
  caption: NullableString,
});
export type PartnerImage = z.infer<typeof PartnerImageSchema>;

export const PartnerImagesDataSchema = z.object({
  images: z.array(PartnerImageSchema).default([]),
  total_count: z.number().default(0),
  has_more: z.boolean().default(false),
});
export type PartnerImagesData = z.infer<typeof PartnerImagesDataSchema>;

export const PartnerOfferRoomSchema = z.object({
  idx: z.number(),
  name: NullableString,
  room_name: NullableString,
  board_basis: NullableString,
  board_code: NullableString,
  area: z.object({ square_meters: z.number().nullable().optional() }).nullable().optional(),
  occupancy: z
    .object({ adults: z.number().nullable().optional(), children: z.number().nullable().optional() })
    .nullable()
    .optional(),
  beds: z
    .array(
      z.object({
        size: NullableString,
        type: NullableString,
        quantity: z.number().nullable().optional(),
      }),
    )
    .nullable()
    .optional(),
  amenities: z.array(z.string()).nullable().optional(),
  images: z
    .array(z.object({ url: z.string().optional(), lg: NullableString, md: NullableString, sm: NullableString }))
    .nullable()
    .optional(),
  property_room_id: NullableString,
});

export const PartnerOfferSchema = z.object({
  id: z.string().min(1),
  price_info: PartnerPriceSchema,
  non_refundable: z.boolean().optional(),
  free_cancellation: z.boolean().optional(),
  free_cancellation_deadline: NullableString,
  cancellations: z
    .array(z.object({ from_date: z.string(), to_date: NullableString, amount: z.number() }))
    .nullable()
    .optional(),
  value_adds: z
    .array(z.object({ title: NullableString, body: NullableString }))
    .nullable()
    .optional(),
  rooms: z.array(PartnerOfferRoomSchema).default([]),
});
export type PartnerOffer = z.infer<typeof PartnerOfferSchema>;

// The rooms call nests its list: { data: { data: [offers], meta } } and the envelope adds one more level.
export const PartnerRoomsDataSchema = z.object({
  data: z.array(z.unknown()).default([]),
  meta: z
    .object({
      board_basis_codes: z.array(z.object({ code: z.string(), label: z.string() })).nullable().optional(),
    })
    .nullable()
    .optional(),
});
export type PartnerRoomsData = z.infer<typeof PartnerRoomsDataSchema>;

// A booking reference goes into a URL path (GET /bookings/{code}): visible ASCII only, and never a dot segment.
const BOOKING_CODE = /^[\x21-\x7e]{1,64}$/;

export function isBookingCode(value: unknown): value is string {
  return typeof value === "string" && BOOKING_CODE.test(value) && value !== "." && value !== "..";
}

export type PartnerFailure =
  | {
      kind: "http";
      status: number;
      retryAfterHeader?: string | null;
      partnerError?: PartnerErrorObject;
      searchContext?: boolean;
    }
  | { kind: "timeout" }
  | { kind: "network" }
  | { kind: "contract"; fieldPath: string; correlationId?: string }
  | { kind: "config" }
  | { kind: "fixture_missing"; name: string };

export class PartnerFailureError extends Error {
  // A plain field, not a parameter property: Node's type stripping (npm run contract:live) rejects those.
  readonly failure: PartnerFailure;
  constructor(failure: PartnerFailure) {
    super(`partner_failure:${failure.kind}`);
    this.failure = failure;
    this.name = "PartnerFailureError";
  }
}

export type PartnerPlaces = PartnerPlacesData;
export type PartnerSearchPage = PartnerSearchData;

export type PartnerPropertyResult =
  | { notModified: true; etag?: string }
  | { notModified: false; property: PartnerProperty; etag?: string };

export type PartnerImages = PartnerImagesData;
export type PartnerRooms = PartnerRoomsData;

export interface PartnerSearchBody {
  location_id: string;
  location_type: string;
  check_in_date: string;
  check_out_date: string;
  rooms: { adults: number; children?: number[] }[];
  page?: number;
  per_page?: number;
  sort?: string;
  filter?: Record<string, unknown>;
}

export interface PartnerStream {
  body: ReadableStream<Uint8Array>;
  abort(): void;
}
