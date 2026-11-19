import type { LocationType } from "../../shared/schemas/place";

export interface MappedLocation {
  id: string;
  locationType: LocationType;
}

// Mapping from the "Resolve the destination" table of the hotels guide on https://developers.altovo.io.
export function mapPlaceType(
  type: string,
  id: string,
  code: string | null | undefined,
): MappedLocation | undefined {
  const hasCode = typeof code === "string" && code.length > 0;
  if (id.length === 0) return undefined;
  switch (type) {
    case "airport":
      return hasCode ? { id: code, locationType: "airport_code" } : undefined;
    case "city":
    case "multi_city_vicinity":
      return hasCode ? { id: code, locationType: "city_code" } : { id, locationType: "place_id" };
    case "property":
      return { id, locationType: "property_id" };
    default:
      return { id, locationType: "place_id" };
  }
}
