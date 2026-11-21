import type { Place } from "../../shared/schemas/place";

// The destination list the guest picks from. The partner's /hotels/places returns every place whose name or
// parents match the text: a city, its airport, its region and its neighbours, so "Kuala Lumpur" lists the
// same city three times. This pure function narrows the rows to one per city, the way the owner's
// easygds-demo-site does (its autocomplete keeps only places whose own name matches the text, lists
// destinations apart from airports, and merges rows by id). Night Desk has one list, so the airport
// of a city is dropped when the city itself is listed. See .kiro/specs/front-desk-search (amended
// 2026-11-22, autocomplete dedupe).

export interface PlaceFilterOptions {
  /** The text the guest typed. When given, rows whose own name does not match it are dropped. */
  q?: string;
  /** At most this many places are returned. */
  limit?: number;
}

/** Lower case, accents removed, spaces closed up: "Zürich  " and "zurich" read the same. */
export function foldPlaceText(text: string): string {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}

/** The comma-separated parts of a display name without a trailing "(KUL-Kuala Lumpur Intl.)" code. */
function segmentsOf(name: string): string[] {
  return foldPlaceText(name.replace(/\([^)]*\)\s*$/, ""))
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s !== "");
}

const withoutArticle = (s: string): string => s.replace(/^the /, "");

/**
 * True when the row's own name (the part before the first comma) starts with the text, the text starts
 * with it ("kuala lumpur malaysia" finds "Kuala Lumpur"), or the whole display name starts with the text.
 * A parent region that merely contains the text ("Federal Territory of Kuala Lumpur") does not match.
 */
function matchesQuery(candidate: Place, q: string): boolean {
  const own = segmentsOf(candidate.name)[0] ?? "";
  const full = foldPlaceText(candidate.name);
  if (own.startsWith(q) || withoutArticle(own).startsWith(q)) return true;
  if (own.length >= 2 && q.startsWith(own)) return true;
  return full.startsWith(q);
}

/** Lower is better: a city beats an airport, which is only a way into the city. */
const rankOf = (c: Place): number => (c.locationType === "airport_code" ? 1 : 0);

/** Both known and different means two countries; a missing country can belong to either. */
const sameCountry = (a: string, b: string): boolean => a === "" || b === "" || a === b;

interface Group {
  cityName: string;
  country: string;
  best: Place;
}

/**
 * One row per city, in the order the partner ranked them:
 * - a row with a blank id or name, and a repeat of an earlier place id and type, is dropped;
 * - with `q`, a row whose own name does not match the text is dropped, unless that would drop every row
 *   (the partner may know the text under another spelling, "Munich" for "Munchen");
 * - rows with the same city name in the same country are one city. The group keeps one row: a city beats an
 *   airport, then the partner's earlier row wins. It stands where the group's first row stood;
 * - the same name in different countries stays apart ("London, England" and "London, Ontario").
 * The kept row's id and locationType are untouched, so choosing it searches the same destination.
 */
export function filterPlaces(candidates: readonly Place[], options: PlaceFilterOptions = {}): Place[] {
  const seenKeys = new Set<string>();
  let rows: Place[] = [];
  for (const c of candidates) {
    const key = `${c.locationType}:${c.id}`;
    if (c.id.trim() === "" || c.name.trim() === "" || seenKeys.has(key)) continue;
    seenKeys.add(key);
    rows.push(c);
  }

  const q = options.q === undefined ? "" : foldPlaceText(options.q);
  if (q !== "") {
    const relevant = rows.filter((c) => matchesQuery(c, q));
    if (relevant.length > 0) rows = relevant;
  }

  const groups: Group[] = [];
  const slots: Group[] = [];
  for (const c of rows) {
    const segs = segmentsOf(c.name);
    const cityName = segs[0] ?? foldPlaceText(c.name);
    const country = segs.length > 1 ? (segs[segs.length - 1] ?? "") : "";
    const group = groups.find((g) => g.cityName === cityName && sameCountry(g.country, country));
    if (group === undefined) {
      const created: Group = { cityName, country, best: c };
      groups.push(created);
      slots.push(created);
      continue;
    }
    if (group.country === "") group.country = country;
    if (rankOf(c) < rankOf(group.best)) group.best = c;
  }

  const limit = options.limit ?? Number.POSITIVE_INFINITY;
  return slots.slice(0, limit).map(({ best }) => ({ id: best.id, name: best.name, locationType: best.locationType }));
}
