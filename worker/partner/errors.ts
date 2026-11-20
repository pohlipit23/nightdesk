import type { ApiError, ApiErrorBody, ApiErrorCode } from "../../shared/errors";
import type { PartnerFailure } from "./schemas";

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
  status: 400 | 404 | 410 | 429 | 500 | 502 | 504;
  body: ApiErrorBody;
  headers?: { "Retry-After": string };
}

export interface LogEntry {
  event: string;
  route: string;
  partnerStatus?: number;
  fieldPath?: string;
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
