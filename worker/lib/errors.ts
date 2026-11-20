import type { Context, ErrorHandler, MiddlewareHandler } from "hono";
import {
  FIELD_ERROR_KEY_PATTERN,
  MAX_FIELD_ERROR_MESSAGE,
  MAX_FIELD_ERRORS,
  type ApiErrorBody,
  type ApiErrorCode,
} from "../../shared/errors";
import type { AppEnv } from "../index";

export function newCorrelationId(): string {
  return crypto.randomUUID();
}

export function correlationId(): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const id = newCorrelationId();
    c.set("correlationId", id);
    c.header("X-Correlation-Id", id);
    await next();
  };
}

// Hono routes only Error instances to onError; anything else thrown (strings, null) would escape as a bare 500.
export function catchAll(): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    try {
      await next();
    } catch (err) {
      if (err instanceof Error) throw err;
      return onError(new Error("NonError"), c);
    }
  };
}

export type ErrorStatus = 400 | 401 | 403 | 404 | 409 | 410 | 429 | 500 | 502 | 504;

// Keeps only entries the ApiError contract allows (key pattern, message length, at most 50), in order, so an error
// body always passes ErrorBodySchema. Returns undefined when nothing is left.
export function cleanFieldErrors(fields: Readonly<Record<string, string>> | undefined): Record<string, string> | undefined {
  if (fields === undefined) return undefined;
  const kept = Object.entries(fields)
    .filter(([key, message]) => FIELD_ERROR_KEY_PATTERN.test(key) && message.length >= 1 && message.length <= MAX_FIELD_ERROR_MESSAGE)
    .slice(0, MAX_FIELD_ERRORS);
  return kept.length === 0 ? undefined : Object.fromEntries(kept);
}

export function errorResponse(
  c: Context<AppEnv>,
  status: ErrorStatus,
  code: ApiErrorCode,
  message: string,
  retryAfter?: number,
  fields?: Readonly<Record<string, string>>,
): Response {
  const id = c.get("correlationId") ?? newCorrelationId();
  const cleaned = cleanFieldErrors(fields);
  const body: ApiErrorBody = {
    error: {
      code,
      message,
      ...(retryAfter === undefined ? {} : { retryAfter }),
      ...(cleaned === undefined ? {} : { fields: cleaned }),
      correlationId: id,
    },
  };
  // An error is never worth caching, and a cached 401 or 429 would outlive the condition that caused it.
  const headers: Record<string, string> = { "X-Correlation-Id": id, "Cache-Control": "no-store" };
  if (retryAfter !== undefined) headers["Retry-After"] = String(retryAfter);
  return Response.json(body, { status, headers });
}

export const onError: ErrorHandler<AppEnv> = (err, c) => {
  const id = c.get("correlationId") ?? newCorrelationId();
  if (!c.get("correlationId")) c.set("correlationId", id);
  const name = err instanceof Error ? err.name : "NonError";
  console.error(JSON.stringify({ event: "unhandled_error", correlationId: id, name }));
  return errorResponse(c, 500, "internal", "Something went wrong.");
};

