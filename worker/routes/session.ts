import type { Context } from "hono";
import type { AppEnv } from "../index";
import { errorResponse } from "../lib/errors";
import { buildCookie, isLocalHost, newSessionPayload, nowSec, signSession } from "../lib/session";
import { SESSION_ACTION, verifyTurnstile } from "../lib/turnstile";

export function postSession(now: () => number = nowSec) {
  return async (c: Context<AppEnv>): Promise<Response> => {
    const body: unknown = await c.req.json().catch(() => null);
    const raw = typeof body === "object" && body !== null ? (body as { token?: unknown }).token : undefined;
    const token = typeof raw === "string" ? raw : undefined;
    const result = await verifyTurnstile(token, c.env.TURNSTILE_SECRET_KEY, c.req.header("CF-Connecting-IP"), undefined, {
      hostname: new URL(c.req.url).hostname,
      action: SESSION_ACTION,
    });
    if (!result.ok) return errorResponse(c, 403, "session_rejected", "Verification failed.");
    const signed = await signSession(newSessionPayload(now()), c.env.SESSION_SECRET);
    const cookie = buildCookie(signed, { secure: !isLocalHost(c.req.url) });
    return new Response(null, { status: 204, headers: { "Set-Cookie": cookie } });
  };
}
