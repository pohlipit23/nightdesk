import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { Hono } from "hono";
import type { AppEnv } from "../index";
import { rateLimit } from "./rateLimit";
import type { Env } from "./session";

type Bucket = "places" | "search" | "general";

function limiters(deniedBuckets: readonly Bucket[] = []) {
  const hits: Bucket[] = [];
  const make = (bucket: Bucket): RateLimit => ({
    limit: async () => {
      hits.push(bucket);
      return { success: !deniedBuckets.includes(bucket) };
    },
  });
  const env = {
    RL_PLACES: make("places"),
    RL_SEARCH: make("search"),
    RL_GENERAL: make("general"),
  } as unknown as Env;
  return { env, hits };
}

function appWith() {
  const app = new Hono<AppEnv>();
  app.use("*", async (c, next) => {
    c.set("sid", "ab".repeat(16));
    c.set("correlationId", "cid");
    await next();
  });
  app.use("/api/*", rateLimit());
  app.all("*", (c) => c.text("ok"));
  return app;
}

const BUCKET_OF: Record<string, Bucket> = {
  "/api/places": "places",
  "/api/search": "search",
  "/api/search/stream": "search",
  "/api/search/abc/rooms": "search",
  "/api/properties/x": "general",
  "/api/stays": "general",
};

describe("rateLimit buckets", () => {
  it("places is not blocked when the search bucket is exhausted, and the other way round", async () => {
    const app = appWith();
    const searchDenied = limiters(["search"]);
    expect((await app.request("https://example.com/api/places?q=abc", {}, searchDenied.env)).status).toBe(200);
    expect((await app.request("https://example.com/api/search", { method: "POST" }, searchDenied.env)).status).toBe(429);

    const placesDenied = limiters(["places"]);
    const blocked = await app.request("https://example.com/api/places?q=abc", {}, placesDenied.env);
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("Retry-After")).toBe("10");
    expect((await app.request("https://example.com/api/search", { method: "POST" }, placesDenied.env)).status).toBe(200);
  });
});

describe("properties", () => {
  // Feature: partner-proxy, Property 17: each API path consumes exactly one rate limit bucket, and only places uses RL_PLACES
  it("P03.17 each path calls exactly one limiter and places paths are the only ones that call RL_PLACES", async () => {
    const paths = fc.oneof(
      fc.constantFrom(...Object.keys(BUCKET_OF)),
      fc.stringMatching(/^[a-z0-9/]{0,20}$/).map((rest) => `/api/${rest}`),
    );
    await fc.assert(
      fc.asyncProperty(paths, async (path) => {
        const { env, hits } = limiters();
        await appWith().request(`https://example.com${path}`, {}, env);
        expect(hits).toHaveLength(1);
        const isPlaces = /^\/api\/places(\/|$)/.test(path);
        expect(hits[0] === "places").toBe(isPlaces);
        const known = BUCKET_OF[path];
        if (known) expect(hits[0]).toBe(known);
      }),
      { numRuns: 100 },
    );
  });
});
