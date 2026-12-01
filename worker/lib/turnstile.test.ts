import { describe, expect, it, vi } from "vitest";
import fc from "fast-check";
import { isTestSecret, verifyTurnstile } from "./turnstile";

const json = (data: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(data), { status }));

describe("verifyTurnstile", () => {
  it("fails without a token and makes no call", async () => {
    const f = vi.fn();
    expect(await verifyTurnstile(undefined, "s", undefined, f as unknown as typeof fetch)).toEqual({ ok: false, reason: "missing" });
    expect(f).not.toHaveBeenCalled();
  });
  it("passes on success true", async () => {
    const f = vi.fn(() => json({ success: true }));
    expect(await verifyTurnstile("t", "s", "1.2.3.4", f as unknown as typeof fetch)).toEqual({ ok: true });
  });
  it("rejects on success false", async () => {
    const f = vi.fn(() => json({ success: false }));
    expect(await verifyTurnstile("t", "s", undefined, f as unknown as typeof fetch)).toEqual({ ok: false, reason: "rejected" });
  });
  it("treats Cloudflare's internal-error code as unavailable, other codes as rejected", async () => {
    const answer = (codes: unknown) => vi.fn(() => json({ success: false, "error-codes": codes })) as unknown as typeof fetch;
    expect(await verifyTurnstile("t", "s", undefined, answer(["internal-error"]))).toEqual({ ok: false, reason: "unavailable" });
    expect(await verifyTurnstile("t", "s", undefined, answer(["timeout-or-duplicate"]))).toEqual({ ok: false, reason: "rejected" });
    expect(await verifyTurnstile("t", "s", undefined, answer("internal-error"))).toEqual({ ok: false, reason: "rejected" });
  });
  it("fails closed on non-200 and on network error", async () => {
    const bad = vi.fn(() => json({}, 500));
    expect(await verifyTurnstile("t", "s", undefined, bad as unknown as typeof fetch)).toEqual({ ok: false, reason: "unavailable" });
    const boom = vi.fn(() => Promise.reject(new Error("net")));
    expect(await verifyTurnstile("t", "s", undefined, boom as unknown as typeof fetch)).toEqual({ ok: false, reason: "unavailable" });
  });
});

describe("hostname and action", () => {
  const want = { hostname: "nightdesk.09-09-09.com", action: "session" };
  const live = "live-secret-placeholder";
  const call = (data: unknown, secret = live) =>
    verifyTurnstile("t", secret, undefined, vi.fn(() => json(data)) as unknown as typeof fetch, want);
  it("passes when both match", async () => {
    expect(await call({ success: true, hostname: want.hostname, action: "session" })).toEqual({ ok: true });
  });
  it("rejects another hostname", async () => {
    expect(await call({ success: true, hostname: "evil.example", action: "session" })).toEqual({ ok: false, reason: "hostname_mismatch" });
  });
  it("rejects a missing or different action", async () => {
    expect(await call({ success: true, hostname: want.hostname })).toEqual({ ok: false, reason: "action_mismatch" });
    expect(await call({ success: true, hostname: want.hostname, action: "login" })).toEqual({ ok: false, reason: "action_mismatch" });
  });
  it("skips the check for Cloudflare test secrets, which answer example.com and no action", async () => {
    expect(await call({ success: true, hostname: "example.com" }, "1x0000000000000000000000000000000AA")).toEqual({ ok: true });
  });
  it("still rejects success false first", async () => {
    expect(await call({ success: false, hostname: want.hostname, action: "session" })).toEqual({ ok: false, reason: "rejected" });
  });
});
describe("properties", () => {
  it("a live secret passes only when hostname and action both equal the expected values", async () => {
    await fc.assert(
      fc.asyncProperty(fc.string({ maxLength: 20 }), fc.option(fc.string({ maxLength: 20 }), { nil: undefined }), async (hostname, action) => {
        const want = { hostname: "nightdesk.09-09-09.com", action: "session" };
        const f = vi.fn(() => json({ success: true, hostname, action })) as unknown as typeof fetch;
        const r = await verifyTurnstile("t", "live-secret-placeholder", undefined, f, want);
        expect(r.ok).toBe(hostname === want.hostname && action === want.action);
      }),
      { numRuns: 100 },
    );
  });
  it("only the published test secrets are test secrets", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 40 }), (s) => {
        if (isTestSecret(s)) expect(s).toMatch(/^[123]x0+AA$/);
      }),
      { numRuns: 100 },
    );
    for (const s of ["1x0000000000000000000000000000000AA", "2x0000000000000000000000000000000AA", "3x0000000000000000000000000000000AA"]) {
      expect(isTestSecret(s)).toBe(true);
    }
    expect(isTestSecret("live-secret-placeholder")).toBe(false);
  });
});
