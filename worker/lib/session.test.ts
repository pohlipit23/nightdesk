import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { Hono } from "hono";
import type { ApiErrorBody } from "../../shared/errors";
import type { AppEnv } from "../index";
import { correlationId } from "./errors";
import { b64urlEncode } from "./base64url";
import {
  COOKIE_NAME,
  SESSION_TTL_SEC,
  buildCookie,
  isLocalHost,
  newSessionPayload,
  sessionGuard,
  signSession,
  verifySession,
  type SessionPayload,
} from "./session";

const SECRET = "test-secret-0123456789abcdef0123";
const hex32 = fc.stringMatching(/^[0-9a-f]{32}$/);
const payloadArb = fc.record({ sid: hex32, iat: fc.integer({ min: 0, max: 4_000_000_000 }) });

describe("session", () => {
  it("newSessionPayload makes a 128-bit hex sid", () => {
    const p = newSessionPayload(100);
    expect(p.sid).toMatch(/^[0-9a-f]{32}$/);
    expect(p.iat).toBe(100);
  });

  it("buildCookie sets required attributes", () => {
    const secure = buildCookie("t", { secure: true });
    expect(secure).toContain("HttpOnly");
    expect(secure).toContain("SameSite=Lax");
    expect(secure).toContain("Path=/");
    expect(secure).toContain("Max-Age=43200");
    expect(secure).toContain("Secure");
    expect(buildCookie("t", { secure: false })).not.toContain("Secure");
  });

  it("rejects malformed tokens without throwing", async () => {
    for (const t of ["", ".", "a.b.c", "abc", "!!!.???", "e30.AAAA"]) {
      expect(await verifySession(t, SECRET, 0)).toBeNull();
    }
  });

  it("rejects a token signed with another secret", async () => {
    const t = await signSession({ sid: "a".repeat(32), iat: 10 }, "other-secret");
    expect(await verifySession(t, SECRET, 10)).toBeNull();
  });

  it("accepts up to 60 s of future skew and no more", async () => {
    const t = await signSession({ sid: "a".repeat(32), iat: 1060 }, SECRET);
    expect(await verifySession(t, SECRET, 1000)).not.toBeNull();
    const t2 = await signSession({ sid: "a".repeat(32), iat: 1061 }, SECRET);
    expect(await verifySession(t2, SECRET, 1000)).toBeNull();
  });
});

describe("isLocalHost", () => {
  it("accepts the three loopback names and nothing that merely contains them", () => {
    for (const u of ["http://localhost:8787/x", "http://127.0.0.1/x", "http://[::1]:8787/x"]) expect(isLocalHost(u)).toBe(true);
    for (const u of ["https://nightdesk.09-09-09.com/", "https://localhost.example.com/", "https://[2001:db8::1]/"]) expect(isLocalHost(u)).toBe(false);
  });
});
describe("properties", () => {
  // Feature: foundation, Property 1: Session cookie round trip and tamper rejection
  it("P01.1 verify(sign(p)) = p", async () => {
    await fc.assert(
      fc.asyncProperty(payloadArb, async (p) => {
        const token = await signSession(p, SECRET);
        expect(await verifySession(token, SECRET, p.iat)).toEqual(p);
      }),
      { numRuns: 100 },
    );
  });

  it("P01.1 changing any single character fails verification", async () => {
    await fc.assert(
      fc.asyncProperty(payloadArb, fc.nat(), fc.nat(), async (p, i, j) => {
        const token = await signSession(p, SECRET);
        const idx = i % token.length;
        const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.";
        const original = token[idx] as string;
        const options = alphabet.split("").filter((ch) => ch !== original);
        const replacement = options[j % options.length] as string;
        const tampered = token.slice(0, idx) + replacement + token.slice(idx + 1);
        expect(await verifySession(tampered, SECRET, p.iat)).toBeNull();
      }),
      { numRuns: 200 },
    );
  });

  it("P01.1 flipping any bit of the decoded signature fails verification", async () => {
    await fc.assert(
      fc.asyncProperty(payloadArb, fc.nat({ max: 31 }), fc.nat({ max: 7 }), async (p, byte, bit) => {
        const token = await signSession(p, SECRET);
        const [body, sig] = token.split(".") as [string, string];
        const raw = Uint8Array.from(atob(sig.replace(/-/g, "+").replace(/_/g, "/").padEnd(44, "=")), (c) => c.charCodeAt(0));
        raw[byte] = (raw[byte] as number) ^ (1 << bit);
        expect(await verifySession(`${body}.${b64urlEncode(raw)}`, SECRET, p.iat)).toBeNull();
      }),
      { numRuns: 100 },
    );
  });

  // Feature: foundation, Property 2: Expired sessions are rejected
  it("P01.2 sessions older than 12 hours are rejected", async () => {
    await fc.assert(
      fc.asyncProperty(payloadArb, fc.integer({ min: 1, max: 1_000_000 }), async (p, extra) => {
        const token = await signSession(p, SECRET);
        expect(await verifySession(token, SECRET, p.iat + SESSION_TTL_SEC + extra)).toBeNull();
        expect(await verifySession(token, SECRET, p.iat + SESSION_TTL_SEC)).toEqual(p);
      }),
      { numRuns: 100 },
    );
  });

  it("P01.2 the guard responds 401 for an expired cookie, with an injected clock", async () => {
    await fc.assert(
      fc.asyncProperty(payloadArb, fc.integer({ min: 1, max: 100_000 }), async (p, extra) => {
        const now = p.iat + SESSION_TTL_SEC + extra;
        const app = new Hono<AppEnv>();
        app.use("*", correlationId());
        app.use("/api/*", sessionGuard(() => now));
        app.get("/api/x", (c) => c.text("ok"));
        const token = await signSession(p as SessionPayload, SECRET);
        const res = await app.request("/api/x", { headers: { Cookie: `${COOKIE_NAME}=${token}` } }, { SESSION_SECRET: SECRET });
        const body = (await res.json()) as ApiErrorBody;
        expect(res.status).toBe(401);
        expect(body.error.code).toBe("session_required");
      }),
      { numRuns: 50 },
    );
  });
});
