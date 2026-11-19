import { describe, expect, it, vi } from "vitest";
import { verifyTurnstile } from "./turnstile";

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
  it("fails closed on non-200 and on network error", async () => {
    const bad = vi.fn(() => json({}, 500));
    expect(await verifyTurnstile("t", "s", undefined, bad as unknown as typeof fetch)).toEqual({ ok: false, reason: "unavailable" });
    const boom = vi.fn(() => Promise.reject(new Error("net")));
    expect(await verifyTurnstile("t", "s", undefined, boom as unknown as typeof fetch)).toEqual({ ok: false, reason: "unavailable" });
  });
});
