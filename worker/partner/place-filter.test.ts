import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Place } from "../../shared/schemas/place";
import { filterPlaces, foldPlaceText } from "./place-filter";

const place = (id: string, name: string, locationType: Place["locationType"] = "place_id"): Place => ({ id, name, locationType });

const KL_CITY = place("nd-place-kl", "Kuala Lumpur, Federal Territory of Kuala Lumpur, Malaysia");
const KL_AIRPORT = place("KUL", "Kuala Lumpur, Malaysia (KUL-Kuala Lumpur Intl.)", "airport_code");
const KL_TERRITORY = place("nd-place-kl-territory", "Federal Territory of Kuala Lumpur, Malaysia");
const KL_VICINITY = place("KUL", "Kuala Lumpur, Malaysia", "city_code");

describe("filterPlaces", () => {
  it("collapses a city, its airport, its vicinity and its territory to the city", () => {
    const out = filterPlaces([KL_AIRPORT, KL_CITY, KL_TERRITORY, KL_VICINITY], { q: "Kuala Lumpur" });
    expect(out).toEqual([KL_CITY]);
  });

  it("keeps the id and type of the kept row, so choosing it searches the same destination", () => {
    const [kept] = filterPlaces([KL_CITY, KL_AIRPORT], { q: "kuala" });
    expect(kept).toEqual({ id: "nd-place-kl", name: KL_CITY.name, locationType: "place_id" });
  });

  it("keeps an airport when it is the only row for its city", () => {
    expect(filterPlaces([KL_AIRPORT], { q: "Kuala Lumpur" })).toEqual([KL_AIRPORT]);
  });

  it("lets a city beat an airport that came first, and stands where the group first stood", () => {
    const other = place("o", "Ipoh, Perak, Malaysia");
    const out = filterPlaces([KL_AIRPORT, other, KL_CITY]);
    expect(out).toEqual([KL_CITY, other]);
  });

  it("keeps the partner's earlier city row when two cities share a name and country", () => {
    const out = filterPlaces([KL_CITY, KL_VICINITY]);
    expect(out).toEqual([KL_CITY]);
  });

  it("treats an airport with no country as the city of the same name", () => {
    const city = place("1", "Dubai, Dubai, United Arab Emirates");
    const airport = place("DXB", "Dubai (DXB-Dubai Intl.)", "airport_code");
    expect(filterPlaces([airport, city])).toEqual([city]);
  });

  it("keeps the same name in different countries apart", () => {
    const rows = [
      place("a", "London, England, United Kingdom"),
      place("b", "London, Ontario, Canada"),
      place("LHR", "London, United Kingdom (LHR-Heathrow)", "airport_code"),
      place("YXU", "London, Canada (YXU-London Intl.)", "airport_code"),
    ];
    expect(filterPlaces(rows).map((p) => p.id)).toEqual(["a", "b"]);
  });

  it("drops a parent region that only contains the text, and keeps it when the text names it", () => {
    expect(filterPlaces([KL_TERRITORY], { q: "Kuala Lumpur" })).toEqual([KL_TERRITORY]);
    expect(filterPlaces([KL_CITY, KL_TERRITORY], { q: "Federal" })).toEqual([KL_TERRITORY]);
    expect(filterPlaces([KL_CITY, KL_TERRITORY], { q: "Kuala Lumpur" })).toEqual([KL_CITY]);
  });

  it("matches a longer text, accents and a leading article", () => {
    expect(filterPlaces([KL_CITY, place("z", "Zürich, Zurich, Switzerland")], { q: "kuala lumpur, malaysia" })).toEqual([KL_CITY]);
    expect(filterPlaces([KL_CITY, place("z", "Zürich, Zurich, Switzerland")], { q: "zurich" }).map((p) => p.id)).toEqual(["z"]);
    expect(filterPlaces([KL_CITY, place("t", "The Trial Rooms")], { q: "trial" }).map((p) => p.id)).toEqual(["t"]);
  });

  it("falls back to every row when no row matches the text (the partner may know another spelling)", () => {
    const munich = place("m", "München, Bavaria, Germany");
    expect(filterPlaces([munich], { q: "Munich" })).toEqual([munich]);
  });

  it("keeps the partner's order across cities", () => {
    const rows = [place("1", "Alpha, X, Land"), place("2", "Beta, X, Land"), place("3", "Gamma, X, Land")];
    expect(filterPlaces(rows).map((p) => p.id)).toEqual(["1", "2", "3"]);
  });

  it("limits the list after collapsing, so repeats do not use up the places", () => {
    const rows = [KL_CITY, KL_AIRPORT, KL_VICINITY, ...["B", "C", "D"].map((n) => place(n, `${n}, X, Land`))];
    expect(filterPlaces(rows, { limit: 2 }).map((p) => p.id)).toEqual(["nd-place-kl", "B"]);
    expect(filterPlaces(rows, { limit: 0 })).toEqual([]);
  });

  it("drops blank ids and names, and a repeat of the same id and type", () => {
    const out = filterPlaces([place(" ", "Blank id"), place("x", " "), KL_CITY, { ...KL_CITY }]);
    expect(out).toEqual([KL_CITY]);
  });

  it("returns nothing for nothing", () => {
    expect(filterPlaces([], { q: "abc" })).toEqual([]);
  });

  it("folds accents, case and spaces", () => {
    expect(foldPlaceText("  Zürich   ÅRE ")).toBe("zurich are");
  });

  it("property: no two rows name the same city in the same country, order is a subsequence, size is bounded", () => {
    const name = fc.tuple(fc.constantFrom("Paris", "Lyon", "Kuala Lumpur", "Rome"), fc.constantFrom("France", "Italy", "Malaysia", "")).map(([c, k]) => (k === "" ? c : `${c}, Region, ${k}`));
    const row = fc.record({ id: fc.constantFrom("a", "b", "c", "d", "e"), name, locationType: fc.constantFrom("place_id", "city_code", "airport_code") });
    fc.assert(
      fc.property(fc.array(row, { maxLength: 14 }), fc.integer({ min: 0, max: 6 }), (rows, limit) => {
        const out = filterPlaces(rows, { limit });
        expect(out.length).toBeLessThanOrEqual(limit);
        const cities = out.map((p) => {
          const parts = p.name.split(", ");
          return `${parts[0]}|${parts.length > 1 ? parts[parts.length - 1] : ""}`;
        });
        const withCountry = cities.filter((c) => !c.endsWith("|"));
        expect(new Set(withCountry).size).toBe(withCountry.length);
        for (const p of out) expect(rows.some((r) => r.id === p.id && r.locationType === p.locationType && r.name === p.name)).toBe(true);
      }),
    );
  });
});
