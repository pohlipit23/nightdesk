import { z } from "zod";
import { CoordinatesSchema, GuestRatingSchema, ThumbnailSchema } from "./search";

export const PropertyParamsSchema = z.strictObject({
  id: z.string().min(1).max(128),
});
export type PropertyParams = z.infer<typeof PropertyParamsSchema>;

export const ImagesQuerySchema = z.strictObject({
  page: z.coerce.number().int().min(1).default(1),
  perPage: z.coerce.number().int().min(1).max(50).default(20),
});
export type ImagesQuery = z.infer<typeof ImagesQuerySchema>;

export const PropertyContentSchema = z.strictObject({
  id: z.string().min(1),
  name: z.string(),
  stars: z.number().nullable(),
  type: z.string().nullable(),
  address: z.string().nullable(),
  coordinates: CoordinatesSchema.nullable(),
  checkIn: z.string().nullable(),
  checkOut: z.string().nullable(),
  descriptions: z.record(z.string(), z.string()),
  amenities: z.array(z.string()),
  // The partner sends fees as text only, so each entry is one plain-text line such as "Resort fee: 50 per night".
  fees: z.strictObject({
    mandatory: z.array(z.string()),
    optional: z.array(z.string()),
  }),
  onsitePayments: z.strictObject({
    currency: z.string().regex(/^[A-Z]{3}$/).nullable(),
    types: z.array(z.string()),
  }),
  policies: z.array(z.string()),
  guestRating: GuestRatingSchema.nullable(),
});
export type PropertyContent = z.infer<typeof PropertyContentSchema>;

export const PropertyImageSchema = z.strictObject({
  id: z.string().min(1),
  urls: ThumbnailSchema,
  caption: z.string().nullable(),
});
export type PropertyImage = z.infer<typeof PropertyImageSchema>;

export const ImagesResponseSchema = z.strictObject({
  images: z.array(PropertyImageSchema),
  hasMore: z.boolean(),
  totalCount: z.number().int().min(0),
});
export type ImagesResponse = z.infer<typeof ImagesResponseSchema>;
