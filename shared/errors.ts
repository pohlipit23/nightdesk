export const API_ERROR_CODES = [
  "session_required",
  "session_rejected",
  "invalid_request",
  "not_found",
  "search_expired",
  "offer_unavailable",
  "invalid_state",
  "too_many_stays",
  "rate_limited",
  "partner_timeout",
  "partner_unavailable",
  "partner_contract",
  "internal",
] as const;

export type ApiErrorCode = (typeof API_ERROR_CODES)[number];

// Field error keys: "t<i>.<partner key>" for traveler i, "c.<partner key>" for the booking contact (R06.10.13).
export const FIELD_ERROR_KEY_PATTERN = /^(t\d+|c)\.[a-z][a-z0-9_]{0,63}$/;
export const MAX_FIELD_ERRORS = 50;
export const MAX_FIELD_ERROR_MESSAGE = 200;

export interface ApiError {
  code: ApiErrorCode;
  message: string;
  retryAfter?: number;
  /** Field key to a plain message that names the field and the fix. Never contains the rejected value. */
  fields?: Record<string, string>;
  correlationId: string;
}

export interface ApiErrorBody {
  error: ApiError;
}
