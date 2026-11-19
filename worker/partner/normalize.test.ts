import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { OfferSchema, RoomsResponseSchema } from "../../shared/schemas/offer";
import { PlacesResponseSchema } from "../../shared/schemas/place";
import { ImagesResponseSchema, PropertyContentSchema } from "../../shared/schemas/property";
import { HotelSummarySchema, SearchPageSchema } from "../../shared/schemas/search";
import {
  normalizeHotel,
  normalizeImages,
  normalizeOffer,
  normalizePlaces,
  normalizeProperty,
  normalizeRooms,
  normalizeSearchPage,
  toMinorUnits,
} from "./normalize";
import {
  PartnerImagesDataSchema,
  PartnerPlacesDataSchema,
  PartnerPropertySchema,
  PartnerRoomsDataSchema,
  PartnerSearchDataSchema,
} from "./schemas";

const money = fc.integer({ min: 0, max: 99_999_999 }).map((n) => n / 100);
const word = fc.stringMatching(/^[A-Za-z0-9 ]{1,20}$/);
const maybe = <T>(a: fc.Arbitrary<T>) => fc.option(a, { nil: undefined });
const extras = fc.dictionary(fc.stringMatching(/^x_[a-z]{1,6}$/), fc.oneof(fc.string(), fc.integer(), fc.constant(null)), { maxKeys: 3 });
const anyPair = fc.tuple(fc.double({ min: -400, max: 400, noNaN: true }), fc.double({ min: -200, max: 200, noNaN: true }));
const httpsUrl = word.map((w) => `https://img.example.test/${w.replace(/ /g, "_")}.jpg`);

const hotel = fc
  .record({
    id: fc.stringMatching(/^[0-9]{1,8}$/),
    name: word,
    star: fc.option(fc.double({ min: 1, max: 5, noNaN: true }), { nil: null }),
    address: fc.option(word, { nil: null }),
    location: fc.record({ point: fc.record({ type: fc.constant("Point"), coordinates: fc.oneof(anyPair.map((p) => [...p]), fc.constant([])) }) }),
    avatar: fc.option(fc.record({ sm: fc.option(httpsUrl, { nil: null }), md: fc.option(httpsUrl, { nil: null }), lg: fc.option(httpsUrl, { nil: null }) }), { nil: null }),
    ratings: fc.oneof(fc.constant({}), fc.record({ guest: fc.record({ overall: fc.double({ min: 0, max: 5, noNaN: true }), count: fc.nat(5000) }) })),
    night_count: maybe(fc.integer({ min: 1, max: 30 })),
    free_cancellation_deadline: fc.option(word, { nil: null }),
    price_info: fc.record({ total_amount: money, tax_amount: maybe(money) }),
  })
  .chain((h) => extras.map((x) => ({ ...x, ...h })));

const offer = fc
  .record({
    id: word.map((w) => `of_${w}`),
    price_info: fc.record({ total_amount: money, tax_amount: maybe(money) }),
    non_refundable: maybe(fc.boolean()),
    free_cancellation: maybe(fc.boolean()),
    free_cancellation_deadline: fc.option(word, { nil: null }),
    cancellations: fc.array(
      fc.record({
        from_date: fc.integer({ min: 0, max: 400 }).map((d) => `2026-${String(1 + (d % 12)).padStart(2, "0")}-${String(1 + (d % 28)).padStart(2, "0")}T00:00:00`),
        to_date: word,
        amount: money,
      }),
      { maxLength: 5 },
    ),
    rooms: fc.array(
      fc.record({
        idx: fc.integer({ min: 1, max: 4 }),
        name: word,
        board_basis: fc.option(word, { nil: null }),
        board_code: fc.option(fc.constantFrom("RO", "BB"), { nil: null }),
        amenities: fc.array(word, { maxLength: 3 }),
        images: fc.array(fc.record({ url: httpsUrl }), { maxLength: 2 }),
      }),
      { minLength: 1, maxLength: 4 },
    ),
  })
  .chain((o) => extras.map((x) => ({ ...x, ...o })));

const CTX = { currency: "USD" };

describe("toMinorUnits", () => {
  it("rounds half away from zero in the currency's exponent", () => {
    expect(toMinorUnits(430, "USD")).toBe(43000);
    expect(toMinorUnits(1.005, "USD")).toBe(101);
    expect(toMinorUnits(-1.005, "USD")).toBe(-101);
    expect(toMinorUnits(1500, "JPY")).toBe(1500);
    expect(toMinorUnits(1.2345, "KWD")).toBe(1235);
  });
});

describe("normalizeHotel", () => {
  it("swaps [lon, lat] into {lat, lon} and nulls out-of-range pairs", () => {
    const base = { id: "1", name: "Hotel", price_info: { total_amount: 10 } };
    expect(normalizeHotel({ ...base, location: { point: { coordinates: [55.5, 25.5] } } }, CTX)?.coordinates).toEqual({ lat: 25.5, lon: 55.5 });
    expect(normalizeHotel({ ...base, location: { point: { coordinates: [255.5, 25.5] } } }, CTX)?.coordinates).toBeNull();
    expect(normalizeHotel({ ...base, location: { point: { coordinates: [] } } }, CTX)?.coordinates).toBeNull();
  });

  it("returns null for a hotel without a price", () => {
    expect(normalizeHotel({ id: "1", name: "x" }, CTX)).toBeNull();
  });
});

describe("properties", () => {
  // Feature: partner-proxy, Property 1: Normalization yields valid route responses
  it("P03.1 normalization yields valid route responses", () => {
    fc.assert(
      fc.property(fc.array(hotel, { maxLength: 4 }), fc.array(offer, { maxLength: 3 }), (hotels, offers) => {
        const page = normalizeSearchPage(
          PartnerSearchDataSchema.parse({ search_id: "s1", results: hotels, total_count: hotels.length, progress: 1 }),
          CTX,
        );
        expect(SearchPageSchema.safeParse(page).success).toBe(true);
        expect(page.ignoredFilters).toEqual([]);
        expect(page.results).toHaveLength(hotels.length);
        page.results.forEach((r, i) => {
          expect(HotelSummarySchema.safeParse(r).success).toBe(true);
          const pair = hotels[i]?.location.point.coordinates ?? [];
          const [lon, lat] = pair;
          const inRange = lon !== undefined && lat !== undefined && Math.abs(lon) <= 180 && Math.abs(lat) <= 90;
          expect(r.coordinates).toEqual(inRange ? { lat, lon } : null);
        });
        const rooms = normalizeRooms(PartnerRoomsDataSchema.parse({ data: offers, meta: { board_basis_codes: [{ code: "RO", label: "Room only" }] } }), "USD");
        expect(RoomsResponseSchema.safeParse(rooms).success).toBe(true);
      }),
      { numRuns: 150 },
    );
  });

  it("P03.1 property content, places and images parse with the strict schemas", () => {
    fc.assert(
      fc.property(word, fc.array(httpsUrl, { maxLength: 3 }), anyPair, (name, urls, pair) => {
        const prop = normalizeProperty(
          PartnerPropertySchema.parse({
            id: "9",
            name,
            location: { point: { coordinates: [...pair] } },
            fees: null,
            descriptions: { headline: `<b>${name}</b>` },
            extra: 1,
          }),
        );
        expect(PropertyContentSchema.safeParse(prop).success).toBe(true);
        expect(prop.fees).toEqual([]);
        expect(prop.onsitePayments).toEqual([]);
        const images = normalizeImages(PartnerImagesDataSchema.parse({ images: urls.map((u) => ({ url: u, lg: u })), total_count: urls.length }), 50);
        expect(ImagesResponseSchema.safeParse(images).success).toBe(true);
        const places = normalizePlaces(PartnerPlacesDataSchema.parse({ places: [{ id: "1", type: "airport", code: "ABC", name }, { id: "2", type: "airport", name }] }));
        expect(PlacesResponseSchema.safeParse(places).success).toBe(true);
        expect(places.places).toHaveLength(1);
      }),
      { numRuns: 100 },
    );
  });

  // Feature: partner-proxy, Property 4: Money, refundable flag and room order are preserved
  it("P03.4 money, refundable flag and room order are preserved", () => {
    fc.assert(
      fc.property(offer, (o) => {
        const out = normalizeOffer(o, "USD");
        expect(out).not.toBeNull();
        if (!out) return;
        expect(OfferSchema.safeParse(out).success).toBe(true);
        expect(out.refundable).toBe(!(o.non_refundable ?? false));
        expect(out.total.amount).toBe(toMinorUnits(o.price_info.total_amount, "USD"));
        expect(Number.isInteger(out.total.amount)).toBe(true);
        expect(out.rooms.map((r) => r.idx)).toEqual(o.rooms.map((r) => r.idx));
        const froms = out.cancellations.map((c) => c.from);
        expect(froms).toEqual([...froms].sort());
        for (const c of out.cancellations) expect(Number.isInteger(c.fee.amount)).toBe(true);
      }),
      { numRuns: 150 },
    );
  });

  // Feature: partner-proxy, Property 13: Image filtering keeps only https images and paging data
  it("P03.13 keeps only https images and the reported paging data", () => {
    const image = fc.record({
      id: word,
      url: fc.constantFrom("https://i.example.test/a.jpg", "http://i.example.test/b.jpg", "//i.example.test/c.jpg"),
      sm: fc.option(fc.constantFrom("https://i.example.test/s.jpg", "http://i.example.test/s.jpg"), { nil: null }),
      caption: fc.option(word, { nil: null }),
    });
    fc.assert(
      fc.property(fc.array(image, { maxLength: 12 }), fc.integer({ min: 1, max: 50 }), fc.boolean(), fc.nat(500), (images, perPage, hasMore, totalCount) => {
        const out = normalizeImages(PartnerImagesDataSchema.parse({ images, has_more: hasMore, total_count: totalCount }), perPage);
        const expected = images.filter((i) => i.url.startsWith("https://") && (i.sm === null || i.sm.startsWith("https://"))).slice(0, perPage);
        expect(out.images.map((i) => i.id)).toEqual(expected.map((i) => i.id));
        expect(out.hasMore).toBe(hasMore);
        expect(out.totalCount).toBe(totalCount);
      }),
      { numRuns: 150 },
    );
  });
});
