import type { MiddlewareHandler } from "hono";
import { getCookie } from "hono/cookie";
import type { AppEnv } from "../index";
import type { StayRegistry } from "../stay/StayRegistry";
import { b64urlEncode, tryB64urlDecode, utf8 } from "./base64url";
import { errorResponse } from "./errors";
import { SESSION_EXEMPT } from "./paths";
import { SESSION_HINT_COOKIE } from "../../shared/turnstile";

export interface SessionPayload {
  sid: string; // 32 hex chars
  iat: number; // epoch seconds
}

export interface Env {
  PARTNER_API_KEY: string;
  TURNSTILE_SECRET_KEY: string;
  SESSION_SECRET: string;
  PARTNER_API_BASE_URL: string;
  FIXTURE_MODE: string;
  TURNSTILE_SITE_KEY: string;
  /** The one hostname siteverify must report. Absent (local dev, tests) means the request's own host. */
  TURNSTILE_HOSTNAME?: string;
  DEFAULT_CURRENCY: string;
  /** `none`, `test-balance` or `stripe-test` (spec 08). Read through `paymentProviderOf`, never directly. */
  PAYMENT_PROVIDER?: string;
  /**
   * Stripe test secret key (spec 08, task 3). Optional: only `stripe-test` needs it, and it is not in
   * `secrets.required`, so a deploy on `test-balance` does not wait for it. Only `sk_test_` and `rk_test_` keys are used.
   */
  STRIPE_SECRET_KEY?: string;
  STAY_SESSION: DurableObjectNamespace;
  STAY_REGISTRY: DurableObjectNamespace<StayRegistry>;
  RL_SEARCH: RateLimit;
  RL_PLACES: RateLimit;
  RL_GENERAL: RateLimit;
  RL_SESSION: RateLimit;
  /** Agent search at /.well-known/search, keyed on a digest of the client IP (agents have no session). */
  RL_AGENT: RateLimit;
  /** The AI Search instance `nightdesk-site`, which indexes our own destination pages. */
  SITE_SEARCH: AiSearchInstance;
  ASSETS: Fetcher;
}

export const SESSION_TTL_SEC = 12 * 60 * 60;
export const MAX_FUTURE_SKEW_SEC = 60;
export const COOKIE_NAME = "nd_session";

export const nowSec = (): number => Math.floor(Date.now() / 1000);

const keyCache = new Map<string, Promise<CryptoKey>>();

function importHmacKey(secret: string): Promise<CryptoKey> {
  let key = keyCache.get(secret);
  if (!key) {
    key = crypto.subtle.importKey("raw", utf8(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
    keyCache.set(secret, key);
  }
  return key;
}

export async function signSession(payload: SessionPayload, secret: string): Promise<string> {
  const body = b64urlEncode(utf8(JSON.stringify({ sid: payload.sid, iat: payload.iat })));
  const sig = await crypto.subtle.sign("HMAC", await importHmacKey(secret), utf8(body));
  return `${body}.${b64urlEncode(new Uint8Array(sig))}`;
}

function isSessionPayload(value: unknown): value is SessionPayload {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return typeof v.sid === "string" && /^[0-9a-f]{32}$/.test(v.sid) && typeof v.iat === "number" && Number.isInteger(v.iat);
}

export async function verifySession(token: string, secret: string, now: number): Promise<SessionPayload | null> {
  try {
    const parts = token.split(".");
    if (parts.length !== 2) return null;
    const [body, sig] = parts as [string, string];
    const sigBytes = tryB64urlDecode(sig);
    if (sigBytes === null) return null;
    const ok = await crypto.subtle.verify("HMAC", await importHmacKey(secret), sigBytes, utf8(body));
    if (!ok) return null;
    const bodyBytes = tryB64urlDecode(body);
    if (bodyBytes === null) return null;
    const parsed: unknown = JSON.parse(new TextDecoder().decode(bodyBytes));
    if (!isSessionPayload(parsed)) return null;
    if (now - parsed.iat > SESSION_TTL_SEC) return null;
    if (parsed.iat - now > MAX_FUTURE_SKEW_SEC) return null;
    return { sid: parsed.sid, iat: parsed.iat };
  } catch {
    return null;
  }
}

// SHA-256 hex of the session id. Stays and the stay registry keep only this, never the sid itself (R06.10.14).
export async function sessionDigest(sid: string): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", utf8(sid)));
  return Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function newSessionPayload(now: number): SessionPayload {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const sid = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return { sid, iat: now };
}

export function buildCookie(token: string, opts: { secure: boolean }): string {
  const attrs = [`${COOKIE_NAME}=${token}`, "HttpOnly", "SameSite=Lax", "Path=/", `Max-Age=${SESSION_TTL_SEC}`];
  if (opts.secure) attrs.push("Secure");
  return attrs.join("; ");
}

/** The readable hint beside the session cookie (SESSION_HINT_COOKIE): same lifetime, no id in it. */
export function buildHintCookie(opts: { secure: boolean }): string {
  const attrs = [`${SESSION_HINT_COOKIE}=1`, "SameSite=Lax", "Path=/", `Max-Age=${SESSION_TTL_SEC}`];
  if (opts.secure) attrs.push("Secure");
  return attrs.join("; ");
}
export function isLocalHost(url: string): boolean {
  const host = new URL(url).hostname;
  return host === "localhost" || host === "127.0.0.1" || host === "[::1]";
}

export function sessionGuard(now: () => number = nowSec): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    if (SESSION_EXEMPT.includes(new URL(c.req.url).pathname)) return next();
    const token = getCookie(c, COOKIE_NAME);
    const payload = token ? await verifySession(token, c.env.SESSION_SECRET, now()) : null;
    if (!payload) return errorResponse(c, 401, "session_required", "A session is required.");
    c.set("sid", payload.sid);
    return next();
  };
}
