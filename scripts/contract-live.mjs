// Calls the live partner API once per route and checks each response against the partner schemas.
// Output is limited to route names, field paths, schema issue kinds and HTTP status numbers. It never
// prints the key or any value from a response, and it writes nothing to disk.
// The schemas are TypeScript; Node strips the types when it imports them.
import { pathToFileURL } from "node:url";

const TIMEOUT_MS = 10_000;
const MAX_CHECKED_ITEMS = 5;

async function loadSchemas() {
  const schemas = await import(new URL("../worker/partner/schemas.ts", import.meta.url).href);
  const placeTypeMap = await import(new URL("../worker/partner/place-type-map.ts", import.meta.url).href);
  return { ...schemas, mapPlaceType: placeTypeMap.mapPlaceType };
}

function isoDayOffset(now, days) {
  const d = new Date(now());
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export async function runContract({
  env = process.env,
  fetchImpl = globalThis.fetch,
  now = () => Date.now(),
  out = (line) => console.log(line),
  load = loadSchemas,
} = {}) {
  const key = env.PARTNER_API_KEY;
  const base = env.PARTNER_API_BASE_URL;
  if (!key) {
    out("contract:live needs PARTNER_API_KEY in the environment. No calls were made.");
    return 1;
  }
  if (!base || !base.startsWith("https://")) {
    out("contract:live needs PARTNER_API_BASE_URL set to an https:// address. No calls were made.");
    return 1;
  }

  const s = await load();
  let problems = 0;

  async function call(route, method, path, query, body) {
    const url = new URL(path, base.endsWith("/") ? base : `${base}/`);
    for (const [k, v] of Object.entries(query ?? {})) url.searchParams.set(k, v);
    try {
      const res = await fetchImpl(url.toString(), {
        method,
        headers: {
          Authorization: `Bearer ${key}`,
          "User-Agent": "NightDesk-contract-check",
          Accept: "application/json",
          "X-Currency": "USD",
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!res.ok) {
        out(`${route}: call failed, HTTP ${res.status}`);
        problems += 1;
        return undefined;
      }
      const json = await res.json();
      if (typeof json !== "object" || json === null || !("data" in json)) {
        out(`${route}: mismatch at data (missing)`);
        problems += 1;
        return undefined;
      }
      return json.data;
    } catch {
      out(`${route}: call failed, no response in time or not JSON`);
      problems += 1;
      return undefined;
    }
  }

  function check(route, schema, value, prefix = "") {
    const result = schema.safeParse(value);
    if (result.success) return result.data;
    for (const issue of result.error.issues) {
      const path = [prefix, ...issue.path.map(String)].filter(Boolean).join(".") || "$";
      out(`${route}: mismatch at ${path} (${issue.code})`);
    }
    problems += 1;
    return undefined;
  }

  function checkItems(route, schema, items, prefix) {
    items.slice(0, MAX_CHECKED_ITEMS).forEach((item, i) => {
      check(route, schema, item, `${prefix}.${i}`);
    });
  }

  const placesData = await call("places", "GET", "hotels/places", { q: "london", language_code: "en-US" });
  const places = placesData === undefined ? undefined : check("places", s.PartnerPlacesDataSchema, placesData);

  const mapped = places?.places
    .map((p) => s.mapPlaceType(p.type, p.id, p.code))
    .find((m) => m !== undefined);

  let search;
  if (mapped) {
    const searchData = await call("search", "POST", "hotels/search", undefined, {
      location_id: mapped.id,
      location_type: mapped.locationType,
      check_in_date: isoDayOffset(now, 30),
      check_out_date: isoDayOffset(now, 31),
      rooms: [{ adults: 2 }],
      page: 1,
      per_page: 5,
    });
    search = searchData === undefined ? undefined : check("search", s.PartnerSearchDataSchema, searchData);
    if (search) checkItems("search", s.PartnerHotelResultSchema, search.results, "results");
  } else {
    out("search: skipped, places gave no usable destination");
    problems += 1;
  }

  const firstHotel = search?.results.find(
    (r) => typeof r === "object" && r !== null && typeof r.id === "string",
  );
  if (search && firstHotel) {
    const roomsData = await call("rooms", "GET", `hotels/search/${encodeURIComponent(search.search_id)}/rooms`, {
      hotel_id: firstHotel.id,
    });
    const rooms = roomsData === undefined ? undefined : check("rooms", s.PartnerRoomsDataSchema, roomsData);
    if (rooms) checkItems("rooms", s.PartnerOfferSchema, rooms.data, "data");
  } else {
    out("rooms: skipped, search gave no hotel");
    problems += 1;
  }

  out(problems === 0 ? "contract:live clean" : "contract:live found problems");
  return problems === 0 ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await runContract();
}
