import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createClock } from "../../shared/testing/helpers";
import type { ApiErrorBody } from "../../shared/errors";
import worker, { createApp } from "../index";
import type { Env } from "../lib/session";
import { AGENT_QUERY_MAX, CONTENT_SIGNAL, agentCacheKey, toMarkdown } from "./agent-search";
import { buildOpenApiDocument } from "./openapi";
import { deny, memoryStore, stubEnv, type RecordingStore } from "./test-utils";

const URL_BASE = "https://example.com/.well-known/search";

interface StubSearch {
  binding: AiSearchInstance;
  calls: string[];
}

// Stands in for the AI Search instance binding: the Workers test pool has no local AI Search, and no test may reach the network.
function stubSearch(answer: (query: string) => Promise<unknown>): StubSearch {
  const calls: string[] = [];
  const binding = {
    search: async (params: { query?: string }) => {
      calls.push(params.query ?? "");
      return answer(params.query ?? "");
    },
  } as unknown as AiSearchInstance;
  return { binding, calls };
}

const liveAnswer = async () => ({
  search_query: "london hotel tax",
  chunks: [
    { id: "c1", type: "text", score: 0.9123, text: "London hotels: a test excerpt.", item: { key: "https://nightdesk.09-09-09.com/hotels/london" } },
    { id: "c2", type: "text", score: 0.5, text: "The hub: a test excerpt.", item: { key: "hotels" } },
  ],
});

function setup(options: { timeoutMs?: number } = {}): { app: ReturnType<typeof createApp>; store: RecordingStore } {
  const store = memoryStore();
  const clock = createClock(Date.UTC(2026, 11, 3, 12));
  const app = createApp({ cacheStore: store, clock, ...(options.timeoutMs === undefined ? {} : { agentSearchTimeoutMs: options.timeoutMs }) });
  return { app, store };
}

function get(app: ReturnType<typeof createApp>, q: string, env: Partial<Env> = {}): Promise<Response> {
  return Promise.resolve(app.request(`${URL_BASE}?q=${encodeURIComponent(q)}`, { headers: { "cf-connecting-ip": "203.0.113.7" } }, stubEnv(env)));
}

function query(app: ReturnType<typeof createApp>, body: string, type: string, env: Partial<Env> = {}): Promise<Response> {
  return Promise.resolve(
    app.request(URL_BASE, { method: "QUERY", headers: { "content-type": type, "cf-connecting-ip": "203.0.113.7" }, body }, stubEnv(env)),
  );
}

async function errorOf(res: Response): Promise<ApiErrorBody["error"]> {
  return ((await res.json()) as ApiErrorBody).error;
}

describe("GET and QUERY /.well-known/search", () => {
  it("answers Markdown with the Content-Signal header, and the same body for GET, QUERY text and QUERY JSON", async () => {
    const bodies: string[] = [];
    for (const send of [
      (app: ReturnType<typeof createApp>) => get(app, "london hotel tax"),
      (app: ReturnType<typeof createApp>) => query(app, "london hotel tax", "text/plain; charset=utf-8"),
      (app: ReturnType<typeof createApp>) => query(app, JSON.stringify({ q: "london hotel tax" }), "application/json"),
    ]) {
      const { app } = setup();
      const res = await send(app);
      expect(res.status).toBe(200);
      expect(res.headers.get("Content-Type")).toBe("text/markdown; charset=utf-8");
      expect(res.headers.get("Content-Signal")).toBe(CONTENT_SIGNAL);
      expect(res.headers.get("X-Night-Desk-Fixture")).toBe("1");
      bodies.push(await res.text());
    }
    expect(new Set(bodies).size).toBe(1);
    expect(bodies[0]).toContain("# Search results for: london hotel tax");
    expect(bodies[0]).toContain("## https://nightdesk.09-09-09.com/hotels/london (score: 0.912)");
  });

  it("needs no session cookie", async () => {
    const { app } = setup();
    const res = await app.request(`${URL_BASE}?q=dubai`, {}, stubEnv());
    expect(res.status).toBe(200);
  });

  it("answers 400 invalid_request for an empty, blank or too long q and for a bad body", async () => {
    const { app } = setup();
    const bad: Response[] = [
      await get(app, ""),
      await get(app, "   \t "),
      await get(app, "x".repeat(AGENT_QUERY_MAX + 1)),
      await Promise.resolve(app.request(URL_BASE, {}, stubEnv())),
      await query(app, "{not json", "application/json"),
      await query(app, JSON.stringify({ q: "london", extra: 1 }), "application/json"),
      await query(app, JSON.stringify({ q: 5 }), "application/json"),
      await query(app, "london", "application/xml"),
      await query(app, "x".repeat(5000), "text/plain"),
    ];
    for (const res of bad) {
      expect(res.status).toBe(400);
      expect((await errorOf(res)).code).toBe("invalid_request");
      expect(res.headers.get("Cache-Control")).toBe("no-store");
    }
    expect((await get(app, "x".repeat(AGENT_QUERY_MAX))).status).toBe(200);
  });

  it("answers 405 with Allow for any other method", async () => {
    const { app } = setup();
    for (const method of ["POST", "PUT", "DELETE"]) {
      const res = await app.request(URL_BASE, { method, body: "london" }, stubEnv());
      expect(res.status).toBe(405);
      expect(res.headers.get("Allow")).toBe("GET, QUERY");
    }
  });

  it("limits per client IP digest and answers 429 rate_limited with retryAfter", async () => {
    const { app } = setup();
    const keys: string[] = [];
    const spy: RateLimit = {
      limit: async ({ key }) => {
        keys.push(key);
        return { success: true };
      },
    };
    await get(app, "london", { RL_AGENT: spy });
    expect(keys).toHaveLength(1);
    expect(keys[0]).toMatch(/^[0-9a-f]{64}$/);
    expect(keys[0]).not.toContain("203.0.113.7");

    const res = await get(app, "london", { RL_AGENT: deny });
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("60");
    expect(await errorOf(res)).toMatchObject({ code: "rate_limited", retryAfter: 60 });
  });

  it("answers 503 partner_unavailable, with none of the binding's text and nothing cached, when the binding throws or stalls", async () => {
    const thrown = stubSearch(async () => {
      throw new Error("upstream secret text 42");
    });
    const odd = stubSearch(async () => ({ nope: "upstream secret text 42" }));
    const stalled = stubSearch(() => new Promise(() => {}));
    for (const stub of [thrown, odd, stalled]) {
      const { app, store } = setup({ timeoutMs: 20 });
      const res = await get(app, "london", { FIXTURE_MODE: "false", SITE_SEARCH: stub.binding });
      expect(res.status).toBe(503);
      const text = await res.text();
      expect(text).not.toContain("upstream secret text");
      expect(JSON.parse(text)).toMatchObject({ error: { code: "partner_unavailable", message: "Site search is unavailable. Try again later." } });
      expect(store.puts).toEqual([]);
    }
  });

  it("serves a repeat that differs in case and spacing from the cache, calling the binding once", async () => {
    const stub = stubSearch(liveAnswer);
    const { app } = setup();
    const env = { FIXTURE_MODE: "false", SITE_SEARCH: stub.binding };
    const first = await get(app, "London Hotel Tax", env);
    const second = await query(app, "  london \n HOTEL\ttax ", "text/plain", env);
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(await second.text()).toBe(await first.text());
    expect(stub.calls).toEqual(["London Hotel Tax"]);
  });

  it("makes item keys absolute and never calls the binding in fixture mode", async () => {
    const live = stubSearch(liveAnswer);
    const { app } = setup();
    const body = await (await get(app, "london hotel tax", { FIXTURE_MODE: "false", SITE_SEARCH: live.binding })).text();
    expect(body).toContain("## https://nightdesk.09-09-09.com/hotels (score: 0.500)");

    const never = stubSearch(async () => {
      throw new Error("must not be called");
    });
    const fixture = setup();
    for (const q of ["london hotel tax", "dubai", "something else entirely"]) {
      expect((await get(fixture.app, q, { SITE_SEARCH: never.binding })).status).toBe(200);
    }
    expect(never.calls).toEqual([]);
  });

  it("is answered by the Worker, not by Static Assets", async () => {
    const env = stubEnv({
      ASSETS: { fetch: async () => new Response("asset", { status: 418 }) } as unknown as Fetcher,
    });
    const res = await worker.fetch(new Request(`${URL_BASE}?q=london`), env, {} as ExecutionContext);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("# Search results for: london");
  });
});

describe("OpenAPI", () => {
  it("lists the agent search route with no session requirement", () => {
    const doc = buildOpenApiDocument() as { paths: Record<string, Record<string, { security?: unknown; responses: Record<string, unknown> }>> };
    const op = doc.paths["/.well-known/search"]?.get;
    expect(op).toBeDefined();
    expect(op?.security).toBeUndefined();
    expect(Object.keys(op?.responses ?? {})).toEqual(expect.arrayContaining(["200", "400", "405", "429", "503"]));
  });
});

describe("toMarkdown", () => {
  it("escapes Markdown control characters in the query and says so when nothing was found", () => {
    const body = toMarkdown("# <b>*x*</b>", []);
    expect(body.split("\n")[0]).toBe("# Search results for: \\# \\<b\\>\\*x\\*\\</b\\>");
    expect(body).toContain("The desk found no page on this site for that search.");
  });
});

describe("properties", () => {
  const word = fc.stringMatching(/^[a-zA-Z0-9%£€'-]{1,10}$/);
  const space = fc.constantFrom(" ", "  ", "\t", "\n", "\u00a0", " \t ", "\u3000");
  const flipCase = (text: string, flips: boolean[]) =>
    Array.from(text, (ch, i) => (flips[i % flips.length] ? ch.toUpperCase() : ch.toLowerCase())).join("");

  // Feature: destination-pages-seo, Property 6: Agent search cache key
  // **Validates: Requirements 7.5, 7.8**
  it("P6 variants in letter case or whitespace share a key, and different normalised queries never do", () => {
    fc.assert(
      fc.property(
        fc.array(word, { minLength: 1, maxLength: 6 }),
        fc.array(space, { minLength: 7, maxLength: 7 }),
        fc.array(fc.boolean(), { minLength: 1, maxLength: 12 }),
        (words, gaps, flips) => {
          const plain = words.join(" ");
          const variant = gaps[0] + words.map((w) => flipCase(w, flips)).join(gaps[1] ?? " ") + gaps[2];
          expect(agentCacheKey(variant)).toBe(agentCacheKey(plain));
          expect(agentCacheKey(plain)).toBe(plain.toLowerCase());
        },
      ),
      { numRuns: 300 },
    );
    fc.assert(
      fc.property(fc.array(word, { minLength: 1, maxLength: 6 }), fc.array(word, { minLength: 1, maxLength: 6 }), (a, b) => {
        const left = a.join(" ").toLowerCase();
        const right = b.join(" ").toLowerCase();
        fc.pre(left !== right);
        expect(agentCacheKey(a.join(" "))).not.toBe(agentCacheKey(b.join("  ")));
      }),
      { numRuns: 300 },
    );
  });
});
