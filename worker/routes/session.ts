import type { Context } from "hono";
import type { AppEnv } from "../index";
import { errorResponse } from "../lib/errors";
import { buildCookie, buildHintCookie, isLocalHost, newSessionPayload, nowSec, signSession } from "../lib/session";
import { SESSION_ACTION, verifyTurnstile } from "../lib/turnstile";

export function postSession(now: () => number = nowSec) {
  return async (c: Context<AppEnv>): Promise<Response> => {
    const body: unknown = await c.req.json().catch(() => null);
    const raw = typeof body === "object" && body !== null ? (body as { token?: unknown }).token : undefined;
    const token = typeof raw === "string" ? raw : undefined;
    const result = await verifyTurnstile(token, c.env.TURNSTILE_SECRET_KEY, c.req.header("CF-Connecting-IP"), undefined, {
      hostname: c.env.TURNSTILE_HOSTNAME || new URL(c.req.url).hostname,
      action: SESSION_ACTION,
    });
    if (!result.ok) return errorResponse(c, 403, "session_rejected", "Verification failed.");
    const signed = await signSession(newSessionPayload(now()), c.env.SESSION_SECRET);
    const secure = !isLocalHost(c.req.url);
    const headers = new Headers();
    headers.append("Set-Cookie", buildCookie(signed, { secure }));
    headers.append("Set-Cookie", buildHintCookie({ secure }));
    return new Response(null, { status: 204, headers });
  };
}
