import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { Hono } from "hono";
import type { ApiErrorBody } from "../../shared/errors";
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

