import { describe, expect, it } from "vitest";
import { createClock, createIdGenerator, createSleep } from "../../shared/testing/helpers";
import { mapPartnerFailure } from "./errors";
import {
  EMPTY_DESTINATION,
  EXPIRED_SEARCH_ID,
  FIXTURE_ETAG,
  FIXTURE_NAMES,
  RESERVED_DESTINATIONS,
  UNKNOWN_PROPERTY_ID,
  bundledFixtureLoader,
  createFixtureClient,
} from "./fixtures";
import {
  normalizeHotels,
  normalizeImages,
  normalizePlaces,
  normalizeProperty,
  normalizeRooms,
  normalizeSearchPage,
} from "./normalize";
import type { PartnerCallContext } from "./partner-client";
import {
  PartnerErrorObjectSchema,
  PartnerFailureError,
  PartnerImagesDataSchema,
  PartnerPlacesDataSchema,
  PartnerPropertySchema,
  PartnerRoomsDataSchema,
  PartnerSearchDataSchema,
  type PartnerFailure,
  type PartnerSearchBody,
} from "./schemas";

const ctx: PartnerCallContext = { language: "en-US", currency: "USD" };
const body = (id: string): PartnerSearchBody => ({
  location_id: id,
  location_type: "place_id",
  check_in_date: "2026-12-10",
  check_out_date: "2026-12-13",
  rooms: [{ adults: 2 }],
});

function build() {
  const clock = createClock();
  const sleep = createSleep(clock);
  return { clock, sleep, client: createFixtureClient(bundledFixtureLoader, clock, sleep) };
}

async function failureOf(p: Promise<unknown>): Promise<PartnerFailure> {
  try {
    await p;
  } catch (e) {
    if (e instanceof PartnerFailureError) return e.failure;
    throw e;
  }
  throw new Error("expected a failure");
}

async function readAll(stream: ReadableStream<Uint8Array>, now: () => number) {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  const chunks: { at: number; text: string }[] = [];
  for (;;) {
    const r = await reader.read();
    if (r.done) break;
    chunks.push({ at: now(), text: decoder.decode(r.value) });
  }
  return chunks;
}

function dataOf(name: string): unknown {
  const v = bundledFixtureLoader(name) as { data: unknown };
  return v.data;
}

describe("fixture contract", () => {
  it("names every fixture <endpoint>.<case>.json in lowercase kebab-case", () => {
    for (const name of FIXTURE_NAMES) expect(name).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*\.[a-z0-9]+(-[a-z0-9]+)*\.json$/);
    for (const name of [
      "places.default.json",
      "search.complete.json",
      "search.empty.json",
      "search-stream.script.json",
      "property.default.json",
      "images.page-1.json",
      "rooms.refundable.json",
      "error.rate-limited.json",
      "error.upstream-failure.json",
    ]) {
      expect(FIXTURE_NAMES).toContain(name);
    }
  });

  it("parses every fixture with the partner schemas and reports file and field path on failure", () => {
    const checks: [string, { safeParse(v: unknown): { success: boolean; error?: { issues: { path: PropertyKey[] }[] } } }][] = [
      ["places.default.json", PartnerPlacesDataSchema],
      ["search.complete.json", PartnerSearchDataSchema],
      ["search.empty.json", PartnerSearchDataSchema],
      ["property.default.json", PartnerPropertySchema],
      ["images.page-1.json", PartnerImagesDataSchema],
      ["rooms.refundable.json", PartnerRoomsDataSchema],
    ];
    const problems: string[] = [];
    for (const [name, schema] of checks) {
      const r = schema.safeParse(dataOf(name));
      if (!r.success) problems.push(`${name}: ${r.error?.issues.map((i) => i.path.map(String).join(".")).join(", ")}`);
    }
    for (const name of ["error.rate-limited.json", "error.upstream-failure.json"]) {
      if (!PartnerErrorObjectSchema.safeParse(bundledFixtureLoader(name)).success) problems.push(name);
    }
    expect(problems).toEqual([]);
  });

  it("has the required inventory of invented data", () => {
    const search = PartnerSearchDataSchema.parse(dataOf("search.complete.json"));
    expect(normalizeHotels(search.results, { currency: "USD" })).toHaveLength(8);
    expect(PartnerSearchDataSchema.parse(dataOf("search.empty.json")).results).toHaveLength(0);

    const places = normalizePlaces(PartnerPlacesDataSchema.parse(dataOf("places.default.json")));
    expect(places.places.filter((p) => p.id !== EMPTY_DESTINATION).length).toBeGreaterThanOrEqual(3);
    expect(places.places.some((p) => p.id === EMPTY_DESTINATION)).toBe(true);

    const rooms = normalizeRooms(PartnerRoomsDataSchema.parse(dataOf("rooms.refundable.json")), "USD");
    expect(rooms.offers).toHaveLength(3);
    expect(rooms.offers.some((o) => !o.refundable)).toBe(true);

    const script = bundledFixtureLoader("search-stream.script.json") as { data: { frames: unknown[] } };
    expect(script.data.frames.length).toBeGreaterThanOrEqual(4);
  });

  it("matches the stored snapshots of normalized output", () => {
    const search = PartnerSearchDataSchema.parse(dataOf("search.complete.json"));
    expect(normalizeSearchPage(search, { currency: "USD" })).toMatchSnapshot("search.complete");
    expect(normalizeProperty(PartnerPropertySchema.parse(dataOf("property.default.json")))).toMatchSnapshot("property.default");
    expect(normalizeImages(PartnerImagesDataSchema.parse(dataOf("images.page-1.json")), 20)).toMatchSnapshot("images.page-1");
    expect(normalizeRooms(PartnerRoomsDataSchema.parse(dataOf("rooms.refundable.json")), "USD")).toMatchSnapshot("rooms.refundable");
  });

  it("holds no key-shaped strings, bearer tokens or real-looking hosts", () => {
    for (const name of FIXTURE_NAMES) {
      const text = JSON.stringify(bundledFixtureLoader(name));
      expect(text, name).not.toMatch(/[A-Za-z0-9_-]{32,}/);
      expect(text, name).not.toMatch(/bearer\s/i);
      expect(text, name).not.toMatch(/api[_-]?key/i);
      for (const url of text.match(/https?:\/\/[^"/]+/g) ?? []) expect(url, name).toBe("https://img.example.test");
    }
  });
});

describe("fixture client", () => {
  it("maps reserved destinations to the same codes as the live path", async () => {
    const { client } = build();
    const limited = await failureOf(client.search(body(RESERVED_DESTINATIONS.rateLimited), ctx));
    const live429 = mapPartnerFailure({ kind: "http", status: 429, retryAfterHeader: "8" }, createIdGenerator());
    const fixture429 = mapPartnerFailure(limited, createIdGenerator());
    expect(fixture429.status).toBe(live429.status);
    expect(fixture429.body.error.code).toBe("rate_limited");
    expect(fixture429.body.error.retryAfter).toBe(8);

    const down = await failureOf(client.search(body(RESERVED_DESTINATIONS.upstreamFailure), ctx));
    const live500 = mapPartnerFailure({ kind: "http", status: 500 }, createIdGenerator());
    expect(mapPartnerFailure(down, createIdGenerator()).body.error.code).toBe(live500.body.error.code);
    await expect(failureOf(client.searchStream(body(RESERVED_DESTINATIONS.rateLimited), ctx))).resolves.toMatchObject({ kind: "http", status: 429 });
  });

  it("serves a non-error fixture for any other destination", async () => {
    const { client } = build();
    for (const id of ["BRB", "SLM", "anything-else"]) {
      const page = await client.search(body(id), ctx);
      expect(page.results).toHaveLength(8);
    }
    expect((await client.search(body(EMPTY_DESTINATION), ctx)).results).toHaveLength(0);
  });

  it("maps a missing fixture to internal without any network call", async () => {
    const clock = createClock();
    const client = createFixtureClient(() => undefined, clock, createSleep(clock));
    const failure = await failureOf(client.search(body("BRB"), ctx));
    expect(failure).toEqual({ kind: "fixture_missing", name: "search.complete.json" });
    expect(mapPartnerFailure(failure, createIdGenerator()).body.error.code).toBe("internal");
  });

  it("serves property, images and rooms, with 304, unknown ids, empty extra pages and expired searches", async () => {
    const { client } = build();
    const first = await client.property("nd-h-1001", ctx);
    expect(first).toMatchObject({ notModified: false, etag: FIXTURE_ETAG });
    expect(await client.property("nd-h-1001", ctx, FIXTURE_ETAG)).toEqual({ notModified: true, etag: FIXTURE_ETAG });
    expect(await failureOf(client.property(UNKNOWN_PROPERTY_ID, ctx))).toMatchObject({ kind: "http", status: 404 });
    expect((await client.images("nd-h-1001", 1, 20, ctx)).images).toHaveLength(6);
    expect((await client.images("nd-h-1001", 2, 20, ctx)).images).toHaveLength(0);
    expect((await client.rooms("nd-search-0001", "nd-h-1001", ctx)).data).toHaveLength(3);
    const expired = await failureOf(client.rooms(EXPIRED_SEARCH_ID, "nd-h-1001", ctx));
    expect(mapPartnerFailure(expired, createIdGenerator()).body.error.code).toBe("search_expired");
  });

  it("replays the stream script 400 ms apart on the injected clock", async () => {
    const { client, clock, sleep } = build();
    const start = clock.now();
    const stream = await client.searchStream(body("BRB"), ctx);
    const chunks = await readAll(stream.body, clock.now);
    expect(chunks.length).toBeGreaterThanOrEqual(4);
    chunks.forEach((c, i) => {
      expect(Math.abs(c.at - start - i * 400)).toBeLessThanOrEqual(50);
    });
    expect(sleep.calls.every((ms) => ms === 400)).toBe(true);
    expect(chunks[0]?.text).toContain("event: meta");
    expect(chunks.at(-1)?.text).toContain("event: done");
  });
});
