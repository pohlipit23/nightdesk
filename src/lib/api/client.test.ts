import { describe, expect, it, vi } from "vitest";
import { ApiClientError, createApiClient } from "./client";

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
