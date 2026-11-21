import { z } from "zod";

// Night Desk searches a destination and shows the hotels in it, so a single property is not a search target.
export const LocationTypeSchema = z.enum(["place_id", "city_code", "airport_code"]);
export type LocationType = z.infer<typeof LocationTypeSchema>;

/** At most this many places are listed (R04.1.3). The Worker narrows to one row per city first, then cuts to this. */
export const MAX_PLACES = 8;

export const PlacesQuerySchema = z.strictObject({
  q: z.string().trim().min(3).max(80),
});
export type PlacesQuery = z.infer<typeof PlacesQuerySchema>;

export const PlaceSchema = z.strictObject({
  id: z.string().min(1),
  name: z.string(),
  locationType: LocationTypeSchema,
});
export type Place = z.infer<typeof PlaceSchema>;

export const PlacesResponseSchema = z.strictObject({
  places: z.array(PlaceSchema),
});
export type PlacesResponse = z.infer<typeof PlacesResponseSchema>;
