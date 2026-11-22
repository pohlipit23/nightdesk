import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Place } from "../../shared/schemas/place";
import { filterPlaces, foldPlaceText, isDestinationType, type PlaceRow } from "./place-filter";

interface Spec {
  id: string;
  name: string;
  type?: string;
  code?: string | null;
  cityCode?: string | null;
  country?: string | null;
  popular?: number;
  locationType?: Place["locationType"];
}

/** A partner row: a city (administrative_area_level_4, searched by place id) unless told otherwise. */
function row(s: Spec): PlaceRow {
  const type = s.type ?? "administrative_area_level_4";
  const airport = type === "airport";
  return {
    place: { id: s.id, name: s.name, locationType: s.locationType ?? (airport ? "airport_code" : "place_id") },
    type,
    code: s.code ?? null,
    cityCode: s.cityCode ?? null,
    countryCode: s.country ?? null,
    popularScore: s.popular ?? 0,
  };
}

const ids = (places: Place[]): string[] => places.map((p) => p.id);

const KL_CITY = row({ id: "kl", name: "Kuala Lumpur, Federal Territory of Kuala Lumpur, Malaysia", code: "KUL", country: "MY" });
const KL_AIRPORT = row({ id: "KUL", name: "Kuala Lumpur, Malaysia (KUL-Kuala Lumpur Intl.)", type: "airport", code: "KUL", cityCode: "KUL", country: "MY" });
const KL_TERRITORY = row({ id: "klt", name: "Federal Territory of Kuala Lumpur, Malaysia", type: "administrative_area_level_3", country: "MY" });
const KL_BIRD_PARK = row({ id: "bp", name: "Kuala Lumpur Bird Park, Kuala Lumpur, Federal Territory of Kuala Lumpur, Malaysia", type: "point_of_interest", country: "MY" });
const KL_STATION = row({ id: "st", name: "Kuala Lumpur Station, Kuala Lumpur, Federal Territory of Kuala Lumpur, Malaysia", type: "train_station", country: "MY" });
const KL_SENTRAL = row({ id: "sn", name: "Kuala Lumpur Sentral, Kuala Lumpur, Lembah Pantai, Federal Territory of Kuala Lumpur, Malaysia", type: "neighborhood", country: "MY" });

describe("isDestinationType", () => {
  it.each(["country", "city", "multi_city_vicinity", "airport", "administrative_area_level_3", "administrative_area_level_4"])("keeps %s", (t) => {
    expect(isDestinationType(t)).toBe(true);
  });
  it.each(["point_of_interest", "train_station", "metro_station", "bus_station", "railway_station", "neighborhood", "high_level_region", "administrative_area_level_5", "administrative_area_level_2", "property", "region", ""])("drops %s", (t) => {
    expect(isDestinationType(t)).toBe(false);
  });
});

describe("filterPlaces: types", () => {
  it("drops points of interest, stations, neighborhoods and regions", () => {
    const out = filterPlaces([KL_CITY, KL_BIRD_PARK, KL_STATION, KL_SENTRAL, row({ id: "r", name: "Kuala Lumpur Old Town, Malaysia", type: "high_level_region" })], { q: "Kuala Lumpur" });
    expect(ids(out)).toEqual(["kl"]);
  });

  it("keeps a country, a level 3 area and a city, and puts the country first on a tie (easygds order)", () => {
    const out = filterPlaces([
      row({ id: "d", name: "Thai Town, Thai Province, Thailand", type: "administrative_area_level_4", country: "TH" }),
      row({ id: "p", name: "Thai Province, Thailand", type: "administrative_area_level_3", country: "TH" }),
      row({ id: "c", name: "Thailand", type: "country", country: "TH" }),
    ], { q: "tha" });
    expect(ids(out)).toEqual(["c", "p", "d"]);
  });
});

describe("filterPlaces: one row per city", () => {
  it("collapses a city, its airport and its territory to the city", () => {
    const out = filterPlaces([KL_AIRPORT, KL_CITY, KL_TERRITORY], { q: "Kuala Lumpur" });
    expect(out).toEqual([{ id: "kl", name: KL_CITY.place.name, locationType: "place_id" }]);
  });

  it("joins an airport to its city by city code (LCY serves LON)", () => {
    const london = row({ id: "l1", name: "London, England, United Kingdom", code: "LON", country: "GB" });
    const lcy = row({ id: "LCY", name: "London, United Kingdom (LCY-London City)", type: "airport", code: "LCY", cityCode: "LON", country: "GB" });
    expect(ids(filterPlaces([lcy, london]))).toEqual(["l1"]);
  });

  it("collapses two city rows with the same code (a city and its vicinity)", () => {
    const vicinity = row({ id: "v", name: "Kuala Lumpur, Malaysia", type: "multi_city_vicinity", code: "KUL", locationType: "city_code", country: "MY" });
    expect(ids(filterPlaces([KL_CITY, vicinity]))).toEqual(["kl"]);
  });

  it("keeps the partner's earlier city row, and the city when the airport came first, in the first row's place", () => {
    const other = row({ id: "o", name: "Ipoh, Perak, Malaysia", country: "MY" });
    expect(ids(filterPlaces([KL_AIRPORT, other, KL_CITY]))).toEqual(["kl", "o"]);
  });

  it("keeps the same name in different countries and different regions apart", () => {
    const rows = [
      row({ id: "uk", name: "London, England, United Kingdom", code: "LON", country: "GB" }),
      row({ id: "ar", name: "London, Arkansas, United States of America", country: "US" }),
      row({ id: "on", name: "London, Ontario, Canada", code: "YXU", country: "CA" }),
      row({ id: "oh", name: "London, Ohio, United States of America", country: "US" }),
      row({ id: "ky", name: "London, Kentucky, United States of America", code: "LOZ", country: "US" }),
      row({ id: "YXU", name: "London, ON, Canada (YXU-London Intl.)", type: "airport", code: "YXU", cityCode: "YXU", country: "CA" }),
      row({ id: "LOZ", name: "London, KY, United States of America (LOZ-London-Corbin)", type: "airport", code: "LOZ", cityCode: "LOZ", country: "US" }),
    ];
    expect(ids(filterPlaces(rows))).toEqual(["uk", "ar", "on", "oh", "ky"]);
  });

  it("joins a code-less airport to the one city of the same name in the same country", () => {
    const city = row({ id: "1", name: "Dubai, Dubai, United Arab Emirates", country: "AE" });
    const airport = row({ id: "DXB", name: "Dubai (DXB-Dubai Intl.)", type: "airport", country: "AE" });
    expect(ids(filterPlaces([airport, city]))).toEqual(["1"]);
  });

  it("drops an airport that joins no city while a destination is listed, and keeps it when nothing else is left", () => {
    const stray = row({ id: "SZB", name: "Subang, Malaysia (SZB-Sultan Abdul Aziz Shah)", type: "airport", code: "SZB", cityCode: "SZB", country: "MY" });
    expect(ids(filterPlaces([KL_CITY, stray]))).toEqual(["kl"]);
    expect(ids(filterPlaces([stray]))).toEqual(["SZB"]);
  });

  it("keeps the kept row's id and locationType, so choosing it searches the same destination", () => {
    const vicinity = row({ id: "KUL", name: "Kuala Lumpur, Malaysia", type: "multi_city_vicinity", code: "KUL", locationType: "city_code", country: "MY" });
    expect(filterPlaces([vicinity, KL_CITY])).toEqual([{ id: "KUL", name: "Kuala Lumpur, Malaysia", locationType: "city_code" }]);
  });

  it("keeps the partner's order across cities", () => {
    const rows = ["1", "2", "3"].map((n) => row({ id: n, name: `City ${n}, Region, Land`, country: "LA" }));
    expect(ids(filterPlaces(rows))).toEqual(["1", "2", "3"]);
  });
});

describe("filterPlaces: a city-state", () => {
  const singapore = row({ id: "3168", name: "Singapore, Singapore", code: "SIN", country: "SG", popular: 1 });
  const country = row({ id: "161", name: "Singapore", type: "country", code: "SG", country: "SG" });
  const river = row({ id: "r", name: "Singapore River, Singapore, Singapore", type: "neighborhood", country: "SG" });
  const zoo = row({ id: "z", name: "Singapore Zoo, Singapore, Singapore", type: "point_of_interest", country: "SG" });

  it("is one row: the city, with the country of the same name folded into it", () => {
    expect(filterPlaces([singapore, country, river, zoo], { q: "Singapore" })).toEqual([{ id: "3168", name: "Singapore, Singapore", locationType: "place_id" }]);
    expect(ids(filterPlaces([country, singapore], { q: "Singapore" }))).toEqual(["3168"]);
  });

  it("keeps a country whose name no city of that country shares", () => {
    const thailand = row({ id: "th", name: "Thailand", type: "country", country: "TH" });
    const bangkok = row({ id: "bk", name: "Bangkok, Bangkok Province, Thailand", code: "BKK", country: "TH" });
    expect(ids(filterPlaces([bangkok, thailand], { q: "Thailand" }))).toEqual(["th"]);
  });
});

describe("filterPlaces: order (easygds)", () => {
  it("puts a name equal to the text first, then names that start with it, whatever the partner order", () => {
    const rows = [
      row({ id: "b", name: "Bangkok Province, Thailand", type: "administrative_area_level_3", country: "TH" }),
      row({ id: "a", name: "Bangkok, Bangkok Province, Thailand", code: "BKK", country: "TH" }),
    ];
    expect(ids(filterPlaces(rows, { q: "Bangkok" }))).toEqual(["a", "b"]);
  });

  it("then puts the partner's more popular place first, then level 3 before level 4, then the partner's order", () => {
    const rows = [
      row({ id: "r", name: "Rome, Georgia, United States", country: "US" }),
      row({ id: "i", name: "Rome, Italy", type: "administrative_area_level_3", country: "IT" }),
      row({ id: "l", name: "Rome, Lazio, Italy", country: "IT", popular: 1 }),
      row({ id: "n", name: "Rome, New York, United States", country: "US" }),
    ];
    expect(ids(filterPlaces(rows, { q: "rome" }))).toEqual(["l", "i", "r", "n"]);
  });
});

describe("filterPlaces: the text", () => {
  it("drops a parent region that only contains the text, and keeps it when the text names it", () => {
    expect(ids(filterPlaces([KL_CITY, KL_TERRITORY], { q: "Kuala Lumpur" }))).toEqual(["kl"]);
    expect(ids(filterPlaces([KL_CITY, KL_TERRITORY], { q: "Federal" }))).toEqual(["klt"]);
  });

  it("matches a longer text, accents and a leading article", () => {
    const zurich = row({ id: "z", name: "Zürich, Zurich, Switzerland", country: "CH" });
    const trial = row({ id: "t", name: "The Trial Rooms" });
    expect(ids(filterPlaces([KL_CITY, zurich], { q: "kuala lumpur, malaysia" }))).toEqual(["kl"]);
    expect(ids(filterPlaces([KL_CITY, zurich], { q: "zurich" }))).toEqual(["z"]);
    expect(ids(filterPlaces([KL_CITY, trial], { q: "trial" }))).toEqual(["t"]);
  });

  it("falls back to every destination row when no row matches the text (another spelling)", () => {
    expect(ids(filterPlaces([row({ id: "m", name: "München, Bavaria, Germany" })], { q: "Munich" }))).toEqual(["m"]);
  });

  it("still drops other types when the text matches nothing", () => {
    expect(ids(filterPlaces([KL_BIRD_PARK], { q: "zzz" }))).toEqual([]);
  });
});

describe("filterPlaces: housekeeping", () => {
  it("limits the list after collapsing, so repeats do not use up the places", () => {
    const rows = [KL_CITY, KL_AIRPORT, ...["B", "C", "D"].map((n) => row({ id: n, name: `${n}, X, Land`, country: "LA" }))];
    expect(ids(filterPlaces(rows, { limit: 2 }))).toEqual(["kl", "B"]);
    expect(filterPlaces(rows, { limit: 0 })).toEqual([]);
  });

  it("drops blank ids and names, and a repeat of the same id and type", () => {
    const out = filterPlaces([row({ id: " ", name: "Blank id" }), row({ id: "x", name: " " }), KL_CITY, { ...KL_CITY }]);
    expect(ids(out)).toEqual(["kl"]);
  });

  it("returns nothing for nothing", () => {
    expect(filterPlaces([], { q: "abc" })).toEqual([]);
  });

  it("folds accents, case and spaces", () => {
    expect(foldPlaceText("  Zürich   ÅRE ")).toBe("zurich are");
  });

  it("property: only destination types, no repeated id and type, bounded, and every row comes from the input", () => {
    const type = fc.constantFrom("administrative_area_level_4", "airport", "point_of_interest", "neighborhood", "country", "train_station");
    const name = fc.constantFrom("Paris, Ile, France", "Paris, Texas, United States", "Lyon, Rhone, France", "Rome, Lazio, Italy", "Rome (ROM-Fiumicino)");
    const code = fc.constantFrom(null, "PAR", "LYS", "ROM");
    const spec = fc.record({ id: fc.constantFrom("a", "b", "c", "d", "e"), name, type, code, cityCode: code, country: fc.constantFrom(null, "FR", "US", "IT") });
    fc.assert(
      fc.property(fc.array(spec, { maxLength: 14 }), fc.integer({ min: 0, max: 6 }), fc.constantFrom(undefined, "par", "ro"), (specs, limit, q) => {
        const rows = specs.map(row);
        const out = filterPlaces(rows, q === undefined ? { limit } : { limit, q });
        expect(out.length).toBeLessThanOrEqual(limit);
        expect(new Set(out.map((p) => `${p.locationType}:${p.id}`)).size).toBe(out.length);
        for (const p of out) {
          const at = rows.findIndex((r) => r.place.id === p.id && r.place.locationType === p.locationType && r.place.name === p.name);
          expect(at).toBeGreaterThan(-1);
          expect(isDestinationType(rows[at]?.type ?? "")).toBe(true);
        }
      }),
    );
  });
});
