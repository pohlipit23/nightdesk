import type { Context, ErrorHandler, MiddlewareHandler } from "hono";
import type { ApiErrorBody, ApiErrorCode } from "../../shared/errors";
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

export function errorResponse(
  c: Context<AppEnv>,
  status: 400 | 401 | 403 | 404 | 429 | 500,
  code: ApiErrorCode,
  message: string,
  retryAfter?: number,
): Response {
  const id = c.get("correlationId") ?? newCorrelationId();
  const body: ApiErrorBody = {
    error: {
      code,
      message,
      ...(retryAfter === undefined ? {} : { retryAfter }),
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

