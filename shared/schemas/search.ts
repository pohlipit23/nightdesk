import { z } from "zod";
import { validateSearchRequest } from "../search-request-rules";
import { ApiErrorSchema } from "./errors-body";
import { LocationTypeSchema } from "./place";

export const MoneySchema = z.strictObject({
  amount: z.number().int(),
  currency: z.string().min(1),
});
export type Money = z.infer<typeof MoneySchema>;

export const CoordinatesSchema = z.strictObject({
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
});

export const GuestRatingSchema = z.strictObject({
  overall: z.number(),
  count: z.number().int().min(0),
});

export const ThumbnailSchema = z.strictObject({
  sm: z.string().optional(),
  md: z.string().optional(),
  lg: z.string().optional(),
});

export const RoomOccupancySchema = z.strictObject({
  adults: z.number(),
  children: z.array(z.number()),
});

export const SORT_VALUES = ["recommended", "price_asc", "price_desc", "stars_desc", "rating_desc"] as const;

// Structure only. Ranges and date rules live in validateSearchRequest so the SPA and the Worker share them.
export const SearchRequestShape = z.strictObject({
  location: z.strictObject({ id: z.string().min(1), type: LocationTypeSchema }),
  checkIn: z.string(),
  checkOut: z.string(),
  rooms: z.array(RoomOccupancySchema),
  page: z.number().optional(),
  perPage: z.number().optional(),
  currency: z.string().optional(),
  sort: z.enum(SORT_VALUES).optional(),
  filter: z
    .strictObject({
      priceMax: z
        .number()
        .positive()
        .optional()
        .describe(
          "Highest price for the whole stay, all rooms together, in major units of the search currency (800 means USD 800.00, not cents). Sent to the partner unchanged.",
        ),
      stars: z.array(z.number().int().min(1).max(5)).optional(),
      name: z.string().max(80).optional(),
    })
    .optional(),
});
export type SearchRequest = z.infer<typeof SearchRequestShape>;

export function createSearchRequestSchema(todayIso: () => string) {
  return SearchRequestShape.superRefine((req, ctx) => {
    const result = validateSearchRequest(req, todayIso());
    if (!result.ok) ctx.addIssue({ code: "custom", path: result.path, message: result.rule });
  });
}

export const HotelSummarySchema = z.strictObject({
  id: z.string().min(1),
  name: z.string(),
  stars: z.number().nullable(),
  address: z.string().nullable(),
  coordinates: CoordinatesSchema.nullable(),
  thumbnail: ThumbnailSchema.nullable(),
  guestRating: GuestRatingSchema.nullable(),
  nights: z.number().int().min(1),
  total: MoneySchema,
  tax: MoneySchema.nullable(),
  freeCancellationDeadline: z.string().nullable(),
});
export type HotelSummary = z.infer<typeof HotelSummarySchema>;

export const SearchPageSchema = z.strictObject({
  searchId: z.string().min(1),
  progress: z.number().min(0).max(1),
  results: z.array(HotelSummarySchema),
  totalCount: z.number().int().min(0),
  page: z.number().int().min(1),
  perPage: z.number().int().min(1),
  hasMore: z.boolean(),
  ignoredFilters: z.array(z.string()),
});
export type SearchPage = z.infer<typeof SearchPageSchema>;

export const StreamMetaSchema = z.strictObject({ type: z.literal("meta"), searchId: z.string().min(1) });
export const StreamResultsSchema = z.strictObject({
  type: z.literal("results"),
  progress: z.number().min(0).max(1).optional(),
  hotels: z.array(HotelSummarySchema),
});
export const StreamDoneSchema = z.strictObject({
  type: z.literal("done"),
  totalCount: z.number().int().min(0),
});
export const StreamErrorSchema = z.strictObject({ type: z.literal("error"), error: ApiErrorSchema });

export const StreamFrameSchema = z.discriminatedUnion("type", [
  StreamMetaSchema,
  StreamResultsSchema,
  StreamDoneSchema,
  StreamErrorSchema,
]);
export type StreamFrame = z.infer<typeof StreamFrameSchema>;
