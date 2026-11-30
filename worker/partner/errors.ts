import type { ApiError, ApiErrorBody, ApiErrorCode } from "../../shared/errors";
import { isBookingCode, type PartnerFailure } from "./schemas";

export const GUEST_MESSAGES: Record<ApiErrorCode, string> = {
  session_required: "The desk does not know you yet. Reload the page and try again.",
  session_rejected: "The desk could not confirm you are a visitor. Reload the page and try again.",
  invalid_request: "The desk cannot read that request. Check the details and try again.",
  not_found: "No such door on this floor. Go back to the results.",
  search_expired: "The night has moved on and these prices have expired. Search again.",
  offer_unavailable: "That room is no longer available. Choose another key.",
  invalid_state: "That step is not available for this stay. Go back and try again.",
  too_many_stays: "There are too many open stays on this visit. Finish or leave one first.",
  rate_limited: "The spirits are restless. Too many requests at once. Try again shortly.",
  partner_timeout: "The line went quiet. The booking system took too long. Try again.",
  partner_unavailable: "The switchboard is silent. The booking system is not reachable. Try again.",
  partner_contract: "The ledger page is smudged. We could not read the reply. Try again.",
  internal: "Something went wrong on our side. Try again in a moment.",
};

const DEFAULT_RETRY_AFTER = 10;
const MAX_CORRELATION_LENGTH = 64;

export function parseRetryAfter(header: string | null | undefined): number {
  if (typeof header !== "string") return DEFAULT_RETRY_AFTER;
  const trimmed = header.trim();
  if (!/^\d{1,5}$/.test(trimmed)) return DEFAULT_RETRY_AFTER;
  const n = Number(trimmed);
  return n >= 1 && n <= 3600 ? n : DEFAULT_RETRY_AFTER;
}

export interface MappedFailure {
  status: 400 | 404 | 409 | 410 | 429 | 500 | 502 | 504;
  body: ApiErrorBody;
  headers?: { "Retry-After": string };
}

export interface LogEntry {
  event: string;
  route: string;
  partnerStatus?: number;
  fieldPath?: string;
  /** A booking status as Night Desk names it (never the partner's text). */
  bookingStatus?: string;
  correlationId: string;
}

export interface MapOptions {
  route?: string;
  log?: (entry: LogEntry) => void;
}

function defaultLog(entry: LogEntry): void {
  console.error(JSON.stringify(entry));
}

function pickCorrelation(failure: PartnerFailure, genId: () => string): string {
  let candidate: string | undefined;
  if (failure.kind === "http") candidate = failure.partnerError?.correlationId;
  else if (failure.kind === "contract") candidate = failure.correlationId;
  if (typeof candidate === "string" && candidate.length > 0) return candidate.slice(0, MAX_CORRELATION_LENGTH);
  const generated = genId().slice(0, MAX_CORRELATION_LENGTH);
  return generated.length > 0 ? generated : "unknown";
}

function build(
  status: MappedFailure["status"],
  code: ApiErrorCode,
  correlationId: string,
  retryAfter?: number,
): MappedFailure {
  const error: ApiError = {
    code,
    message: GUEST_MESSAGES[code],
    ...(retryAfter === undefined ? {} : { retryAfter }),
    correlationId,
  };
  return {
    status,
    body: { error },
    ...(retryAfter === undefined ? {} : { headers: { "Retry-After": String(retryAfter) } }),
  };
}

// Only this function turns a partner failure into an ApiError. Partner text never reaches the body.
export function mapPartnerFailure(
  failure: PartnerFailure,
  genId: () => string,
  options: MapOptions = {},
): MappedFailure {
  const id = pickCorrelation(failure, genId);
  switch (failure.kind) {
    case "timeout":
      return build(504, "partner_timeout", id);
    case "network":
      return build(502, "partner_unavailable", id);
    case "contract": {
      // Route, field path and correlation id only. The payload and its values are never logged.
      const entry: LogEntry = { event: "partner_contract_failure", route: options.route ?? "unknown", fieldPath: failure.fieldPath, correlationId: id };
      if (options.log) options.log(entry);
      else defaultLog(entry);
      return build(502, "partner_contract", id);
    }
    case "config":
    case "fixture_missing":
      return build(500, "internal", id);
    case "http": {
      const s = failure.status;
      if (failure.searchContext && (s === 400 || s === 404 || s === 410 || s === 422)) {
        return build(410, "search_expired", id);
      }
      if (s === 400) return build(400, "invalid_request", id);
      if (s === 404) return build(404, "not_found", id);
      if (s === 429) return build(429, "rate_limited", id, parseRetryAfter(failure.retryAfterHeader));
      if (s === 401 || s === 403) {
        const entry = { event: "partner_auth_rejected", route: options.route ?? "unknown", partnerStatus: s, correlationId: id };
        if (options.log) options.log(entry);
        else defaultLog(entry);
      }
      return build(502, "partner_unavailable", id);
    }
  }
}

// Route names of the shopping calls, as the call logger records them.
export const SHOPPING_ROUTES = ["cart", "options", "travelers", "contact", "prebook"] as const;
export type ShoppingRoute = (typeof SHOPPING_ROUTES)[number];

function contextOf(failure: PartnerFailure): Record<string, unknown> | undefined {
  if (failure.kind !== "http") return undefined;
  const context = failure.partnerError?.context;
  return typeof context === "object" && context !== null && !Array.isArray(context) ? (context as Record<string, unknown>) : undefined;
}

/** The engine's machine-readable error code from `context.upstream_error`, when the partner sends one. */
export function upstreamErrorOf(failure: PartnerFailure): string | undefined {
  const value = contextOf(failure)?.upstream_error;
  return typeof value === "string" && value.length > 0 && value.length <= 64 ? value : undefined;
}

const KEY_HOLDERS = ["field", "key", "param", "parameter", "name"] as const;
const LIST_HOLDERS = ["fields", "keys", "params", "errors", "invalid_fields"] as const;

export interface ContextFieldRef {
  key: string;
  /** The traveler position when the partner's path names one ("travelers.1.first_name"). */
  index?: number;
}

/**
 * A field the partner names in a rejection's `context`, only when its key is one of `known` (the stored field list of
 * the scope) and its path belongs to that scope: a bare key, `travelers.<i>.<key>` for travelers, `contact.<key>` for
 * the contact. A path naming a traveler wins over a bare key. Only structure is read: single-key holders (`field`,
 * `key`, `param`), lists of keys or of objects with such a holder, and the keys of an object map. Message text is
 * never read (R06.5.5).
 */
export function contextFieldRef(
  failure: PartnerFailure,
  known: readonly string[],
  scope: "traveler" | "contact" = "contact",
  /** The travelers sent; a path naming a position outside them is skipped. */
  travelerCount = Number.POSITIVE_INFINITY,
): ContextFieldRef | undefined {
  const context = contextOf(failure);
  if (context === undefined) return undefined;
  const allowed = new Set(known);
  const candidates: unknown[] = [];
  for (const holder of KEY_HOLDERS) candidates.push(context[holder]);
  for (const holder of LIST_HOLDERS) {
    const list = context[holder];
    if (Array.isArray(list)) {
      for (const item of list.slice(0, 50)) {
        if (typeof item === "object" && item !== null) {
          for (const k of KEY_HOLDERS) candidates.push((item as Record<string, unknown>)[k]);
        } else candidates.push(item);
      }
    } else if (typeof list === "object" && list !== null) {
      candidates.push(...Object.keys(list).slice(0, 50));
    }
  }
  // A field-keyed map sent as the context itself: its keys only, never its values.
  candidates.push(...Object.keys(context).slice(0, 50));
  let bare: ContextFieldRef | undefined;
  for (const c of candidates) {
    if (typeof c !== "string" || c.length > 200) continue;
    const parts = c.split(".");
    const key = parts.at(-1) ?? "";
    if (!allowed.has(key)) continue;
    if (parts.length === 1) {
      bare ??= { key };
      continue;
    }
    if (scope === "traveler" && parts.length === 3 && parts[0] === "travelers" && /^\d{1,3}$/.test(parts[1] ?? "")) {
      const index = Number(parts[1]);
      if (index < travelerCount) return { key, index };
      continue;
    }
    if (scope === "contact" && parts.length === 2 && parts[0] === "contact") return { key };
  }
  return bare;
}
/** The key alone, for callers that do not need the traveler position. */
export function contextFieldKey(failure: PartnerFailure, known: readonly string[]): string | undefined {
  return contextFieldRef(failure, known)?.key;
}
// What a failed `book` call tells the stay service. The partner says plainly when nothing was debited (402) or the
// supplier refused (BookingFailed); a 502 that names a booking means the booking exists and its state is unknown.
// Any other failure (a timeout, a network drop, a 5xx without a booking) is "unclear": book may have run.
export type BookFailureKind = "insufficient" | "booking_failed" | "booking_unconfirmed";

const INSUFFICIENT_ERROR_ID = "BFF-PAY-INSUFFICIENT";
const BOOKING_FAILED_UPSTREAM = "BookingFailed";

export interface BookFailure {
  kind: BookFailureKind;
  /** The booking the partner named, when it named a usable one: read it with GET /bookings/{code}. */
  bookingCode?: string;
}

/** The booking reference a failure's context carries, when it is a plain reference that can go in a path. */
export function bookingCodeOf(failure: PartnerFailure): string | undefined {
  const code = contextOf(failure)?.booking_code;
  return isBookingCode(code) ? code : undefined;
}

/**
 * Sorts a failed `book` call: 402 BFF-PAY-INSUFFICIENT (nothing debited), BookingFailed (the supplier refused), or a
 * 502 that carries a booking_code (the booking exists, the outcome is unknown). Anything else returns undefined and is
 * an unclear outcome the caller must resolve by reading the booking, never by posting book again.
 */
export function classifyBookFailure(failure: PartnerFailure): BookFailure | undefined {
  if (failure.kind !== "http") return undefined;
  const id = failure.partnerError?.errorId;
  if (failure.status === 402 && (id === undefined || id === INSUFFICIENT_ERROR_ID)) return { kind: "insufficient" };
  const bookingCode = bookingCodeOf(failure);
  const withCode = bookingCode === undefined ? {} : { bookingCode };
  if (upstreamErrorOf(failure) === BOOKING_FAILED_UPSTREAM) return { kind: "booking_failed", ...withCode };
  if (failure.status === 502 && bookingCode !== undefined) return { kind: "booking_unconfirmed", bookingCode };
  return undefined;
}

// Each of the three maps to partner_unavailable. The message is the guest-safe sentence for that case only: the
// insufficient case says nothing was charged because the partner debits nothing on a 402, and the other two make no
// claim about a charge because the partner may or may not have refunded it.
export const BOOK_MESSAGES: Readonly<Record<BookFailureKind, string>> = {
  insufficient: "The desk could not settle this booking. Nothing was charged. Try again later.",
  booking_failed: "The hotel did not confirm this booking. Search again for another room.",
  booking_unconfirmed: "The hotel has not confirmed this booking yet. Wait a minute and do not book again.",
};

/**
 * Maps a failed `book` call. The three cases `classifyBookFailure` knows get their own message; everything else is the
 * partner-proxy table. Partner text, the balance figures a 402 carries and the booking reference never reach the body.
 */
export function mapBookFailure(failure: PartnerFailure, genId: () => string, options: MapOptions = {}): MappedFailure {
  const classified = classifyBookFailure(failure);
  if (classified === undefined) return mapPartnerFailure(failure, genId, { ...options, route: options.route ?? "book" });
  const id = pickCorrelation(failure, genId);
  const entry: LogEntry = {
    event: classified.kind === "insufficient" ? "partner_balance_insufficient" : `partner_book_${classified.kind}`,
    route: options.route ?? "book",
    ...(failure.kind === "http" ? { partnerStatus: failure.status } : {}),
    correlationId: id,
  };
  if (options.log) options.log(entry);
  else defaultLog(entry);
  const mapped = build(502, "partner_unavailable", id);
  return { ...mapped, body: { error: { ...mapped.body.error, message: BOOK_MESSAGES[classified.kind] } } };
}

const OFFER_GONE_UPSTREAM = "OfferExpired";

/**
 * Maps a shopping call failure. The cart adds one rule: the engine's `OfferExpired` on a 400 means the room is gone
 * (409 offer_unavailable, R06.2.2). Everything else is the partner-proxy table. What a failure
 * does to the stay (expire on a 404 after the cart, keep the state on a rejected value) is the stay service's call.
 */
export function mapShoppingFailure(
  failure: PartnerFailure,
  genId: () => string,
  options: MapOptions & { route: ShoppingRoute },
): MappedFailure {
  if (options.route === "cart" && failure.kind === "http") {
    // OfferExpired is documented on a 400 only; a 429 that carries it is still a rate limit with its countdown.
    if (failure.status === 400 && upstreamErrorOf(failure) === OFFER_GONE_UPSTREAM) return build(409, "offer_unavailable", pickCorrelation(failure, genId));
  }
  return mapPartnerFailure(failure, genId, options);
}
