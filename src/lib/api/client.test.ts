import { describe, expect, it, vi } from "vitest";
import { ApiClientError, createApiClient, StreamUnavailableError } from "./client";

const unauthorized = () =>
  Response.json({ error: { code: "session_required", message: "m", correlationId: "c1" } }, { status: 401 });

function setup(responses: Array<() => Response>) {
  const queue = [...responses];
  const calls: string[] = [];
  const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
    calls.push(String(input));
    const next = queue.shift();
    if (!next) throw new Error("unexpected call");
    return next();
  }) as unknown as typeof fetch;
  const getToken = vi.fn(async () => "tok");
  const client = createApiClient({ fetchImpl, getToken, siteKey: "site" });
  return { client, calls, getToken, fetchImpl };
}

describe("apiFetch", () => {
  it("returns JSON on success without a session call", async () => {
    const { client, calls } = setup([() => Response.json({ ok: 1 })]);
    expect(await client.apiFetch("/api/x")).toEqual({ ok: 1 });
    expect(calls).toEqual(["/api/x"]);
  });

  it("bootstraps a session on 401 and retries exactly once", async () => {
    const { client, calls, getToken } = setup([unauthorized, () => new Response(null, { status: 204 }), () => Response.json({ ok: 2 })]);
    expect(await client.apiFetch("/api/x")).toEqual({ ok: 2 });
    expect(calls).toEqual(["/api/x", "/api/session", "/api/x"]);
    expect(getToken).toHaveBeenCalledWith("site");
  });

  it("makes the session first when the tab has none, so the first request is not answered 401", async () => {
    let known = false;
    const calls: string[] = [];
    const queue = [() => new Response(null, { status: 204 }), () => Response.json({ ok: 1 }), () => Response.json({ ok: 2 })];
    const fetchImpl = (async (input: RequestInfo | URL) => {
      calls.push(String(input));
      return queue.shift()!();
    }) as unknown as typeof fetch;
    const client = createApiClient({ fetchImpl, getToken: async () => "tok", siteKey: "site", sessionHint: { known: () => known, remember: () => (known = true) } });
    expect(await client.apiFetch("/api/x")).toEqual({ ok: 1 });
    expect(await client.apiFetch("/api/x")).toEqual({ ok: 2 });
    expect(calls).toEqual(["/api/session", "/api/x", "/api/x"]);
  });
  it("surfaces a second 401 without a third request", async () => {
    const { client, calls } = setup([unauthorized, () => new Response(null, { status: 204 }), unauthorized]);
    await expect(client.apiFetch("/api/x")).rejects.toMatchObject({ status: 401, body: { code: "session_required" } });
    expect(calls).toHaveLength(3);
  });

  it("makes one session call for concurrent 401s", async () => {
    const { client, calls } = setup([
      unauthorized,
      unauthorized,
      () => new Response(null, { status: 204 }),
      () => Response.json({ n: 1 }),
      () => Response.json({ n: 2 }),
    ]);
    await Promise.all([client.apiFetch("/api/a"), client.apiFetch("/api/b")]);
    expect(calls.filter((c) => c === "/api/session")).toHaveLength(1);
  });

  it("wraps a non-JSON failure in a synthetic internal envelope", async () => {
    const { client } = setup([() => new Response("<html>oops</html>", { status: 502 })]);
    const err = await client.apiFetch("/api/x").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiClientError);
    expect((err as ApiClientError).body.code).toBe("internal");
    expect((err as ApiClientError).status).toBe(502);
  });

  it("does not retry other 401 codes or other statuses", async () => {
    const { client, calls } = setup([() => Response.json({ error: { code: "rate_limited", message: "m", correlationId: "c", retryAfter: 10 } }, { status: 429 })]);
    await expect(client.apiFetch("/api/x")).rejects.toMatchObject({ status: 429 });
    expect(calls).toHaveLength(1);
  });
});

describe("apiFetchResponse", () => {
  it("returns the raw response on success, body unread", async () => {
    const { client, calls } = setup([() => new Response("event: meta\n\n", { status: 200 })]);
    const res = await client.apiFetchResponse("/api/s", { method: "POST" });
    expect(res.bodyUsed).toBe(false);
    expect(await res.text()).toBe("event: meta\n\n");
    expect(calls).toEqual(["/api/s"]);
  });

  it("uses the same session retry as apiFetch", async () => {
    const { client, calls } = setup([unauthorized, () => new Response(null, { status: 204 }), () => new Response("ok")]);
    const res = await client.apiFetchResponse("/api/s");
    expect(await res.text()).toBe("ok");
    expect(calls).toEqual(["/api/s", "/api/session", "/api/s"]);
  });

  it("throws ApiClientError for a non-ok response with an ApiError body", async () => {
    const { client } = setup([
      () => Response.json({ error: { code: "rate_limited", message: "m", correlationId: "c", retryAfter: 8 } }, { status: 429 }),
    ]);
    const err = await client.apiFetchResponse("/api/s").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiClientError);
    expect((err as ApiClientError).body).toMatchObject({ code: "rate_limited", retryAfter: 8 });
  });

  it("throws StreamUnavailableError for a non-ok JSON error that is not an ApiError", async () => {
    const { client } = setup([() => Response.json({ error: { code: "gateway_busy", message: "m", correlationId: "c" } }, { status: 503 })]);
    await expect(client.apiFetchResponse("/api/s")).rejects.toBeInstanceOf(StreamUnavailableError);
  });

  it("sends nothing more when the caller aborted while the session was made", async () => {
    const ctrl = new AbortController();
    const { client, calls } = setup([
      unauthorized,
      () => {
        ctrl.abort();
        return new Response(null, { status: 204 });
      },
    ]);
    await expect(client.apiFetchResponse("/api/s", { signal: ctrl.signal })).rejects.toBeDefined();
    expect(calls).toEqual(["/api/s", "/api/session"]);
  });

  it("throws StreamUnavailableError for a non-ok response without an ApiError body", async () => {
    const { client } = setup([() => new Response("<html>bad gateway</html>", { status: 502 })]);
    await expect(client.apiFetchResponse("/api/s")).rejects.toBeInstanceOf(StreamUnavailableError);
  });

  it("lets a network error through unchanged", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    }) as unknown as typeof fetch;
    const client = createApiClient({ fetchImpl, getToken: async () => "t", siteKey: "s" });
    await expect(client.apiFetchResponse("/api/s")).rejects.toBeInstanceOf(TypeError);
  });
});
