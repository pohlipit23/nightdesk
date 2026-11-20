import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { isApiPath, isSearchPath, SESSION_EXEMPT } from "./paths";

describe("paths", () => {
  it("treats /api and /apix as non-API", () => {
    expect(isApiPath("/api")).toBe(false);
    expect(isApiPath("/apix")).toBe(false);
    expect(isApiPath("/api/")).toBe(true);
  });

  it("classifies search routes", () => {
    for (const p of ["/api/places", "/api/search", "/api/search/stream", "/api/search/abc/rooms", "/api/places/x"]) {
      expect(isSearchPath(p)).toBe(true);
    }
    for (const p of ["/api/session", "/api/health", "/api/searching", "/api/placesx"]) {
      expect(isSearchPath(p)).toBe(false);
    }
    expect(SESSION_EXEMPT).toEqual(["/api/session", "/api/health", "/api/openapi.json"]);
  });
});

describe("properties", () => {
  // Feature: foundation, Property 4: API routing is decided by the /api/ prefix
  it("P01.4 isApiPath is true iff the path starts with /api/", () => {
    fc.assert(
      fc.property(fc.string(), (rest) => {
        const p = `/${rest}`;
        expect(isApiPath(p)).toBe(p.startsWith("/api/"));
      }),
      { numRuns: 300 },
    );
  });

  it("P01.4 every API-prefixed path is an API path and search paths imply API paths", () => {
    fc.assert(
      fc.property(fc.string(), (rest) => {
        expect(isApiPath(`/api/${rest}`)).toBe(true);
        const p = `/${rest}`;
        if (isSearchPath(p)) expect(isApiPath(p)).toBe(true);
      }),
      { numRuns: 300 },
    );
  });
});
