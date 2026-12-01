import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ApiErrorBody } from "../shared/errors";
import worker, { createApp } from "./index";
import { COOKIE_NAME, SESSION_TTL_SEC, signSession, type Env } from "./lib/session";

const SECRET = "test-session-secret-0123456789abcdef";
const NOW = 1_800_000_000;
const sid = "ab".repeat(16);

const allow: RateLimit = { limit: async () => ({ success: true }) };
const deny: RateLimit = { limit: async () => ({ success: false }) };

function stubEnv(over: Partial<Env> = {}): Env {
  return {
    ...(env as unknown as Env),
    SESSION_SECRET: SECRET,
    TURNSTILE_SECRET_KEY: "1x0000000000000000000000000000000AA",
    TURNSTILE_HOSTNAME: undefined,
    FIXTURE_MODE: "true",
    RL_SEARCH: allow,
    RL_PLACES: allow,
    RL_GENERAL: allow,
    RL_SESSION: allow,
    ...over,
  };
}

async function cookie(iat = NOW): Promise<string> {
  return `${COOKIE_NAME}=${await signSession({ sid, iat }, SECRET)}`;
}

function mockTurnstile(result: "pass" | "fail" | "down") {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
    if (result === "down") throw new Error("network");
    return Response.json({ success: result === "pass" });
  });
}

afterEach(() => vi.restoreAllMocks());

const post = (token?: string) => ({
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(token === undefined ? {} : { token }),
});

describe("POST /api/session", () => {
  it("returns 204 with a secure cookie on pass", async () => {
    mockTurnstile("pass");
    const res = await createApp({ now: () => NOW }).request("https://example.com/api/session", post("tok"), stubEnv());
    expect(res.status).toBe(204);
    const set = res.headers.get("Set-Cookie") ?? "";
    for (const part of ["nd_session=", "HttpOnly", "SameSite=Lax", "Path=/", `Max-Age=${SESSION_TTL_SEC}`, "Secure"]) {
      expect(set).toContain(part);
    }
  });

  it("sets a readable hint cookie beside the session, with no id in it and the same lifetime", async () => {
    mockTurnstile("pass");
    const res = await createApp({ now: () => NOW }).request("https://example.com/api/session", post("tok"), stubEnv());
    const cookies = res.headers.getSetCookie();
    expect(cookies).toHaveLength(2);
    const hint = cookies.find((c) => c.startsWith("nd_session_hint=")) ?? "";
    expect(hint.split(";")[0]).toBe("nd_session_hint=1");
    expect(hint).not.toContain("HttpOnly");
    for (const part of ["SameSite=Lax", "Path=/", `Max-Age=${SESSION_TTL_SEC}`, "Secure"]) expect(hint).toContain(part);
  });
  it("omits Secure on localhost", async () => {
    mockTurnstile("pass");
    const res = await createApp().request("http://localhost/api/session", post("tok"), stubEnv());
    expect(res.headers.get("Set-Cookie")).not.toContain("Secure");
  });

  it.each([
    ["missing token", "none"],
    ["rejected token", "fail"],
    ["unreachable Turnstile", "down"],
  ] as const)("returns 403 and no cookie for %s", async (_label, mode) => {
    mockTurnstile(mode === "none" ? "pass" : mode);
    const res = await createApp().request("https://example.com/api/session", post(mode === "none" ? undefined : "tok"), stubEnv());
    const body = (await res.json()) as ApiErrorBody;
    expect(res.status).toBe(403);
    expect(body.error.code).toBe("session_rejected");
    expect(res.headers.get("Set-Cookie")).toBeNull();
  });

  it("treats a malformed body as a missing token", async () => {
    mockTurnstile("pass");
    const res = await createApp().request("https://example.com/api/session", { method: "POST", body: "not json" }, stubEnv());
    expect(res.status).toBe(403);
  });

  it("returns 429 when the per-IP limit is exceeded", async () => {
    mockTurnstile("pass");
    const res = await createApp().request("https://example.com/api/session", post("tok"), stubEnv({ RL_SESSION: deny }));
    const body = (await res.json()) as ApiErrorBody;
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("60");
    expect(body.error.retryAfter).toBe(60);
  });

  it("with a non-test secret requires the request hostname and the session action", async () => {
    const live = stubEnv({ TURNSTILE_SECRET_KEY: "live-secret-placeholder" });
    const answer = (body: Record<string, unknown>) =>
      vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json({ success: true, ...body }));
    answer({ hostname: "example.com", action: "session" });
    const ok = await createApp({ now: () => NOW }).request("https://example.com/api/session", post("tok"), live);
    expect(ok.status).toBe(204);
    for (const body of [{ hostname: "other.test", action: "session" }, { hostname: "example.com", action: "login" }, { hostname: "example.com" }]) {
      vi.restoreAllMocks();
      answer(body);
      const res = await createApp({ now: () => NOW }).request("https://example.com/api/session", post("tok"), live);
      expect(res.status).toBe(403);
      expect(res.headers.get("Set-Cookie")).toBeNull();
    }
  });
  it("with TURNSTILE_HOSTNAME set, accepts only that hostname even when the request came in on another host", async () => {
    const pinned = stubEnv({ TURNSTILE_SECRET_KEY: "live-secret-placeholder", TURNSTILE_HOSTNAME: "nightdesk.09-09-09.com" });
    const answer = (hostname: string) =>
      vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json({ success: true, hostname, action: "session" }));
    answer("nightdesk.09-09-09.com");
    const ok = await createApp({ now: () => NOW }).request("https://nightdesk.09-09-09.com/api/session", post("tok"), pinned);
    expect(ok.status).toBe(204);
    vi.restoreAllMocks();
    answer("nightdesk.example.workers.dev");
    const other = await createApp({ now: () => NOW }).request("https://nightdesk.example.workers.dev/api/session", post("tok"), pinned);
    expect(other.status).toBe(403);
    expect(other.headers.get("Set-Cookie")).toBeNull();
  });
  it("is limited by the real binding at 5 per 60 s per IP", async () => {
    mockTurnstile("pass");
    const statuses: number[] = [];
    for (let i = 0; i < 7; i++) {
      const r = await createApp().request(
        "https://example.com/api/session",
        { ...post("tok"), headers: { "content-type": "application/json", "CF-Connecting-IP": "203.0.113.9" } },
        { ...(env as unknown as Env), TURNSTILE_SECRET_KEY: "1x0000000000000000000000000000000AA", SESSION_SECRET: SECRET },
      );
      statuses.push(r.status);
    }
    expect(statuses.slice(0, 5).every((s) => s === 204)).toBe(true);
    expect(statuses).toContain(429);
  });
});

describe("session guard and rate limit", () => {
  const url = "https://example.com/api/anything";

  it("401 for missing, tampered and expired cookies", async () => {
    const app = createApp({ now: () => NOW });
    const good = await cookie();
    const expired = await cookie(NOW - SESSION_TTL_SEC - 1);
    for (const headers of [{} as Record<string, string>, { Cookie: good.slice(0, -2) + "xx" }, { Cookie: expired }]) {
      const res = await app.request(url, { headers }, stubEnv());
      expect(res.status).toBe(401);
      expect(((await res.json()) as ApiErrorBody).error.code).toBe("session_required");
    }
  });

  it("lets exempt paths through without a cookie", async () => {
    const res = await createApp().request("https://example.com/api/health", {}, stubEnv());
    expect(res.status).toBe(200);
  });

  it("returns the 429 envelope with equal header and field", async () => {
    const res = await createApp({ now: () => NOW }).request(
      url,
      { headers: { Cookie: await cookie() } },
      stubEnv({ RL_GENERAL: deny }),
    );
    const body = (await res.json()) as ApiErrorBody;
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe(String(body.error.retryAfter));
    expect(body.error.correlationId).toBeTruthy();
  });

  it("uses RL_PLACES for places, RL_SEARCH for other search paths and RL_GENERAL otherwise, keyed on the session id", async () => {
    const keys: string[] = [];
    const spy = (name: string): RateLimit => ({ limit: async ({ key }) => (keys.push(`${name}:${key}`), { success: true }) });
    const e = stubEnv({ RL_SEARCH: spy("search"), RL_PLACES: spy("places"), RL_GENERAL: spy("general") });
    const app = createApp({ now: () => NOW });
    const headers = { Cookie: await cookie() };
    for (const p of ["/api/places", "/api/search", "/api/search/stream", "/api/search/x/rooms", "/api/stays"]) {
      await app.request(`https://example.com${p}`, { headers }, e);
    }
    expect(keys).toEqual([`places:${sid}`, `search:${sid}`, `search:${sid}`, `search:${sid}`, `general:${sid}`]);
  });
});

describe("routing", () => {
  it("health reports ok without a session or an outbound call", async () => {
    const f = vi.spyOn(globalThis, "fetch");
    const res = await worker.fetch(new Request("https://example.com/api/health"), stubEnv(), {} as ExecutionContext);
    expect(await res.json()).toMatchObject({ status: "ok", version: "test", fixtureMode: true });
    expect(f).not.toHaveBeenCalled();
  });

  it("health is degraded and names the missing setting when live mode has no partner base URL", async () => {
    const res = await worker.fetch(
      new Request("https://example.com/api/health"),
      stubEnv({ FIXTURE_MODE: "false", PARTNER_API_BASE_URL: "" }),
      {} as ExecutionContext,
    );
    expect(await res.json()).toMatchObject({ status: "degraded", fixtureMode: false, problems: ["partner_base_url"] });
  });

  it.each(["none", "test-balance", "stripe-test"])("health reports PAYMENT_PROVIDER %s and stays ok", async (provider) => {
    const res = await worker.fetch(new Request("https://example.com/api/health"), stubEnv({ PAYMENT_PROVIDER: provider }), {} as ExecutionContext);
    expect(await res.json()).toMatchObject({ status: "ok", paymentProvider: provider });
  });

  it("health is degraded and names only the setting for a PAYMENT_PROVIDER value it does not know", async () => {
    const res = await worker.fetch(new Request("https://example.com/api/health"), stubEnv({ PAYMENT_PROVIDER: "wowpay-live" }), {} as ExecutionContext);
    const body = (await res.json()) as { status: string; problems: string[]; paymentProvider: string };
    expect(body).toMatchObject({ status: "degraded", problems: ["payment_provider"], paymentProvider: "unknown" });
    expect(JSON.stringify(body)).not.toContain("wowpay");
  });

  it("API responses carry security headers", async () => {
    const res = await createApp().request("https://example.com/api/health", {}, stubEnv());
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(res.headers.get("Strict-Transport-Security")).toContain("max-age=");
    expect(res.headers.get("Content-Security-Policy")).toContain("frame-ancestors 'none'");
  });

  it("unknown /api route with a valid cookie is 404 not_found", async () => {
    const res = await createApp({ now: () => NOW }).request("https://example.com/api/nope", { headers: { Cookie: await cookie() } }, stubEnv());
    expect(res.status).toBe(404);
    expect(((await res.json()) as ApiErrorBody).error.code).toBe("not_found");
  });

  it("non-API paths go to static assets, never to Hono", async () => {
    const assets = vi.fn(async () => new Response("<html></html>"));
    const res = await worker.fetch(new Request("https://example.com/hotel/42"), stubEnv({ ASSETS: { fetch: assets } as unknown as Fetcher }), {} as ExecutionContext);
    expect(assets).toHaveBeenCalledOnce();
    expect(await res.text()).toBe("<html></html>");
  });

  it("a throwing route returns 500 internal and logs the correlation id once without the message", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const app = createApp({ now: () => NOW });
    app.get("/api/boom", () => {
      throw new Error("secret-message-do-not-leak");
    });
    const res = await app.request("https://example.com/api/boom", { headers: { Cookie: await cookie() } }, stubEnv());
    const body = (await res.json()) as ApiErrorBody;
    expect(res.status).toBe(500);
    expect(body.error.code).toBe("internal");
    const line = String(log.mock.calls[0]?.[0]);
    expect(line).toContain(body.error.correlationId);
    expect(line).not.toContain("secret-message");
    expect(JSON.stringify(body)).not.toContain("secret-message");
  });
});


