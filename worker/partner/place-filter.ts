import type { Place } from "../../shared/schemas/place";

// The destination list the guest picks from. The partner's /hotels/places returns every place whose name or
// parents match the text: a city, its airport, its districts, its parent region, and every golf club,
// hospital and station called after it. The partner has no `types` parameter (checked against its
// OpenAPI document and the live API 2026-11-22), so this pure function narrows the rows itself, the way the
// owner's easygds-demo-site does (it keeps only country, airport and administrative areas, and only places
// whose own name matches the text):
//  - only a destination type survives (`isDestinationType`);
//  - a row whose own name does not match the text is dropped;
//  - one row per city: a city, its vicinity and its airport are one destination.
// See .kiro/specs/front-desk-search (amended 2026-11-22, autocomplete dedupe).

/** A normalized place with the partner fields the filter needs and the display shape does not carry. */
export interface PlaceRow {
  place: Place;
  /** The partner `type`: "administrative_area_level_4", "airport", "point_of_interest", ... */
  type: string;
  /** The partner `code`: a city code on a city row, an airport code on an airport row. */
  code: string | null;
  /** `location.city_code`: the code of the city an airport serves ("LON" for LCY). */
  cityCode: string | null;
  /** `location.country_code`. */
  countryCode: string | null;
  /** The partner's `popular_score`: 1 for the places it ranks as most popular. */
  popularScore: number;
}

export interface PlaceFilterOptions {
  /** The text the guest typed. When given, rows whose own name does not match it are dropped. */
  q?: string;
  /** At most this many places are returned. */
  limit?: number;
}

/** easygds orders ties by type: country, then administrative_area_level_3, then _4, then the rest. */
const DESTINATION_TYPE_RANK: ReadonlyMap<string, number> = new Map([
  ["country", 0],
  ["administrative_area_level_3", 1],
  ["administrative_area_level_4", 2],
  ["city", 2],
  ["multi_city_vicinity", 2],
]);

/**
 * The partner types a search can use and a guest means by a destination: countries, cities (most come back
 * as `administrative_area_level_4`, regions as `_3`) and airports (which fold into their city). This is the
 * easygds-demo-site list (country, airport, administrative_area_level_3 and _4) plus the portal's own city
 * types, `city` and `multi_city_vicinity`.
 * Everything else is dropped: `point_of_interest`, stations, `property`, and also `neighborhood` and
 * `high_level_region`, because a live hotel search on those found no hotels for "Bangkok Noi", "Bangkok Old
 * Town", "Shibuya" or "Manhattan" (the neighborhood), so choosing one would end in an empty hall.
 */
export function isDestinationType(type: string): boolean {
  return DESTINATION_TYPE_RANK.has(type) || type === "airport";
}

/** Lower case, accents removed, spaces closed up: "Zürich  " and "zurich" read the same. */
export function foldPlaceText(text: string): string {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}

/** The comma-separated parts of a display name without a trailing "(KUL-Kuala Lumpur Intl.)" code. */
function segmentsOf(name: string): string[] {
  return foldPlaceText(name.replace(/\([^)]*\)\s*$/, ""))
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s !== "");
}

const withoutArticle = (s: string): string => s.replace(/^the /, "");
const ownName = (row: PlaceRow): string => segmentsOf(row.place.name)[0] ?? foldPlaceText(row.place.name);
const isAirport = (row: PlaceRow): boolean => row.place.locationType === "airport_code" || row.type === "airport";
const clean = (s: string | null): string => (s ?? "").trim().toUpperCase();

/**
 * True when the row's own name (the part before the first comma) starts with the text, the text starts
 * with it ("kuala lumpur malaysia" finds "Kuala Lumpur"), or the whole display name starts with the text.
 * A parent region that merely contains the text ("Federal Territory of Kuala Lumpur") does not match.
 */
function matchesQuery(row: PlaceRow, q: string): boolean {
  const own = ownName(row);
  if (own.startsWith(q) || withoutArticle(own).startsWith(q)) return true;
  if (own.length >= 2 && q.startsWith(own)) return true;
  return foldPlaceText(row.place.name).startsWith(q);
}

interface Group {
  /** Where the group first appeared in the partner's list; groups come out in this order. */
  first: number;
  /** The earliest city row: what the group stands for. */
  best: PlaceRow;
  cities: PlaceRow[];
  codes: Set<string>;
  /** The full name path and country, which tells "London, Ohio" from "London, Kentucky". */
  identity: string;
}

const identityOf = (row: PlaceRow): string => `${segmentsOf(row.place.name).join(",")}|${clean(row.countryCode)}`;

const sameCountry = (a: string | null, b: string | null): boolean => clean(a) === "" || clean(b) === "" || clean(a) === clean(b);

/**
 * The destinations for `rows`, one per city, in the order the partner ranked them:
 * - a row with a blank id or name, and a repeat of an earlier place id and type, is dropped;
 * - a row whose type is not a destination type (see `isDestinationType`) is dropped;
 * - with `q`, a row whose own name does not match the text is dropped, unless that would drop every row
 *   (the partner may know the text under another spelling, "Munich" for "Munchen");
 * - one city is one row. City rows with the same code, or with the same full name and country, are one city
 *   ("Kuala Lumpur" and its vicinity). An airport joins the city whose code is the airport's city code (LCY
 *   joins LON), or else the one city of the same name in the same country. A city beats an airport, then the
 *   partner's earlier row wins, and the group stands where it first appeared. An airport that joins no city
 *   is dropped, unless nothing else is left;
 * - "London, Ohio" and "London, Kentucky", or the same name in two countries, stay apart;
 * - at most `limit` are returned, after the merge.
 * The kept row's id and locationType are untouched, so choosing it searches the same destination.
 */
export function filterPlaces(candidates: readonly PlaceRow[], options: PlaceFilterOptions = {}): Place[] {
  const seenKeys = new Set<string>();
  let rows: PlaceRow[] = [];
  for (const row of candidates) {
    const key = `${row.place.locationType}:${row.place.id}`;
    if (row.place.id.trim() === "" || row.place.name.trim() === "" || seenKeys.has(key)) continue;
    seenKeys.add(key);
    if (isDestinationType(row.type)) rows.push(row);
  }

  const q = options.q === undefined ? "" : foldPlaceText(options.q);
  if (q !== "") {
    const relevant = rows.filter((row) => matchesQuery(row, q));
    if (relevant.length > 0) rows = relevant;
  }

  const index = new Map(rows.map((row, i) => [row, i] as const));
  const isCountry = (row: PlaceRow): boolean => row.type === "country";
  const groups: Group[] = [];
  const addCity = (row: PlaceRow, extra?: (g: Group) => boolean): void => {
    const code = clean(row.code);
    const identity = identityOf(row);
    const group = groups.find((g) => (code !== "" && g.codes.has(code)) || g.identity === identity || (extra?.(g) ?? false));
    if (group === undefined) {
      groups.push({ first: index.get(row) ?? 0, best: row, cities: [row], codes: new Set(code === "" ? [] : [code]), identity });
    } else {
      group.cities.push(row);
      group.first = Math.min(group.first, index.get(row) ?? group.first);
      if (code !== "") group.codes.add(code);
    }
  };
  // Cities and areas first, then countries: a country that shares its name with a city of the same country
  // ("Singapore", the city-state) is that city, so the city row stands for both.
  for (const row of rows) if (!isAirport(row) && !isCountry(row)) addCity(row);
  for (const row of rows) {
    if (isCountry(row)) addCity(row, (g) => !isCountry(g.best) && ownName(g.best) === ownName(row) && sameCountry(g.best.countryCode, row.countryCode));
  }

  const orphans: PlaceRow[] = [];
  for (const row of rows) {
    if (!isAirport(row)) continue;
    const wanted = [clean(row.cityCode), clean(row.code)].filter((c) => c !== "");
    let group = groups.find((g) => wanted.some((c) => g.codes.has(c)));
    if (group === undefined) {
      // No shared code: the one city of the same name in the same country.
      const named = groups.filter((g) => g.cities.some((c) => ownName(c) === ownName(row) && sameCountry(c.countryCode, row.countryCode)));
      if (named.length === 1) group = named[0];
    }
    if (group === undefined) orphans.push(row);
    else group.first = Math.min(group.first, index.get(row) ?? group.first);
  }

  const slots: { first: number; best: PlaceRow }[] = groups.map((g) => ({ first: g.first, best: g.best }));
  if (groups.length === 0) {
    // Only airports matched: one per city code (or, without codes, per name).
    const seen = new Map<string, { first: number; best: PlaceRow }>();
    for (const row of orphans) {
      const key = clean(row.cityCode) || clean(row.code) || identityOf(row);
      if (!seen.has(key)) seen.set(key, { first: index.get(row) ?? 0, best: row });
    }
    slots.push(...seen.values());
  }

  // easygds order: the name equals the text, then starts with it, then the rest; then the partner's popularity
  // (its `popular_score`, where easygds uses its own rank table); then type (country, level 3, level 4); and last
  // the partner's own order (easygds ends alphabetically; the partner's order is already by relevance).
  const tier = (row: PlaceRow): number => {
    if (q === "") return 0;
    const own = ownName(row);
    if (own === q) return 0;
    return own.startsWith(q) || withoutArticle(own).startsWith(q) ? 1 : 2;
  };
  const typeRank = (row: PlaceRow): number => DESTINATION_TYPE_RANK.get(row.type) ?? 3;
  slots.sort(
    (a, b) => tier(a.best) - tier(b.best) || b.best.popularScore - a.best.popularScore || typeRank(a.best) - typeRank(b.best) || a.first - b.first,
  );
  const limit = options.limit ?? Number.POSITIVE_INFINITY;
  return slots.slice(0, limit).map(({ best }) => ({ id: best.place.id, name: best.place.name, locationType: best.place.locationType }));
}