import { env } from "cloudflare:workers";
import type { Hono } from "hono";
import { createClock, createSleep, type TestClock } from "../../shared/testing/helpers";
import { createApp, type AppEnv } from "../index";
import type { CacheStore, StoredEntry } from "../lib/cache";
import { COOKIE_NAME, signSession, type Env } from "../lib/session";
import { bundledFixtureLoader, createFixtureClient } from "../partner/fixtures";
import { bindSearchId } from "../lib/search-binding";
import { EXPIRED_SEARCH_ID } from "../partner/fixtures";
import type { PartnerClient } from "../partner/partner-client";

export const SECRET = "test-session-secret-0123456789abcdef";
export const SID = "ab".repeat(16);
// Search ids as the browser sees them: bound to the test session.
export const SEARCH_ID_0001 = await bindSearchId("nd-search-0001", SID, SECRET);
export const EXPIRED_BOUND_ID = await bindSearchId(EXPIRED_SEARCH_ID, SID, SECRET);
export const CHECK_IN = "2026-12-10";
export const CHECK_OUT = "2026-12-12";

const allow: RateLimit = { limit: async () => ({ success: true }) };
export const deny: RateLimit = { limit: async () => ({ success: false }) };

export function stubEnv(over: Partial<Env> = {}): Env {
  return {
    ...(env as unknown as Env),
    SESSION_SECRET: SECRET,
    FIXTURE_MODE: "true",
    RL_SEARCH: allow,
    RL_PLACES: allow,
    RL_GENERAL: allow,
    RL_SESSION: allow,
    RL_AGENT: allow,
    ...over,
  };
}

export interface RecordingStore extends CacheStore {
  entries: Map<string, StoredEntry>;
  puts: string[];
}

export function memoryStore(): RecordingStore {
  const entries = new Map<string, StoredEntry>();
  const puts: string[] = [];
  return {
    entries,
    puts,
    async get(key) {
      return entries.get(key);
    },
    async put(key, entry) {
      puts.push(key);
      entries.set(key, entry);
    },
  };
}

export const throwingStore: CacheStore = {
  async get() {
    throw new Error("cache read failed");
  },
  async put() {
    throw new Error("cache write failed");
  },
};

export type PartnerMethod =
  | "places"
  | "search"
  | "searchStream"
  | "property"
  | "images"
  | "rooms"
  | "openCart"
  | "shoppingOptions"
  | "setTravelers"
  | "setContact"
  | "prebook"
  | "book"
  | "bookingByShopping"
  | "getBooking";

export interface CountingClient extends PartnerClient {
  calls: PartnerMethod[];
}

// Wraps a client and records each call, so a test can assert how many partner calls a request made.
export function counting(inner: PartnerClient): CountingClient {
  const calls: PartnerMethod[] = [];
  const wrap = <A extends unknown[], R>(name: PartnerMethod, fn: (...args: A) => R) =>
    (...args: A): R => {
      calls.push(name);
      return fn(...args);
    };
  return {
    isFixture: inner.isFixture,
    calls,
    places: wrap("places", inner.places.bind(inner)),
    search: wrap("search", inner.search.bind(inner)),
    searchStream: wrap("searchStream", inner.searchStream.bind(inner)),
    property: wrap("property", inner.property.bind(inner)),
    images: wrap("images", inner.images.bind(inner)),
    rooms: wrap("rooms", inner.rooms.bind(inner)),
    openCart: wrap("openCart", inner.openCart.bind(inner)),
    shoppingOptions: wrap("shoppingOptions", inner.shoppingOptions.bind(inner)),
    setTravelers: wrap("setTravelers", inner.setTravelers.bind(inner)),
    setContact: wrap("setContact", inner.setContact.bind(inner)),
    prebook: wrap("prebook", inner.prebook.bind(inner)),
    book: wrap("book", inner.book.bind(inner)),
    bookingByShopping: wrap("bookingByShopping", inner.bookingByShopping.bind(inner)),
    getBooking: wrap("getBooking", inner.getBooking.bind(inner)),
  };
}

export function fixtureClient(clock: TestClock): PartnerClient {
  return createFixtureClient(bundledFixtureLoader, clock, createSleep(clock));
}

export interface Harness {
  app: Hono<AppEnv>;
  clock: TestClock;
  store: RecordingStore;
  client: CountingClient;
  nowSec: number;
  cookie(): Promise<string>;
  get(path: string, over?: Partial<Env>): Promise<Response>;
  post(path: string, body: unknown, over?: Partial<Env>): Promise<Response>;
}

export function harness(options: { store?: CacheStore; client?: PartnerClient; clock?: TestClock } = {}): Harness {
  const clock = options.clock ?? createClock(Date.UTC(2026, 10, 20, 12));
  const store = memoryStore();
  const client = counting(options.client ?? fixtureClient(clock));
  const nowSec = Math.floor(clock.now() / 1000);
  const app = createApp({
    now: () => nowSec,
    clientFactory: () => client,
    cacheStore: options.store ?? store,
    clock,
  });
  const cookie = async () => `${COOKIE_NAME}=${await signSession({ sid: SID, iat: nowSec }, SECRET)}`;
  return {
    app,
    clock,
    store,
    client,
    nowSec,
    cookie,
    async get(path, over) {
      return app.request(`https://example.com${path}`, { headers: { Cookie: await cookie() } }, stubEnv(over));
    },
    async post(path, body, over) {
      return app.request(
        `https://example.com${path}`,
        {
          method: "POST",
          headers: { Cookie: await cookie(), "content-type": "application/json" },
          body: JSON.stringify(body),
        },
        stubEnv(over),
      );
    },
  };
}

export function searchBody(locationId = "nd-place-brindle", extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    location: { id: locationId, type: "place_id" },
    checkIn: CHECK_IN,
    checkOut: CHECK_OUT,
    rooms: [{ adults: 2, children: [] }],
    ...extra,
  };
}
