import { readFileSync } from "node:fs";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { HeadersParseError, headersFor, parseHeaders, pathMatches, printHeaders, type PathRule } from "./headers-rules.mjs";

const IMMUTABLE = "public, max-age=31536000, immutable";

describe("public/_headers", () => {
  const rules = parseHeaders(readFileSync("public/_headers", "utf8"));

  it("caches hashed assets as immutable", () => {
    const rule = rules.find((r) => r.path === "/assets/*");
    expect(rule).toBeDefined();
    const cache = rule?.headers.filter((h) => h.name.toLowerCase() === "cache-control") ?? [];
    expect(cache).toEqual([{ name: "Cache-Control", value: IMMUTABLE }]);
  });

  it("sets no cache rule on HTML paths", () => {
    for (const r of rules) {
      if (r.path === "/assets/*") continue;
      expect(r.headers.some((h) => h.name.toLowerCase() === "cache-control"), r.path).toBe(false);
    }
  });

  it("keeps the Content Security Policy on every path", () => {
    const all = rules.find((r) => r.path === "/*");
    expect(all?.headers.some((h) => h.name === "Content-Security-Policy")).toBe(true);
  });

  // destination-pages-seo, Requirements 4.4 and 4.5: the booking flow is noindex, the pages we wrote are not.
  const noindex = (path: string) => headersFor(rules, path).some((h) => h.name.toLowerCase() === "x-robots-tag" && /noindex/.test(h.value));

  it("keeps the booking flow and the gallery out of the index", () => {
    for (const path of ["/results", "/hotel/54987", "/ledger/abc", "/payment/abc", "/confirmation/abc", "/gallery"]) {
      expect(noindex(path), path).toBe(true);
    }
  });

  it("lets the home page, the hub and the city pages be indexed", () => {
    for (const path of ["/", "/hotels", "/hotels/london", "/hotels/new-york", "/sitemap.xml", "/robots.txt", "/llms.txt"]) {
      expect(noindex(path), path).toBe(false);
    }
  });

  it("sends the same Content Security Policy on the new pages as on the home page", () => {
    const csp = (path: string) => headersFor(rules, path).filter((h) => h.name === "Content-Security-Policy");
    expect(csp("/hotels/london")).toEqual(csp("/"));
    expect(csp("/")).toHaveLength(1);
  });

  it("reads `*` as a splat that matches slashes and nothing short of the prefix", () => {
    expect(pathMatches("/hotel/*", "/hotel/1/2")).toBe(true);
    expect(pathMatches("/hotel/*", "/hotels/london")).toBe(false);
    expect(pathMatches("/hotel/*", "/hotel")).toBe(false);
    expect(pathMatches("/results", "/results/x")).toBe(false);
    expect(pathMatches("/*", "/")).toBe(true);
  });
});

const word = fc.stringMatching(/^[a-z0-9]{1,8}$/);
const ruleArb: fc.Arbitrary<PathRule> = fc.record({
  path: fc.array(fc.stringMatching(/^[a-z0-9*]{1,6}$/), { minLength: 1, maxLength: 3 }).map((p) => `/${p.join("/")}`),
  headers: fc.array(
    fc.record({
      name: fc.stringMatching(/^[A-Z][A-Za-z0-9-]{0,10}$/),
      value: fc.array(word, { minLength: 1, maxLength: 4 }).map((w) => w.join(" ")),
    }),
    { maxLength: 4 },
  ),
  comments: fc.array(fc.array(word, { minLength: 1, maxLength: 4 }).map((w) => w.join(" ")), { maxLength: 2 }),
});
const rulesArb = fc.array(ruleArb, { minLength: 1, maxLength: 5 });

describe("properties", () => {
  it("round trips", () => {
    // Feature: frontend-review-followups, Property 1: _headers round trip
    fc.assert(
      fc.property(rulesArb, (list) => {
        expect(parseHeaders(printHeaders(list))).toEqual(list);
      }),
      { numRuns: 200 },
    );
  });

  it("round trips the real file", () => {
    const rules = parseHeaders(readFileSync("public/_headers", "utf8"));
    expect(parseHeaders(printHeaders(rules))).toEqual(rules);
  });

  it("names the line of a malformed line", () => {
    // Feature: frontend-review-followups, Property 2: a malformed _headers line is reported by its line number
    fc.assert(
      fc.property(rulesArb, fc.nat(), fc.constantFrom("  no colon here", "  1bad: x", "plain text"), (list, at, bad) => {
        const lines = printHeaders(list).trimEnd().split("\n");
        const index = at % (lines.length + 1);
        const text = [...lines.slice(0, index), bad, ...lines.slice(index)].join("\n");
        try {
          parseHeaders(text);
          expect.unreachable();
        } catch (e) {
          expect(e).toBeInstanceOf(HeadersParseError);
          expect((e as HeadersParseError).line).toBe(index + 1);
        }
      }),
      { numRuns: 200 },
    );
    expect(() => parseHeaders(printHeaders([{ path: "/a", headers: [], comments: [] }]))).not.toThrow();
  });
});
