import type { Context, Hono } from "hono";
import { z } from "zod";
import dubaiTourismDirham from "../../fixtures/agent-search/dubai-tourism-dirham.json";
import freeCancellation from "../../fixtures/agent-search/free-cancellation.json";
import londonHotelTax from "../../fixtures/agent-search/london-hotel-tax.json";
import type { AppEnv } from "../index";
import { getDefaultCacheStore, type CacheStore, type Clock } from "../lib/cache";
import { errorResponse } from "../lib/errors";
import { AGENT_SEARCH_PATH } from "../lib/paths";

// Agent search on our own host (amended 2026-12-02, destination-pages-seo). It copies the interface of Cloudflare's
// Search for Agents (GET ?q= and QUERY with a text or JSON body, Markdown chunks, no generated answer) because the zone
// toggle would index the apex domain, not this host.

export { AGENT_SEARCH_PATH };
export const AGENT_QUERY_MAX = 300;
export const AGENT_BODY_MAX_BYTES = 4096;
export const AGENT_CACHE_SECONDS = 3600;
export const AGENT_SEARCH_TIMEOUT_MS = 10_000;
export const AGENT_MAX_RESULTS = 8;
/** RL_AGENT's period in wrangler.jsonc; the binding allows 10 or 60 seconds only. */
export const AGENT_PERIOD_SEC = 60;
export const CONTENT_SIGNAL = "search=yes, ai-input=yes, ai-train=no";

const SITE = "https://nightdesk.09-09-09.com";
const CACHE_ORIGIN = "https://nightdesk.cache.internal";

export const AgentQuerySchema = z.string().trim().min(1).max(AGENT_QUERY_MAX);
const AgentJsonBodySchema = z.object({ q: z.string() }).strict();

export interface SearchChunk {
  key: string;
  score: number;
  text: string;
}

// Only the fields the answer uses are read, so a new field in the binding's answer never breaks the route.
const BindingAnswerSchema = z.object({
  chunks: z.array(z.object({ text: z.string(), score: z.number(), item: z.object({ key: z.string() }) })),
});

const FixtureSchema = z.object({
  query: z.string(),
  chunks: z.array(z.object({ key: z.string(), score: z.number(), text: z.string() }).strict()),
}).strict();

const FIXTURES = [londonHotelTax, dubaiTourismDirham, freeCancellation].map((f) => FixtureSchema.parse(f));

/** Lower case, whitespace runs collapsed to one space, trimmed: queries that differ only in case or spacing share a key. */
export function agentCacheKey(q: string): string {
  return q.toLowerCase().replace(/\s+/gu, " ").trim();
}

function cacheUrl(key: string, source: "fixture" | "live"): string {
  return `${CACHE_ORIGIN}/agent-search?q=${encodeURIComponent(key)}&source=${source}`;
}

function escapeMarkdown(text: string): string {
  return text.replace(/[\\`*_[\]#!|<>~]/gu, (ch) => `\\${ch}`);
}

function absoluteUrl(key: string): string {
  try {
    const url = new URL(key);
    if (url.protocol === "https:") return url.toString();
  } catch {
    // Not a URL: an item key relative to the site.
  }
  return `${SITE}/${key.replace(/^\/+/u, "")}`;
}

/** The answer body. The heading uses the normalised query, so every spelling that shares a cache key gets the same bytes. */
export function toMarkdown(q: string, chunks: readonly SearchChunk[]): string {
  const lines = [`# Search results for: ${escapeMarkdown(agentCacheKey(q))}`, ""];
  if (chunks.length === 0) {
    lines.push("The desk found no page on this site for that search. Try the city name and the word hotels.", "");
  }
  for (const chunk of chunks) {
    lines.push(`## ${absoluteUrl(chunk.key)} (score: ${chunk.score.toFixed(3)})`, "", chunk.text.trim(), "");
  }
  return lines.join("\n");
}

function fixtureChunks(key: string): SearchChunk[] {
  const exact = FIXTURES.find((f) => agentCacheKey(f.query) === key);
  if (exact) return exact.chunks;
  const words = new Set(key.split(" "));
  let best: { overlap: number; chunks: SearchChunk[] } = { overlap: 0, chunks: [] };
  for (const f of FIXTURES) {
    const overlap = agentCacheKey(f.query).split(" ").filter((w) => words.has(w)).length;
    if (overlap > best.overlap) best = { overlap, chunks: f.chunks };
  }
  return best.chunks;
}

class SearchUnavailable extends Error {
  constructor(readonly kind: "timeout" | "binding" | "contract") {
    super(kind);
  }
}

async function liveChunks(binding: AiSearchInstance, q: string, timeoutMs: number): Promise<SearchChunk[]> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new SearchUnavailable("timeout")), timeoutMs);
  });
  let answer: unknown;
  try {
    answer = await Promise.race([
      binding.search({ query: q, ai_search_options: { retrieval: { max_num_results: AGENT_MAX_RESULTS } } }),
      timeout,
    ]);
  } catch (e) {
    throw e instanceof SearchUnavailable ? e : new SearchUnavailable("binding");
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
  const parsed = BindingAnswerSchema.safeParse(answer);
  if (!parsed.success) throw new SearchUnavailable("contract");
  return parsed.data.chunks.map((c) => ({ key: c.item.key, score: c.score, text: c.text }));
}

async function sha256Hex(text: string): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join("");
}

type Ctx = Context<AppEnv>;
type Read = { ok: true; q: string } | { ok: false };

async function readQuery(c: Ctx): Promise<Read> {
  let raw: unknown;
  if (c.req.method === "GET") {
    raw = c.req.query("q");
  } else {
    const bytes = new Uint8Array(await c.req.arrayBuffer());
    if (bytes.byteLength > AGENT_BODY_MAX_BYTES) return { ok: false };
    let text: string;
    try {
      text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes);
    } catch {
      return { ok: false };
    }
    const type = (c.req.header("content-type") ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
    if (type === "application/json") {
      try {
        const body = AgentJsonBodySchema.safeParse(JSON.parse(text));
        if (!body.success) return { ok: false };
        raw = body.data.q;
      } catch {
        return { ok: false };
      }
    } else if (type === "text/plain" || type === "") {
      raw = text;
    } else {
      return { ok: false };
    }
  }
  const q = AgentQuerySchema.safeParse(raw);
  return q.success ? { ok: true, q: q.data } : { ok: false };
}

function markdownResponse(body: string, fixture: boolean): Response {
  const headers: Record<string, string> = {
    "Content-Type": "text/markdown; charset=utf-8",
    "Content-Signal": CONTENT_SIGNAL,
    "Cache-Control": `public, max-age=${AGENT_CACHE_SECONDS}`,
  };
  if (fixture) headers["X-Night-Desk-Fixture"] = "1";
  return new Response(body, { headers });
}

export interface AgentSearchOptions {
  cacheStore?: CacheStore;
  clock?: Clock;
  timeoutMs?: number;
}

export function mountAgentSearch(app: Hono<AppEnv>, options: AgentSearchOptions = {}): void {
  const clock = options.clock ?? { now: () => Date.now() };
  const timeoutMs = options.timeoutMs ?? AGENT_SEARCH_TIMEOUT_MS;

  // Hono has no app.query; app.on takes any method name, and the Workers runtime passes QUERY through.
  app.on(["GET", "QUERY"], AGENT_SEARCH_PATH, async (c) => {
    const started = Date.now();
    const read = await readQuery(c);
    if (!read.ok) return errorResponse(c, 400, "invalid_request", `Send a search of 1 to ${AGENT_QUERY_MAX} characters as q.`);

    const ip = c.req.header("cf-connecting-ip") ?? "unknown";
    const { success } = await c.env.RL_AGENT.limit({ key: await sha256Hex(ip) });
    if (!success) {
      return errorResponse(c, 429, "rate_limited", `Too many searches. Try again in ${AGENT_PERIOD_SEC} seconds.`, AGENT_PERIOD_SEC);
    }

    const fixture = c.env.FIXTURE_MODE === "true";
    const key = agentCacheKey(read.q);
    const store = options.cacheStore ?? getDefaultCacheStore();
    const url = cacheUrl(key, fixture ? "fixture" : "live");
    try {
      const hit = await store.get(url);
      if (hit && clock.now() - hit.fetchedAt < AGENT_CACHE_SECONDS * 1000) return markdownResponse(hit.body, fixture);
    } catch {
      // A cache fault only costs a search.
    }

    let chunks: SearchChunk[];
    try {
      chunks = fixture ? fixtureChunks(key) : await liveChunks(c.env.SITE_SEARCH, read.q, timeoutMs);
    } catch (e) {
      const kind = e instanceof SearchUnavailable ? e.kind : "binding";
      // Route, status, duration and correlation id only: never the query or the binding's text.
      console.error(
        JSON.stringify({ event: "agent_search_failed", route: AGENT_SEARCH_PATH, status: 503, kind, durationMs: Date.now() - started, correlationId: c.get("correlationId") }),
      );
      return errorResponse(c, 503, "partner_unavailable", "Site search is unavailable. Try again later.");
    }

    const body = toMarkdown(read.q, chunks);
    try {
      await store.put(url, { body, fetchedAt: clock.now() }, AGENT_CACHE_SECONDS);
    } catch {
      // Ignored: the answer is served either way.
    }
    return markdownResponse(body, fixture);
  });

  app.all(AGENT_SEARCH_PATH, (c) => {
    const res = errorResponse(c, 405, "invalid_request", "Use GET with ?q= or QUERY with the search as the body.");
    res.headers.set("Allow", "GET, QUERY");
    return res;
  });
}
