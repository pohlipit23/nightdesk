// Hand-run pull of the destination pages' sample hotels and place ids (.kiro/specs/destination-pages-seo,
// design component 4a, amended 2026-12-02, owner). Run it by hand against staging:
//   node scripts/sample-hotels.mjs            every city
//   node scripts/sample-hotels.mjs london     one city (the others in the file are kept)
// Never run by CI, `npm test` or a hook.
//
// - Reads PARTNER_API_KEY and PARTNER_API_BASE_URL from .dev.vars. The key goes only into the
//   Authorization header; it is never printed, logged or written. A failure prints the call, the HTTP
//   status and the partner errorId only.
// - For a city with no known place id: one GET hotels/places, then the city row in the right country.
// - Then POST hotels/search (place_id, two adults, two nights about 30 days ahead), repeated while
//   progress < 1, at most four calls, then up to two more pages. The first five usable results in the
//   partner's order whose address is in the city are kept (owner, 2026-12-03: Seattle keeps 3).
// - Writes only the SampleHotel fields (no price, offer id, search id or raw response) to
//   shared/destinations/sample-hotels.json. A city with fewer usable hotels than it needs stops the run.
// - About 3 s between calls: staging answered 429 after about 20 calls in a few seconds.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { shortAddress } from "./short-address.mjs";

const OUT = "shared/destinations/sample-hotels.json";
const GAP_MS = 3000;

// slug, the name typed into the places lookup, the country the row must be in, and a known id.
// The ids below were found by this script's lookup on 2026-12-03 (London's in task 1). Remove an id to
// look it up again.
const L4 = "administrative_area_level_4";
const CITIES = [
  { slug: "bangkok", name: "Bangkok", country: "TH", placeId: "178236", placeType: L4 },
  { slug: "london", name: "London", country: "GB", placeId: "178279", placeType: L4 },
  { slug: "singapore", name: "Singapore", country: "SG", placeId: "3168", placeType: L4 },
  { slug: "new-york", name: "New York", country: "US", placeId: "178293", placeType: L4 },
  { slug: "berlin", name: "Berlin", country: "DE", placeId: "179892", placeType: L4 },
  { slug: "sydney", name: "Sydney", country: "AU", placeId: "178312", placeType: L4 },
  { slug: "kuala-lumpur", name: "Kuala Lumpur", country: "MY", placeId: "180008", placeType: L4 },
  { slug: "paris", name: "Paris", country: "FR", placeId: "179898", placeType: L4 },
  { slug: "tokyo", name: "Tokyo", country: "JP", placeId: "179900", placeType: L4 },
  { slug: "los-angeles", name: "Los Angeles", country: "US", placeId: "178280", placeType: L4 },
  // Owner, 2026-12-03: staging has only 3 hotels with a Seattle address, so Seattle shows 3.
  { slug: "seattle", name: "Seattle", country: "US", placeId: "178307", placeType: L4, minHotels: 3 },
  { slug: "dubai", name: "Dubai", country: "AE", placeId: "553248635974547388", placeType: L4 },
];

/** Rows that stand for a whole city, best first. */
const TYPE_RANK = ["administrative_area_level_4", "city", "multi_city_vicinity", "administrative_area_level_3"];

function readVars() {
  const vars = Object.fromEntries(
    readFileSync(".dev.vars", "utf8")
      .split(/\r?\n/)
      .filter((l) => /^[A-Z_]+=/.test(l))
      .map((l) => {
        const i = l.indexOf("=");
        return [l.slice(0, i), l.slice(i + 1).trim().replace(/^"(.*)"$/, "$1")];
      }),
  );
  return { key: vars.PARTNER_API_KEY, base: (vars.PARTNER_API_BASE_URL ?? "").replace(/\/?$/, "/") };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fold = (s) => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

class PullError extends Error {}

function client({ key, base }) {
  let last = 0;
  return async function call(method, path, { query, body } = {}) {
    const wait = last + GAP_MS - Date.now();
    if (wait > 0) await sleep(wait);
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      last = Date.now();
      const url = new URL(path, base);
      for (const [k, v] of Object.entries(query ?? {})) url.searchParams.set(k, v);
      const res = await fetch(url, {
        method,
        headers: {
          Authorization: `Bearer ${key}`,
          "User-Agent": "NightDesk/sample-hotels (+https://nightdesk.09-09-09.com)",
          Accept: "application/json",
          "X-Currency": "USD",
          ...(body ? { "Content-Type": "application/json" } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      let json = null;
      try {
        json = await res.json();
      } catch {
        json = null;
      }
      if (res.ok) return json?.data;
      const errorId = typeof json?.errorId === "string" ? ` ${json.errorId}` : "";
      if (res.status === 429 && attempt === 1) {
        const after = Math.min(Number(res.headers.get("retry-after")) || 10, 60);
        console.log(`${method} ${path}: HTTP 429${errorId}, waiting ${after} s`);
        await sleep(after * 1000);
        continue;
      }
      throw new PullError(`${method} ${path}: HTTP ${res.status}${errorId}`);
    }
    throw new PullError(`${method} ${path}: no answer`);
  };
}

async function lookUp(call, city) {
  const data = await call("GET", "hotels/places", { query: { q: city.name, language_code: "en" } });
  const rows = (data?.places ?? [])
    .filter((p) => p && typeof p.id === "string" && typeof p.name === "string")
    .map((p) => ({ id: p.id, type: String(p.type ?? ""), name: p.name, country: p.location?.country_code ?? null, popular: p.popular_score ?? 0 }));
  const own = (row) => fold(row.name.split(",")[0]);
  const fits = rows.filter((r) => own(r) === fold(city.name) && TYPE_RANK.includes(r.type) && (r.country ?? "").toUpperCase() === city.country);
  fits.sort((a, b) => TYPE_RANK.indexOf(a.type) - TYPE_RANK.indexOf(b.type) || b.popular - a.popular);
  const chosen = fits[0];
  if (!chosen) {
    const seen = rows.slice(0, 8).map((r) => `${r.name} [${r.type}, ${r.country}]`).join("; ");
    throw new PullError(`${city.name}: no city row in ${city.country}. Rows seen: ${seen}`);
  }
  return chosen;
}

const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

function isPhoto(url) {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && u.host === "i.travelapi.com";
  } catch {
    return false;
  }
}

/**
 * True when the hotel's own address names the city and, if it ends in a country code, the city's country.
 * A place search also returns hotels in nearby towns (and once a hotel in another country), which a page
 * called "<City> hotels" must not show.
 */
function inCity(raw, city) {
  if (typeof raw !== "string") return false;
  const parts = raw.split(",").map((p) => p.trim()).filter((p) => p !== "");
  const last = parts[parts.length - 1] ?? "";
  if (/^[A-Z]{2}$/.test(last) && last !== city.country) return false;
  return parts.some((p) => fold(p) === fold(city.name));
}

function sampleOf(h, city) {
  const photoUrl = [h.avatar?.lg, h.avatar?.md, h.avatar?.sm].find((u) => typeof u === "string" && isPhoto(u));
  if (typeof h?.id !== "string" || !/^[A-Za-z0-9_-]{1,32}$/.test(h.id) || typeof h.name !== "string" || h.name.trim() === "" || !photoUrl) return null;
  const g = h.ratings?.guest;
  const guestRating =
    g && typeof g.overall === "number" && Number.isFinite(g.overall) && g.overall >= 0 && Number.isInteger(g.count) && g.count > 0
      ? { overall: g.overall, count: g.count }
      : null;
  return {
    propertyId: h.id,
    name: h.name.trim().slice(0, 120),
    star: typeof h.star === "number" && h.star > 0 && h.star <= 5 ? h.star : null,
    address: shortAddress(h.street_address ?? h.address ?? null, city.name),
    guestRating,
    photoUrl,
  };
}

async function hotelsFor(call, placeId, city) {
  const body = { location_id: placeId, location_type: "place_id", check_in_date: day(30), check_out_date: day(32), rooms: [{ adults: 2 }], per_page: 20 };
  let data;
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    data = await call("POST", "hotels/search", { body });
    if ((data?.progress ?? 1) >= 1 && (data?.results?.length ?? 0) >= 5) break;
  }
  const seen = new Set();
  const hotels = [];
  const take = (results) => {
    for (const h of results ?? []) {
      if (hotels.length === 5) return;
      const raw = h?.street_address ?? h?.address ?? null;
      const s = sampleOf(h, city);
      if (s === null || seen.has(s.propertyId) || !inCity(raw, city)) continue;
      seen.add(s.propertyId);
      // The hotel's public street address, printed for the owner's check (never a price or a raw response).
      console.log(`  ${s.propertyId}: ${raw}`);
      hotels.push(s);
    }
  };
  take(data?.results);
  // A place search also returns hotels in nearby towns; read up to two more pages of the same search.
  for (let page = 2; page <= 3 && hotels.length < 5 && data?.has_more === true; page += 1) {
    data = await call("POST", "hotels/search", { body: { ...body, page } });
    take(data?.results);
  }
  return hotels;
}

async function main() {
  const { key, base } = readVars();
  if (!key || !base.startsWith("https://")) {
    console.log("missing PARTNER_API_KEY or PARTNER_API_BASE_URL in .dev.vars");
    process.exit(1);
  }
  const only = process.argv[2];
  const todo = only ? CITIES.filter((c) => c.slug === only) : CITIES;
  if (todo.length === 0) {
    console.log(`unknown city ${only}`);
    process.exit(1);
  }
  const file = existsSync(OUT) ? JSON.parse(readFileSync(OUT, "utf8")) : { cities: {} };
  const call = client({ key, base });
  for (const city of todo) {
    try {
      const place = city.placeId ? { id: city.placeId, name: city.name, type: city.placeType } : await lookUp(call, city);
      const hotels = await hotelsFor(call, place.id, city);
      console.log(`${city.slug}: place ${place.id} "${place.name}" (${place.type}), ${hotels.length} hotels`);
      if (hotels.length < (city.minHotels ?? 5)) throw new PullError(`${city.name}: only ${hotels.length} usable hotels`);
      file.cities[city.slug] = { placeId: place.id, placeName: place.name, placeType: place.type, pulledOn: new Date().toISOString().slice(0, 10), hotels };
      writeFileSync(OUT, `${JSON.stringify(file, null, 2)}\n`);
    } catch (e) {
      console.log(e instanceof PullError ? e.message : `${city.name}: ${e?.name ?? "error"}`);
      console.log("Stopped. Cities written so far are kept.");
      process.exit(1);
    }
  }
}

await main();
