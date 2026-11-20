import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { Hono } from "hono";
import type { ApiErrorBody } from "../../shared/errors";
import { ErrorBodySchema } from "../../shared/schemas/errors-body";
import type { AppEnv } from "../index";
import { catchAll, correlationId, errorResponse, newCorrelationId, onError } from "./errors";

function appThatThrows(value: unknown) {
  const app = new Hono<AppEnv>();
  app.use("*", correlationId());
  app.use("*", catchAll());
  app.get("/boom", () => {
    throw value;
  });
  app.onError(onError);
  return app;
}

describe("errors", () => {
  it("errorResponse sets Retry-After equal to retryAfter", async () => {
    const app = new Hono<AppEnv>();
    app.use("*", correlationId());
    app.get("/x", (c) => errorResponse(c, 429, "rate_limited", "slow", 10));
    const res = await app.request("/x");
    const body = (await res.json()) as ApiErrorBody;
    expect(res.headers.get("Retry-After")).toBe("10");
    expect(body.error.retryAfter).toBe(10);
    expect(body.error.correlationId).toBe(res.headers.get("X-Correlation-Id"));
  });

  it("errorResponse answers 409 and 410 and carries a cleaned fields map", async () => {
    const app = new Hono<AppEnv>();
    app.use("*", correlationId());
    app.get("/conflict", (c) => errorResponse(c, 409, "invalid_state", "This stay is expired."));
    app.get("/gone", (c) => errorResponse(c, 410, "search_expired", "m"));
    const many = Object.fromEntries(Array.from({ length: 55 }, (_, i) => [`t${i}.first_name`, "Given name - enter this detail."]));
    app.get("/fields", (c) =>
      errorResponse(c, 400, "invalid_request", "m", undefined, { "c.email": "Enter a valid email address", "bad key": "x", "c.city": "", ...many }),
    );
    app.get("/empty", (c) => errorResponse(c, 400, "invalid_request", "m", undefined, { "bad key": "x" }));
    expect((await app.request("/conflict")).status).toBe(409);
    expect((await app.request("/gone")).status).toBe(410);
    const body = (await (await app.request("/fields")).json()) as ApiErrorBody;
    expect(ErrorBodySchema.safeParse(body).success).toBe(true);
    expect(Object.keys(body.error.fields ?? {})).toHaveLength(50);
    expect(body.error.fields?.["c.email"]).toBe("Enter a valid email address");
    expect(body.error.fields).not.toHaveProperty("bad key");
    expect(body.error.fields).not.toHaveProperty("c.city");
    expect(((await (await app.request("/empty")).json()) as ApiErrorBody).error).not.toHaveProperty("fields");
  });

  it("newCorrelationId is unique and non-empty", () => {
    expect(newCorrelationId()).not.toBe(newCorrelationId());
  });
});

describe("properties", () => {
  // Feature: foundation, Property 3: Errors always use the envelope
  it("P01.3 any thrown value yields a 500 ApiErrorBody with a non-empty correlationId", async () => {
    class Custom extends Error {}
    const thrown = fc.oneof(
      fc.string().map((m) => new Error(m)),
      fc.string().map((m) => new Custom(m)),
      fc.string(),
      fc.constant(null),
      fc.constant(undefined),
      fc.object(),
    );
    await fc.assert(
      fc.asyncProperty(thrown, async (value) => {
        const res = await appThatThrows(value).request("/boom");
        const body = (await res.json()) as ApiErrorBody;
        expect(res.status).toBe(500);
        expect(body.error.code).toBe("internal");
        expect(body.error.correlationId.length).toBeGreaterThan(0);
        expect(JSON.stringify(body)).not.toContain("secret-message");
      }),
      { numRuns: 100 },
    );
  });
});


describe("properties", () => {
  // Feature: partner-proxy, Property 25: every error response is marked no-store
  it("P03.25 errorResponse always sends Cache-Control: no-store, whatever the status and code", async () => {
    const statuses = fc.constantFrom(400, 401, 403, 404, 429, 500) as fc.Arbitrary<400 | 401 | 403 | 404 | 429 | 500>;
    const codes = fc.constantFrom("invalid_request", "session_required", "not_found", "rate_limited", "internal") as fc.Arbitrary<
      "invalid_request" | "session_required" | "not_found" | "rate_limited" | "internal"
    >;
    await fc.assert(
      fc.asyncProperty(statuses, codes, fc.option(fc.integer({ min: 1, max: 3600 }), { nil: undefined }), async (status, code, retry) => {
        const app = new Hono<AppEnv>();
        app.use("*", correlationId());
        app.get("/x", (c) => errorResponse(c, status, code, "m", retry));
        const res = await app.request("/x");
        expect(res.status).toBe(status);
        expect(res.headers.get("Cache-Control")).toBe("no-store");
      }),
      { numRuns: 100 },
    );
  });
});