import { z } from "zod";

export const LocationTypeSchema = z.enum(["place_id", "city_code", "airport_code", "property_id"]);
export type LocationType = z.infer<typeof LocationTypeSchema>;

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

export const PlacePropertySchema = z.strictObject({
  id: z.string().min(1),
  name: z.string(),
});
export type PlaceProperty = z.infer<typeof PlacePropertySchema>;

export const PlacesResponseSchema = z.strictObject({
  places: z.array(PlaceSchema),
  properties: z.array(PlacePropertySchema),
});
export type PlacesResponse = z.infer<typeof PlacesResponseSchema>;
