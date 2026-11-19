import type { Context } from "hono";
import type { ZodError, ZodType } from "zod";
import { formatFirstIssue } from "../../shared/schemas/validation";
import type { AppEnv } from "../index";
import type { StoredEntry } from "../lib/cache";
import { errorResponse, newCorrelationId } from "../lib/errors";
import { mapPartnerFailure } from "../partner/errors";
import { PartnerFailureError, type PartnerFailure } from "../partner/schemas";

export type Ctx = Context<AppEnv>;

export const LANGUAGE = "en-US" as const;

// The one place a partner failure becomes a response. Error responses are never cacheable.
export function respondFailure(
  c: Ctx,
  failure: PartnerFailure,
  route: string,
  options: { searchContext?: boolean } = {},
): Response {
  const withContext: PartnerFailure =
    failure.kind === "http" && options.searchContext ? { ...failure, searchContext: true } : failure;
  const mapped = mapPartnerFailure(withContext, () => c.get("correlationId") ?? newCorrelationId(), { route });
  return Response.json(mapped.body, {
    status: mapped.status,
    headers: {
      "X-Correlation-Id": mapped.body.error.correlationId,
      "Cache-Control": "no-store",
      ...(mapped.headers ?? {}),
    },
  });
}

// Runs a route body. A partner failure becomes its mapped response; anything else reaches app.onError.
export async function guarded(
  c: Ctx,
  route: string,
  run: () => Promise<Response>,
  options: { searchContext?: boolean } = {},
): Promise<Response> {
  try {
    return await run();
  } catch (err) {
    if (err instanceof PartnerFailureError) return respondFailure(c, err.failure, route, options);
    throw err;
  }
}

export function invalidRequest(c: Ctx, error: ZodError): Response {
  const res = errorResponse(c, 400, "invalid_request", formatFirstIssue(error));
  res.headers.set("Cache-Control", "no-store");
  return res;
}

export interface DataOptions {
  noStore?: boolean;
  headers?: Record<string, string>;
}

export function dataResponse(data: unknown, options: DataOptions = {}): Response {
  return Response.json(
    { data },
    { headers: { ...(options.noStore ? { "Cache-Control": "no-store" } : {}), ...(options.headers ?? {}) } },
  );
}

// A stored body that no longer parses is a miss, never an error.
export function parseStored<T>(schema: ZodType<T>, entry: StoredEntry | undefined): T | undefined {
  if (!entry) return undefined;
  try {
    const parsed = schema.safeParse(JSON.parse(entry.body));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}
