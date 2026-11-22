import { currencyExponent } from "../../shared/currency";
import type { Offer, OfferRoom, RoomsResponse } from "../../shared/schemas/offer";
import type { PlacesResponse } from "../../shared/schemas/place";
import type { ImagesResponse, PropertyContent, PropertyImage } from "../../shared/schemas/property";
import type { HotelSummary, Money, SearchPage } from "../../shared/schemas/search";
import { filterPlaces, type PlaceFilterOptions, type PlaceRow } from "./place-filter";
import { mapPlaceType } from "./place-type-map";
import { CAPTION_CAP, TEXT_CAP, toPlainText, toPlainTextItems } from "./sanitize";
import {
  PartnerHotelResultSchema,
  PartnerOfferSchema,
  PartnerPlaceSchema,
  type PartnerImagesData,
  type PartnerPlacesData,
  type PartnerProperty,
  type PartnerRoomsData,
  type PartnerSearchData,
} from "./schemas";

// The only rounding site: the partner sends decimal amounts in major units, rounded half away from zero here.
export function toMinorUnits(amount: number, currency: string): number {
  const factor = 10 ** currencyExponent(currency);
  const scaled = Number((Math.abs(amount) * factor).toPrecision(15));
  const rounded = Math.round(scaled);
  return amount < 0 && rounded !== 0 ? -rounded : rounded;
}

// The currency the partner says its amounts are in, when it says so in a usable form.
export function partnerCurrency(value: string | null | undefined): string | undefined {
  return typeof value === "string" && /^[A-Za-z]{3}$/.test(value) ? value.toUpperCase() : undefined;
}

function money(amount: number, currency: string): Money {
  return { amount: toMinorUnits(amount, currency), currency };
}

function nullableMoney(amount: number | null | undefined, currency: string): Money | null {
  return typeof amount === "number" ? money(amount, currency) : null;
}

export function toCoordinates(pair: readonly number[] | null | undefined): { lat: number; lon: number } | null {
  if (!pair || pair.length < 2) return null;
  const lon = pair[0];
  const lat = pair[1];
  if (lon === undefined || lat === undefined) return null;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
  return { lat, lon };
}

function isHttps(url: string): boolean {
  return url.startsWith("https://");
}

function httpsSizes(sizes: { sm?: string | null; md?: string | null; lg?: string | null } | null | undefined) {
  if (!sizes) return null;
  const out: { sm?: string; md?: string; lg?: string } = {};
  if (sizes.sm && isHttps(sizes.sm)) out.sm = sizes.sm;
  if (sizes.md && isHttps(sizes.md)) out.md = sizes.md;
  if (sizes.lg && isHttps(sizes.lg)) out.lg = sizes.lg;
  return Object.keys(out).length > 0 ? out : null;
}

function guestRating(r: { guest?: { overall: number; count: number } | null } | null | undefined) {
  const g = r?.guest;
  if (!g || !Number.isFinite(g.overall) || !Number.isFinite(g.count)) return null;
  return { overall: g.overall, count: Math.max(0, Math.round(g.count)) };
}

function dayNumber(iso: string): number | undefined {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return undefined;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86_400_000;
}

export interface HotelContext {
  currency: string;
  nights?: number;
}

export function normalizeHotel(input: unknown, ctx: HotelContext): HotelSummary | null {
  const parsed = PartnerHotelResultSchema.safeParse(input);
  if (!parsed.success) return null;
  const h = parsed.data;
  let nights = h.night_count;
  if (nights === undefined && h.checkin_date && h.checkout_date) {
    const a = dayNumber(h.checkin_date);
    const b = dayNumber(h.checkout_date);
    if (a !== undefined && b !== undefined) nights = b - a;
  }
  nights = Math.max(1, Math.round(nights ?? ctx.nights ?? 1));
  const address = h.address ?? h.street_address ?? null;
  return {
    id: h.id,
    name: toPlainText(h.name, TEXT_CAP),
    stars: h.star ?? null,
    address: address === null ? null : toPlainText(address, TEXT_CAP),
    coordinates: toCoordinates(h.location?.point?.coordinates),
    thumbnail: httpsSizes(h.avatar),
    guestRating: guestRating(h.ratings),
    nights,
    total: money(h.price_info.total_amount, ctx.currency),
    tax: nullableMoney(h.price_info.tax_amount, ctx.currency),
    freeCancellationDeadline: h.free_cancellation_deadline ?? null,
  };
}

export function normalizeHotels(inputs: readonly unknown[], ctx: HotelContext): HotelSummary[] {
  const out: HotelSummary[] = [];
  for (const item of inputs) {
    const hotel = normalizeHotel(item, ctx);
    if (hotel) out.push(hotel);
  }
  return out;
}

export function clamp01(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.min(1, Math.max(0, n));
}

export function normalizeSearchPage(data: PartnerSearchData, ctx: HotelContext): SearchPage {
  const currency = partnerCurrency(data.currency) ?? ctx.currency;
  return {
    searchId: data.search_id,
    progress: clamp01(data.progress),
    results: normalizeHotels(data.results, { ...ctx, currency }),
    totalCount: Math.max(0, Math.round(data.total_count)),
    page: Math.max(1, Math.round(data.page)),
    perPage: Math.max(1, Math.round(data.per_page)),
    hasMore: data.has_more,
    ignoredFilters: data.ignored_filters ?? [],
  };
}

function offerRoom(room: ReturnType<typeof PartnerOfferSchema.parse>["rooms"][number]): OfferRoom {
  const occ = room.occupancy;
  const adults = typeof occ?.adults === "number" ? occ.adults : null;
  const occupancy = adults === null ? null : adults + (typeof occ?.children === "number" ? occ.children : 0);
  const beds = (room.beds ?? [])
    .map((b) => {
      const label = b.size ?? b.type;
      if (!label) return "";
      const text = toPlainText(label, CAPTION_CAP);
      return typeof b.quantity === "number" && b.quantity > 1 ? `${b.quantity} x ${text}` : text;
    })
    .filter((s) => s.length > 0);
  const images = (room.images ?? [])
    .map((i) => i.lg ?? i.md ?? i.url ?? i.sm ?? "")
    .filter((u) => u.length > 0 && isHttps(u));
  const name = room.name ?? room.room_name ?? "";
  return {
    idx: Math.max(0, Math.trunc(room.idx)),
    name: toPlainText(name, CAPTION_CAP),
    boardBasis: room.board_basis ? toPlainText(room.board_basis, CAPTION_CAP) : null,
    boardCode: room.board_code ?? null,
    beds,
    occupancy,
    areaSqm: room.area?.square_meters ?? null,
    amenities: (room.amenities ?? []).map((a) => toPlainText(a, CAPTION_CAP)).filter((a) => a.length > 0),
    images,
    propertyRoomId: room.property_room_id ?? null,
  };
}

export function normalizeOffer(input: unknown, currency: string): Offer | null {
  const parsed = PartnerOfferSchema.safeParse(input);
  if (!parsed.success) return null;
  const o = parsed.data;
  const refundable = !(o.non_refundable ?? false);
  const cancellations = (o.cancellations ?? [])
    .map((c) => ({ from: c.from_date, to: c.to_date && c.to_date.length > 0 ? c.to_date : null, fee: money(c.amount, currency) }))
    .sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0));
  const valueAdds = (o.value_adds ?? [])
    .map((v) => toPlainText([v.title, v.body].filter((s): s is string => !!s).join(": "), TEXT_CAP))
    .filter((s) => s.length > 0);
  return {
    id: o.id,
    total: money(o.price_info.total_amount, currency),
    tax: nullableMoney(o.price_info.tax_amount, currency),
    refundable,
    freeCancellation: o.free_cancellation ?? false,
    freeCancellationDeadline: o.free_cancellation_deadline ?? null,
    cancellations,
    valueAdds,
    rooms: o.rooms.map(offerRoom),
  };
}

export function normalizeRooms(data: PartnerRoomsData, currency: string): RoomsResponse {
  const offers: Offer[] = [];
  for (const item of data.data) {
    const offer = normalizeOffer(item, currency);
    if (offer) offers.push(offer);
  }
  const boardLabels: Record<string, string> = {};
  for (const b of data.meta?.board_basis_codes ?? []) boardLabels[b.code] = toPlainText(b.label, CAPTION_CAP);
  return { offers, boardLabels };
}

function textList(values: readonly (string | null | undefined)[]): string[] {
  return values
    .map((v) => (v ? toPlainText(v, TEXT_CAP) : ""))
    .filter((v) => v.length > 0);
}

export function normalizeProperty(p: PartnerProperty): PropertyContent {
  const descriptions: Record<string, string> = {};
  for (const [key, value] of Object.entries(p.descriptions ?? {})) {
    const text = value ? toPlainText(value, TEXT_CAP) : "";
    if (text.length > 0) descriptions[key] = text;
  }
  return {
    id: p.id,
    name: toPlainText(p.name ?? "", TEXT_CAP),
    stars: p.star ?? null,
    type: p.type ?? null,
    address: p.address ? toPlainText(p.address, TEXT_CAP) : null,
    coordinates: toCoordinates(p.location?.point?.coordinates),
    checkIn: p.checkin?.begin_time ?? null,
    checkOut: p.checkout?.time ?? null,
    descriptions,
    amenities: textList((p.amenities ?? []).map((a) => a.name)),
    fees: {
      mandatory: p.fees?.mandatory ? toPlainTextItems(p.fees.mandatory, TEXT_CAP) : [],
      optional: p.fees?.optional ? toPlainTextItems(p.fees.optional, TEXT_CAP) : [],
    },
    onsitePayments: {
      currency: partnerCurrency(p.onsite_payments?.currency) ?? null,
      types: textList((p.onsite_payments?.types ?? []).map((t) => t.name)),
    },
    policies: textList([p.policies?.know_before_you_go]),
    guestRating: guestRating(p.ratings),
  };
}

export function normalizeImages(data: PartnerImagesData, perPage: number): ImagesResponse {
  const images: PropertyImage[] = [];
  for (const img of data.images) {
    const all = [img.url, img.sm, img.md, img.lg].filter((u): u is string => typeof u === "string" && u.length > 0);
    if (all.length === 0 || !all.every(isHttps)) continue;
    const urls: { sm?: string; md?: string; lg?: string } = {};
    if (img.sm) urls.sm = img.sm;
    if (img.md) urls.md = img.md;
    if (img.lg) urls.lg = img.lg;
    if (Object.keys(urls).length === 0 && img.url) urls.lg = img.url;
    const caption = img.caption ? toPlainText(img.caption, CAPTION_CAP) : "";
    images.push({
      id: img.id && img.id.length > 0 ? img.id : (img.url ?? all[0] ?? "image"),
      urls,
      caption: caption.length > 0 ? caption : null,
    });
    if (images.length >= perPage) break;
  }
  return { images, hasMore: data.has_more, totalCount: Math.max(0, Math.round(data.total_count)) };
}

/**
 * The name a guest picks from: the partner's long name ("London, England, United Kingdom"), so the Londons
 * in England, Ontario and Kentucky read apart. Stray spaces before commas are closed up. The short name
 * when there is no long one.
 */
function placeName(name: string, longName: string | null | undefined): string {
  const long = typeof longName === "string" ? longName.replace(/\s+,/g, ",").replace(/\s{2,}/g, " ").trim() : "";
  return long !== "" ? long : name;
}
/**
 * The partner rows as places, in the partner's order. A row of a type Night
 * Desk cannot search by (a property, an airport without a code) is skipped.
 */
function placeCandidates(data: PartnerPlacesData): PlaceRow[] {
  const places: PlaceRow[] = [];
  for (const raw of data.places) {
    const parsed = PartnerPlaceSchema.safeParse(raw);
    if (!parsed.success) continue;
    const mapped = mapPlaceType(parsed.data.type, parsed.data.id, parsed.data.code);
    if (!mapped) continue;
    places.push({
      place: { id: mapped.id, name: toPlainText(placeName(parsed.data.name, parsed.data.long_name), CAPTION_CAP), locationType: mapped.locationType },
      type: parsed.data.type,
      code: parsed.data.code ?? null,
      cityCode: parsed.data.location?.city_code ?? null,
      countryCode: parsed.data.location?.country_code ?? null,
      popularScore: parsed.data.popular_score ?? 0,
    });
  }
  return places;
}

/**
 * The places response. Without `options` every mappable row is kept in the partner's order. With
 * `options` the rows are narrowed to one per city (see `filterPlaces`): the route passes the text typed
 * and the number of rows the door lists.
 */
export function normalizePlaces(data: PartnerPlacesData, options?: PlaceFilterOptions): PlacesResponse {
  const candidates = placeCandidates(data);
  // The partner `properties` list is single hotels, which Night Desk does not offer as a search target.
  if (options) return { places: filterPlaces(candidates, options) };
  return { places: candidates.map((row) => row.place) };
}