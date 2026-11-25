import type { ZodType } from "zod";
import { resolveCurrency } from "../../shared/currency";
import type { Contact, FieldDef, Traveler } from "../../shared/schemas/stay";
import { SLOW_CALL_MS, consoleCallLogger, type CallLogger } from "../lib/call-logger";
import {
  PartnerBookSchema,
  PartnerBookingSchema,
  PartnerCartSchema,
  PartnerOptionsSchema,
  PartnerPrebookSchema,
  SCOPE_OF_GROUP,
  buildContactBody,
  buildTravelersBody,
  checkedOptionEntries,
  noBookingForCart,
  normalizeBook,
  normalizeBooking,
  normalizeCart,
  normalizeOptions,
  normalizePrebook,
  type BookResult,
  type BookingResult,
  type CartResult,
  type OptionsGroup,
  type PrebookResult,
} from "./shopping";
import {
  PartnerErrorObjectSchema,
  PartnerEnvelopeSchema,
  PartnerFailureError,
  isBookingCode,
  PartnerImagesDataSchema,
  PartnerPlacesDataSchema,
  PartnerPropertySchema,
  PartnerRoomsDataSchema,
  PartnerSearchDataSchema,
  type PartnerFailure,
  type PartnerImages,
  type PartnerPlaces,
  type PartnerPropertyResult,
  type PartnerRooms,
  type PartnerSearchBody,
  type PartnerSearchPage,
  type PartnerStream,
} from "./schemas";

export interface PartnerCallContext {
  currency?: string;
  language: "en-US";
  shoppingId?: string;
  vertical?: "hotel";
  signal?: AbortSignal;
  correlationHint?: string;
}

export interface PartnerClient {
  readonly isFixture: boolean;
  places(q: string, ctx: PartnerCallContext): Promise<PartnerPlaces>;
  search(req: PartnerSearchBody, ctx: PartnerCallContext): Promise<PartnerSearchPage>;
  searchStream(req: PartnerSearchBody, ctx: PartnerCallContext): Promise<PartnerStream>;
  property(id: string, ctx: PartnerCallContext, etag?: string): Promise<PartnerPropertyResult>;
  images(id: string, page: number, perPage: number, ctx: PartnerCallContext): Promise<PartnerImages>;
  rooms(searchId: string, propertyId: string, ctx: PartnerCallContext): Promise<PartnerRooms>;
  // Shopping (brief 06). Every call sends the hotel vertical; every call after the cart sends ctx.shoppingId.
  // ctx.currency is the stay currency: amounts in any other currency are a contract failure.
  openCart(propertyId: string, input: { searchId: string; offerId: string }, ctx: PartnerCallContext): Promise<CartResult>;
  shoppingOptions(group: OptionsGroup, ctx: PartnerCallContext): Promise<FieldDef[]>;
  setTravelers(travelers: readonly Traveler[], fields: readonly FieldDef[], ctx: PartnerCallContext): Promise<void>;
  setContact(contact: Contact, fields: readonly FieldDef[], ctx: PartnerCallContext): Promise<void>;
  prebook(ctx: PartnerCallContext): Promise<PrebookResult>;
  // Booking (spec 08). `book` debits the partner balance and books the hotel in one call. It is not idempotent: it is
  // sent once, never retried, and after any timeout or unclear failure the caller reads the booking instead.
  // `acceptTerms` sends accept_tnc: true; without it the field is left out.
  book(input: { acceptTerms: boolean }, ctx: PartnerCallContext): Promise<BookResult>;
  /** The booking for the cart in ctx.shoppingId, or null when none exists (nothing was booked or charged). */
  bookingByShopping(ctx: PartnerCallContext): Promise<BookingResult | null>;
  getBooking(code: string, ctx: PartnerCallContext): Promise<BookingResult>;
}

export type CallOutcome = number | "network" | "timeout";

export const RETRY_DELAY_MS = 250;
export const TIMEOUT_SHORT_MS = 10_000;
export const TIMEOUT_LONG_MS = 20_000;
export const TIMEOUT_PREBOOK_MS = 30_000;
// The partner documents book as a slow chain and asks for at least 240 s. A timeout does not mean the booking failed.
export const TIMEOUT_BOOK_MS = 240_000;

/** The X-Shopping-Id every call after the cart needs. Missing is a programming error, never a guess. */
export function shoppingIdOf(ctx: PartnerCallContext): string {
  if (typeof ctx.shoppingId !== "string" || ctx.shoppingId.length === 0) throw new PartnerFailureError({ kind: "config" });
  return ctx.shoppingId;
}

/** The options payload: `{result: [...]}`, or the bare list. */
export function optionEntries(data: unknown, correlationId?: string): readonly unknown[] {
  const entries = Array.isArray(data) ? data : parseWith(PartnerOptionsSchema, data, correlationId).result;
  return withCorrelation(correlationId, () => checkedOptionEntries(entries));
}

/** Runs a normalizer; a contract failure it raises keeps the partner's correlation id, so the two logs match. */
export function withCorrelation<T>(correlationId: string | undefined, fn: () => T): T {
  try {
    return fn();
  } catch (e) {
    if (e instanceof PartnerFailureError && e.failure.kind === "contract" && correlationId && !e.failure.correlationId) {
      throw new PartnerFailureError({ ...e.failure, correlationId });
    }
    throw e;
  }
}

export function shouldRetry(method: string, outcome: CallOutcome, attempt: number): boolean {
  if (method.toUpperCase() !== "GET" || attempt !== 1) return false;
  return outcome === 502 || outcome === 503 || outcome === 504 || outcome === "network";
}

export interface Timers {
  set(fn: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

export const realTimers: Timers = {
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export interface LiveClientConfig {
  baseUrl: string | undefined;
  apiKey: string | undefined;
  version: string;
  fetch: typeof fetch;
  sleep: (ms: number) => Promise<void>;
  timers: Timers;
  now: () => number;
  genId: () => string;
  logger?: CallLogger;
}

type RunResult =
  | { kind: "json"; data: unknown; headers: Headers; correlationId: string }
  | { kind: "not_modified"; headers: Headers }
  | { kind: "stream"; response: Response; abort: () => void };

interface CallSpec {
  route: string;
  method: "GET" | "POST";
  path: string;
  query?: Record<string, string>;
  body?: unknown;
  ctx: PartnerCallContext;
  timeoutMs: number;
  headers?: Record<string, string>;
  allow304?: boolean;
  stream?: boolean;
  searchContext?: boolean;
  /** Guest data and the shopping id go to the configured partner only: a redirect is a failure, never followed. */
  noRedirect?: boolean;
}

function fail(failure: PartnerFailure): never {
  throw new PartnerFailureError(failure);
}

export function parseWith<T>(schema: ZodType<T>, data: unknown, correlationId?: string): T {
  const result = schema.safeParse(data);
  if (result.success) return result.data;
  const path = result.error.issues[0]?.path.map(String).join(".") ?? "";
  return fail({ kind: "contract", fieldPath: path.length > 0 ? path : "$", ...(correlationId ? { correlationId } : {}) });
}

export function createLivePartnerClient(config: LiveClientConfig): PartnerClient {
  const logger = config.logger ?? consoleCallLogger;
  const userAgent = `NightDesk/${config.version} (+https://nightdesk.09-09-09.com)`;

  async function run(spec: CallSpec): Promise<RunResult> {
    const base = config.baseUrl;
    if (!base || !base.startsWith("https://") || !config.apiKey) return fail({ kind: "config" });

    const started = config.now();
    let status = 0;
    let correlationId = spec.ctx.correlationHint ?? "";
    try {
      const url = new URL(spec.path.replace(/^\//, ""), base.endsWith("/") ? base : `${base}/`);
      for (const [k, v] of Object.entries(spec.query ?? {})) url.searchParams.set(k, v);
      const headers: Record<string, string> = {
        Authorization: `Bearer ${config.apiKey}`,
        "User-Agent": userAgent,
        Accept: spec.stream ? "text/event-stream" : "application/json",
        "X-Currency": resolveCurrency(spec.ctx.currency),
        ...(spec.ctx.shoppingId ? { "X-Shopping-Id": spec.ctx.shoppingId } : {}),
        ...(spec.ctx.vertical ? { "X-Vertical": spec.ctx.vertical } : {}),
        ...(spec.body === undefined ? {} : { "Content-Type": "application/json" }),
        ...spec.headers,
      };

      for (let attempt = 1; ; attempt += 1) {
        // Each attempt is traced to its own response.
        correlationId = spec.ctx.correlationHint ?? "";
        const controller = new AbortController();
        let timedOut = false;
        const timer = config.timers.set(() => {
          timedOut = true;
          controller.abort();
        }, spec.timeoutMs);
        const onOuterAbort = () => controller.abort();
        if (spec.ctx.signal?.aborted) controller.abort();
        spec.ctx.signal?.addEventListener("abort", onOuterAbort, { once: true });
        const cleanup = () => {
          config.timers.clear(timer);
          spec.ctx.signal?.removeEventListener("abort", onOuterAbort);
        };

        let response: Response;
        try {
          response = await config.fetch(url.toString(), {
            method: spec.method,
            headers,
            ...(spec.body === undefined ? {} : { body: JSON.stringify(spec.body) }),
            ...(spec.noRedirect ? { redirect: "manual" as const } : {}),
            signal: controller.signal,
          });
        } catch {
          cleanup();
          const outcome: CallOutcome = timedOut ? "timeout" : "network";
          if (shouldRetry(spec.method, outcome, attempt)) {
            await config.sleep(RETRY_DELAY_MS);
            continue;
          }
          return fail({ kind: outcome });
        }

        status = response.status;
        correlationId = response.headers.get("X-Correlation-ID") ?? correlationId;

        if (response.status === 304 && spec.allow304) {
          cleanup();
          return { kind: "not_modified", headers: response.headers };
        }

        if (!response.ok) {
          let partnerError;
          try {
            const body: unknown = await response.json();
            const parsed = PartnerErrorObjectSchema.safeParse(body);
            if (parsed.success) partnerError = parsed.data;
            // Malformed metadata elsewhere must not lose the structured context (upstream code, field names).
            else if (typeof body === "object" && body !== null && "context" in body) partnerError = { context: (body as { context: unknown }).context };
          } catch {
            partnerError = undefined;
          }
          cleanup();
          if (partnerError?.correlationId) correlationId = partnerError.correlationId;
          // The status line is known even when the optional error body stalls: retries and 429 go by it.
          if (shouldRetry(spec.method, response.status, attempt)) {
            await config.sleep(RETRY_DELAY_MS);
            continue;
          }
          // A server error whose body ran past the deadline is a timeout, as the wait itself was. A 4xx keeps its status:
          // a 404 still means the cart is gone and a 400 or 422 still means the value was refused.
          if (timedOut && response.status >= 500) return fail({ kind: "timeout" });
          return fail({
            kind: "http",
            status: response.status,
            retryAfterHeader: response.headers.get("Retry-After"),
            ...(partnerError ? { partnerError } : {}),
            ...(spec.searchContext ? { searchContext: true } : {}),
          });
        }

        if (spec.stream) {
          config.timers.clear(timer);
          spec.ctx.signal?.removeEventListener("abort", onOuterAbort);
          return { kind: "stream", response, abort: () => controller.abort() };
        }

        let json: unknown;
        try {
          json = await response.json();
        } catch {
          cleanup();
          if (timedOut) return fail({ kind: "timeout" });
          return fail({ kind: "contract", fieldPath: "$", correlationId });
        }
        cleanup();
        const envelope = PartnerEnvelopeSchema.safeParse(json);
        if (!envelope.success || typeof json !== "object" || json === null || !("data" in json)) {
          return fail({ kind: "contract", fieldPath: "data", correlationId });
        }
        return { kind: "json", data: envelope.data.data, headers: response.headers, correlationId };
      }
    } finally {
      const durationMs = Math.max(0, config.now() - started);
      logger.record({
        route: spec.route,
        status,
        durationMs,
        correlationId: correlationId.length > 0 ? correlationId : config.genId(),
        ...(durationMs > SLOW_CALL_MS ? { slow: true as const } : {}),
      });
    }
  }

  function jsonOf(result: RunResult): { data: unknown; correlationId: string; headers: Headers } {
    if (result.kind !== "json") return fail({ kind: "contract", fieldPath: "$" });
    return result;
  }

  return {
    isFixture: false,

    async places(q, ctx) {
      const r = jsonOf(
        await run({ route: "places", method: "GET", path: "hotels/places", query: { q, language_code: ctx.language }, ctx, timeoutMs: TIMEOUT_SHORT_MS }),
      );
      return parseWith(PartnerPlacesDataSchema, r.data, r.correlationId);
    },

    async search(req, ctx) {
      const r = jsonOf(
        await run({ route: "search", method: "POST", path: "hotels/search", body: req, ctx, timeoutMs: TIMEOUT_LONG_MS }),
      );
      return parseWith(PartnerSearchDataSchema, r.data, r.correlationId);
    },

    async searchStream(req, ctx) {
      const r = await run({ route: "search_stream", method: "POST", path: "hotels/search/stream", body: req, ctx, timeoutMs: TIMEOUT_LONG_MS, stream: true });
      if (r.kind !== "stream" || !r.response.body) return fail({ kind: "contract", fieldPath: "$" });
      return { body: r.response.body, abort: r.abort };
    },

    async property(id, ctx, etag) {
      const r = await run({
        route: "property",
        method: "GET",
        path: `hotels/properties/${encodeURIComponent(id)}`,
        query: { language_code: ctx.language },
        ctx,
        timeoutMs: TIMEOUT_SHORT_MS,
        allow304: true,
        ...(etag ? { headers: { "If-None-Match": etag } } : {}),
      });
      if (r.kind === "not_modified") {
        const tag = r.headers.get("ETag");
        return { notModified: true, ...(tag ? { etag: tag } : {}) };
      }
      const j = jsonOf(r);
      const tag = j.headers.get("ETag");
      return {
        notModified: false,
        property: parseWith(PartnerPropertySchema, j.data, j.correlationId),
        ...(tag ? { etag: tag } : {}),
      };
    },

    async images(id, page, perPage, ctx) {
      const r = jsonOf(
        await run({
          route: "images",
          method: "GET",
          path: `hotels/properties/${encodeURIComponent(id)}/images`,
          query: { page: String(page), per_page: String(perPage), language_code: ctx.language },
          ctx,
          timeoutMs: TIMEOUT_SHORT_MS,
        }),
      );
      return parseWith(PartnerImagesDataSchema, r.data, r.correlationId);
    },

    async rooms(searchId, propertyId, ctx) {
      const r = jsonOf(
        await run({
          route: "rooms",
          method: "GET",
          path: `hotels/search/${encodeURIComponent(searchId)}/rooms`,
          query: { hotel_id: propertyId },
          ctx,
          timeoutMs: TIMEOUT_LONG_MS,
          searchContext: true,
        }),
      );
      // The partner nests the offer list inside its envelope: data.data holds the offers.
      return parseWith(PartnerRoomsDataSchema, r.data, r.correlationId);
    },

    // Places a supplier hold. Sent once: shouldRetry never retries a POST. No shopping id exists yet.
    async openCart(propertyId, input, ctx) {
      // A dot segment would move the request off /shopping/{property_id}.
      if (propertyId === "." || propertyId === "..") return fail({ kind: "config" });
      const rest: PartnerCallContext = { ...ctx };
      delete rest.shoppingId;
      const r = jsonOf(
        await run({
          route: "cart",
          noRedirect: true,
          method: "POST",
          path: `shopping/${encodeURIComponent(propertyId)}`,
          body: { vertical: "hotel", searchId: input.searchId, meta: { offer_id: input.offerId } },
          ctx: { ...rest, vertical: "hotel" },
          timeoutMs: TIMEOUT_LONG_MS,
        }),
      );
      const cart = parseWith(PartnerCartSchema, r.data, r.correlationId);
      return withCorrelation(r.correlationId, () => normalizeCart(cart, resolveCurrency(ctx.currency)));
    },

    async shoppingOptions(group, ctx) {
      const shoppingId = shoppingIdOf(ctx);
      const r = jsonOf(
        await run({
          route: "options",
          noRedirect: true,
          method: "GET",
          path: "shopping/options",
          query: { group },
          ctx: { ...ctx, shoppingId, vertical: "hotel" },
          timeoutMs: TIMEOUT_SHORT_MS,
        }),
      );
      const entries = optionEntries(r.data, r.correlationId);
      return withCorrelation(r.correlationId, () => normalizeOptions(entries, SCOPE_OF_GROUP[group]));
    },

    async setTravelers(travelers, fields, ctx) {
      const shoppingId = shoppingIdOf(ctx);
      // The envelope is the whole contract of a save: Night Desk reads nothing from the body.
      jsonOf(
        await run({
          route: "travelers",
          noRedirect: true,
          method: "POST",
          path: "shopping/travelers",
          body: buildTravelersBody(travelers, fields),
          ctx: { ...ctx, shoppingId, vertical: "hotel" },
          timeoutMs: TIMEOUT_SHORT_MS,
        }),
      );
    },

    async setContact(contact, fields, ctx) {
      const shoppingId = shoppingIdOf(ctx);
      // The envelope is the whole contract of a save: Night Desk reads nothing from the body.
      jsonOf(
        await run({
          route: "contact",
          noRedirect: true,
          method: "POST",
          path: "shopping/contact",
          body: buildContactBody(contact, fields),
          ctx: { ...ctx, shoppingId, vertical: "hotel" },
          timeoutMs: TIMEOUT_SHORT_MS,
        }),
      );
    },

    // X-Vertical: hotel is required here: the partner defaults prebook to flights.
    async prebook(ctx) {
      const shoppingId = shoppingIdOf(ctx);
      const r = jsonOf(
        await run({
          route: "prebook",
          noRedirect: true,
          method: "POST",
          path: "shopping/prebook",
          ctx: { ...ctx, shoppingId, vertical: "hotel" },
          timeoutMs: TIMEOUT_PREBOOK_MS,
        }),
      );
      const prebook = parseWith(PartnerPrebookSchema, r.data, r.correlationId);
      return withCorrelation(r.correlationId, () => normalizePrebook(prebook, resolveCurrency(ctx.currency)));
    },

    // Debits the partner balance and books the hotel. Sent once: shouldRetry never retries a POST, and this call has
    // no other retry. Only the vertical and, when the guest accepted, accept_tnc go in the body: travelers and contact
    // are already on the cart.
    async book(input, ctx) {
      const shoppingId = shoppingIdOf(ctx);
      const r = jsonOf(
        await run({
          route: "book",
          noRedirect: true,
          method: "POST",
          path: "shopping/book",
          body: { vertical: "hotel", ...(input.acceptTerms ? { accept_tnc: true } : {}) },
          ctx: { ...ctx, shoppingId, vertical: "hotel" },
          timeoutMs: TIMEOUT_BOOK_MS,
        }),
      );
      return normalizeBook(parseWith(PartnerBookSchema, r.data, r.correlationId));
    },

    // The booking for a cart, read by its shopping id after a book whose outcome is unknown.
    async bookingByShopping(ctx) {
      const shoppingId = shoppingIdOf(ctx);
      const rest: PartnerCallContext = { ...ctx, shoppingId };
      delete rest.vertical;
      let r: RunResult;
      try {
        r = await run({ route: "booking_by_cart", noRedirect: true, method: "GET", path: "shopping/bookings", ctx: rest, timeoutMs: TIMEOUT_LONG_MS });
      } catch (e) {
        // "Booking not found" means nothing was booked for this cart: an answer, not a failure.
        if (e instanceof PartnerFailureError && noBookingForCart(e.failure)) return null;
        throw e;
      }
      const j = jsonOf(r);
      const booking = parseWith(PartnerBookingSchema, j.data, j.correlationId);
      return withCorrelation(j.correlationId, () => normalizeBooking(booking, undefined, resolveCurrency(ctx.currency)));
    },

    async getBooking(code, ctx) {
      // A dot segment would move the request off /bookings/{code}.
      if (!isBookingCode(code)) return fail({ kind: "config" });
      const rest: PartnerCallContext = { ...ctx };
      delete rest.shoppingId;
      delete rest.vertical;
      const j = jsonOf(
        await run({ route: "booking", noRedirect: true, method: "GET", path: `bookings/${encodeURIComponent(code)}`, ctx: rest, timeoutMs: TIMEOUT_LONG_MS }),
      );
      const booking = parseWith(PartnerBookingSchema, j.data, j.correlationId);
      return withCorrelation(j.correlationId, () => normalizeBooking(booking, code, resolveCurrency(ctx.currency)));
    },
  };
}
