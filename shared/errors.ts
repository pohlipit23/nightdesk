export type ApiErrorCode =
  | "not_found"
  | "session_required"
  | "session_rejected"
  | "rate_limited"
  | "invalid_request"
  | "internal"; // later briefs extend this union

export interface ApiError {
  code: ApiErrorCode;
  message: string;
  retryAfter?: number;
  correlationId: string;
}

export interface ApiErrorBody {
  error: ApiError;
}
