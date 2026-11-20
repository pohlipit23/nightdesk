import { describe, expect, it, vi } from "vitest";
import { fetchPlaces, MAX_PLACES, placesQuery } from "./places";

const place = (id: string, name = `Place ${id}`) => ({ id, name, locationType: "place_id" });

function fetcher(body: unknown) {
  return vi.fn(async (path: string, init?: RequestInit) => {
    void path;
    void init;
    return body as never;
  });
}

describe("fetchPlaces", () => {
  it("asks GET /api/places with the trimmed, encoded text and the caller's signal", async () => {
    const get = fetcher({ data: { places: [place("a")] } });
    const signal = new AbortController().signal;
    await fetchPlaces("  São & Co ", signal, get);
    expect(get).toHaveBeenCalledWith(`/api/places?${new URLSearchParams({ q: "São & Co" })}`, { signal });
  });

  it("keeps the response order, drops blank rows and repeated ids, and lists at most 8", async () => {
    const rows = [place("a"), place(" ", "Blank id"), place("b", "  "), place("a", "Again"), ...Array.from({ length: 12 }, (_, i) => place(`p${i}`))];
    const places = await fetchPlaces("Bri", new AbortController().signal, fetcher({ data: { places: rows } }));
    expect(places).toHaveLength(MAX_PLACES);
    expect(places[0]).toEqual(place("a"));
    expect(places.map((p) => p.id)).toEqual(["a", "p0", "p1", "p2", "p3", "p4", "p5", "p6"]);
  });

  it("keeps a city code and an airport code that share an id", async () => {
    const rows = [place("LON"), { id: "LON", name: "London airports", locationType: "airport_code" }, place("LON", "Again")];
    const places = await fetchPlaces("Lon", new AbortController().signal, fetcher({ data: { places: rows } }));
    expect(places.map((p) => `${p.locationType}:${p.id}`)).toEqual(["place_id:LON", "airport_code:LON"]);
  });

  it("caps the query at 80 UTF-16 code units without splitting a pair", () => {
    expect(placesQuery(`${"x".repeat(79)}😀`)).toBe("x".repeat(79));
    expect(placesQuery(`${"x".repeat(78)}😀y`)).toBe(`${"x".repeat(78)}😀`);
  });

  it("sends a lone surrogate replaced, never throwing", async () => {
    const get = fetcher({ data: { places: [] } });
    await fetchPlaces("ab\uD800c", new AbortController().signal, get);
    expect(get.mock.calls[0]?.[0]).toBe(`/api/places?q=ab${encodeURIComponent("\uFFFD")}c`);
  });

  it("caps the query at 80 characters", async () => {
    const get = fetcher({ data: { places: [] } });
    await fetchPlaces("x".repeat(100), new AbortController().signal, get);
    expect(get.mock.calls[0]?.[0]).toBe(`/api/places?q=${"x".repeat(80)}`);
  });

  it("rejects a body that is not a places list", async () => {
    await expect(fetchPlaces("Bri", new AbortController().signal, fetcher({ places: [] }))).rejects.toThrow();
    await expect(fetchPlaces("Bri", new AbortController().signal, fetcher({ data: { places: [{ id: "a" }] } }))).rejects.toThrow();
  });

  it("passes a failed request on", async () => {
    const get = vi.fn(async () => {
      throw new Error("offline");
    });
    await expect(fetchPlaces("Bri", new AbortController().signal, get)).rejects.toThrow("offline");
  });
});
