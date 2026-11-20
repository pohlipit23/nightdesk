import { ApiClientError } from "../lib/api/client";

export type ApiErrorKind =
  | { kind: "turnstile" }
  | { kind: "cold_key" }
  | { kind: "rate_limited"; retryAfter: number }
  | { kind: "other" };

const TURNSTILE_MESSAGES: ReadonlySet<string> = new Set([
  "turnstile_failed",
  "turnstile_expired",
  "turnstile_blocked",
  "turnstile_missing",
]);

export const DEFAULT_RETRY_AFTER_SEC = 10;
export const MAX_RETRY_AFTER_SEC = 120;

export function normalizeRetryAfter(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return DEFAULT_RETRY_AFTER_SEC;
  return Math.min(MAX_RETRY_AFTER_SEC, Math.max(0, Math.ceil(value)));
}

export function classifyApiError(error: unknown): ApiErrorKind {
  if (error instanceof ApiClientError) {
    switch (error.body.code) {
      case "session_rejected":
        return { kind: "turnstile" };
      case "session_required":
        return { kind: "cold_key" };
      case "rate_limited":
        return { kind: "rate_limited", retryAfter: normalizeRetryAfter(error.body.retryAfter) };
      default:
        return { kind: "other" };
    }
  }
  if (error instanceof Error && TURNSTILE_MESSAGES.has(error.message)) return { kind: "turnstile" };
  return { kind: "other" };
}

export function secondsLeft(retryAfter: number, elapsedMs: number): number {
  return Math.max(0, Math.ceil(retryAfter - Math.max(0, elapsedMs) / 1000));
}
