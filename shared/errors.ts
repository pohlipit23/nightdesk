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

export interface ApiError {
  code: ApiErrorCode;
  message: string;
  retryAfter?: number;
  correlationId: string;
}

export interface ApiErrorBody {
  error: ApiError;
}
