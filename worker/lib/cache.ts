import { z } from "zod";
import { PropertyContentSchema, type PropertyContent } from "../../shared/schemas/property";
import { normalizeProperty } from "../partner/normalize";
import type { PartnerCallContext, PartnerClient } from "../partner/partner-client";
import { PartnerFailureError, type PartnerFailure } from "../partner/schemas";

// Only these kinds can be written. Rooms, search and stay data have no kind, so they cannot be cached.
export type CacheKind = "places" | "property" | "images";

const SECOND = 1000;
const HOUR = 3600 * SECOND;
export const PLACES_FRESH_MS = HOUR;
export const IMAGES_FRESH_MS = 24 * HOUR;
export const PROPERTY_FRESH_MS = 24 * HOUR;
export const PROPERTY_MAX_AGE_MS = 7 * 24 * HOUR;

/**
 * The shape of a cached places answer. Raise it when `normalizePlaces` changes what it returns for the same
 * text, so an answer cached by the old code is never served after a deploy (1 = unfiltered partner rows,
 * 2 = destination types and one row per city, 3 = the easygds type list and order, a city-state is one row).
 */
export const PLACES_CACHE_VERSION = 3;

const MAX_AGE_SECONDS: Record<CacheKind, number> = {
  places: PLACES_FRESH_MS / SECOND,
  images: IMAGES_FRESH_MS / SECOND,
  property: PROPERTY_MAX_AGE_MS / SECOND,
};

const KEY_ORIGIN = "https://nightdesk.cache.internal";

// Names that may appear in a key. Session ids, shopping ids and guest details are not on the list.
const ALLOWED_PARAMS: ReadonlySet<string> = new Set([
  "q",
  "id",
  "page",
  "perPage",
  "language",
  "currency",
  "checkIn",
  "checkOut",
  "adults",
  "children",
  "childAges",
  "rooms",
  "version",
  "source",
]);

export type CacheParamValue = string | number | readonly string[] | readonly number[];
export type CacheParams = Readonly<Record<string, CacheParamValue | undefined>>;

function encodeValue(name: string, value: CacheParamValue): string {
  const one = (v: string | number): string => {
    const text = String(v);
    return encodeURIComponent(name === "q" ? text.trim().toLowerCase() : text);
  };
  return typeof value === "string" || typeof value === "number" ? one(value) : value.map(one).join(",");
}

export function buildCacheKey(kind: CacheKind, params: CacheParams): string {
  const parts = Object.keys(params)
    .filter((name) => ALLOWED_PARAMS.has(name) && params[name] !== undefined)
    .sort()
    .map((name) => `${encodeURIComponent(name)}=${encodeValue(name, params[name] as CacheParamValue)}`);
  return `${KEY_ORIGIN}/${kind}?${parts.join("&")}`;
}

export type Freshness = "fresh" | "revalidate" | "miss";

// Property content is revalidated between 24 hours and 7 days. Places and images are never served stale.
export function decideFreshness(kind: CacheKind, ageMs: number | undefined): Freshness {
  if (ageMs === undefined || !Number.isFinite(ageMs)) return "miss";
  const age = Math.max(0, ageMs);
  if (kind === "places") return age < PLACES_FRESH_MS ? "fresh" : "miss";
  if (kind === "images") return age < IMAGES_FRESH_MS ? "fresh" : "miss";
  if (age < PROPERTY_FRESH_MS) return "fresh";
  return age < PROPERTY_MAX_AGE_MS ? "revalidate" : "miss";
}

export interface StoredEntry {
  body: string;
  etag?: string;
  fetchedAt: number;
}

export interface CacheStore {
  get(key: string): Promise<StoredEntry | undefined>;
  put(key: string, entry: StoredEntry, maxAgeSeconds: number): Promise<void>;
}

const StoredEntrySchema = z.object({ body: z.string(), etag: z.string().optional(), fetchedAt: z.number() });

export function createCacheApiStore(cache: Cache): CacheStore {
  return {
    async get(key) {
      const response = await cache.match(new Request(key));
      if (!response) return undefined;
      const parsed = StoredEntrySchema.safeParse(await response.json());
      return parsed.success ? parsed.data : undefined;
    },
    async put(key, entry, maxAgeSeconds) {
      await cache.put(
        new Request(key),
        new Response(JSON.stringify(entry), {
          headers: { "Content-Type": "application/json", "Cache-Control": `public, max-age=${maxAgeSeconds}` },
        }),
      );
    },
  };
}

export function getDefaultCacheStore(): CacheStore {
  return createCacheApiStore(caches.default);
}

export interface Clock {
  now(): number;
}

async function safeGet(store: CacheStore, key: string): Promise<StoredEntry | undefined> {
  try {
    return await store.get(key);
  } catch {
    return undefined;
  }
}

// The single write path. A thrown write is ignored so a cache fault never fails a request.
export async function putCached(
  store: CacheStore,
  kind: CacheKind,
  key: string,
  entry: StoredEntry,
): Promise<void> {
  try {
    await store.put(key, entry, MAX_AGE_SECONDS[kind]);
  } catch {
    // Ignored on purpose: the response is already served from the partner call.
  }
}

// Returns the stored body only while it is fresh for this kind.
export async function readFresh(
  store: CacheStore,
  kind: CacheKind,
  key: string,
  clock: Clock,
): Promise<StoredEntry | undefined> {
  const entry = await safeGet(store, key);
  if (!entry) return undefined;
  return decideFreshness(kind, clock.now() - entry.fetchedAt) === "fresh" ? entry : undefined;
}

export interface ResolvedProperty {
  content: PropertyContent;
  stale: boolean;
}

function readContent(entry: StoredEntry): PropertyContent | undefined {
  try {
    const parsed = PropertyContentSchema.safeParse(JSON.parse(entry.body));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

function isServeStaleFailure(f: PartnerFailure): boolean {
  return f.kind === "timeout" || f.kind === "network" || (f.kind === "http" && f.status >= 500);
}

// At most one PartnerClient call per request. Property content: fresh under 24 hours, revalidated up to 7 days.
export async function resolveProperty(
  store: CacheStore,
  client: Pick<PartnerClient, "property">,
  key: string,
  clock: Clock,
  request: { id: string; ctx: PartnerCallContext },
): Promise<ResolvedProperty> {
  const entry = await safeGet(store, key);
  const cached = entry ? readContent(entry) : undefined;
  const state = entry && cached ? decideFreshness("property", clock.now() - entry.fetchedAt) : "miss";

  if (entry && cached && state === "fresh") return { content: cached, stale: false };

  const revalidating = entry && cached && state === "revalidate" ? entry : undefined;
  try {
    const result = await client.property(request.id, request.ctx, revalidating?.etag);
    if (result.notModified) {
      if (!revalidating || !cached) throw new PartnerFailureError({ kind: "contract", fieldPath: "etag" });
      const etag = result.etag ?? revalidating.etag;
      await putCached(store, "property", key, { body: revalidating.body, ...(etag ? { etag } : {}), fetchedAt: clock.now() });
      return { content: cached, stale: false };
    }
    const content = normalizeProperty(result.property);
    await putCached(store, "property", key, {
      body: JSON.stringify(content),
      ...(result.etag ? { etag: result.etag } : {}),
      fetchedAt: clock.now(),
    });
    return { content, stale: false };
  } catch (e) {
    if (revalidating && cached && e instanceof PartnerFailureError && isServeStaleFailure(e.failure)) {
      return { content: cached, stale: true };
    }
    throw e;
  }
}
