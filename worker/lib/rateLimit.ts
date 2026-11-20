import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "../index";
import { errorResponse } from "./errors";
import { SESSION_EXEMPT, isPlacesPath, isSearchPath } from "./paths";

export const SEARCH_PERIOD_SEC = 10;
export const PLACES_PERIOD_SEC = 10;
export const GENERAL_PERIOD_SEC = 10;
export const SESSION_PERIOD_SEC = 60;

export function retryAfterFor(period: 10 | 60): number {
  return period;
}

export function rateLimit(): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const path = new URL(c.req.url).pathname;
    if (SESSION_EXEMPT.includes(path)) return next();
    const bucket = isPlacesPath(path) ? "places" : isSearchPath(path) ? "search" : "general";
    const limiter = { places: c.env.RL_PLACES, search: c.env.RL_SEARCH, general: c.env.RL_GENERAL }[bucket];
    const { success } = await limiter.limit({ key: c.get("sid") });
    if (!success) {
      const period = ({ places: PLACES_PERIOD_SEC, search: SEARCH_PERIOD_SEC, general: GENERAL_PERIOD_SEC } as const)[bucket];
      return errorResponse(c, 429, "rate_limited", "Too many requests.", retryAfterFor(period));
    }
    return next();
  };
}

export function openApiRateLimit(): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const key = `ip:${c.req.header("CF-Connecting-IP") ?? "unknown"}`;
    const { success } = await c.env.RL_GENERAL.limit({ key });
    if (!success) return errorResponse(c, 429, "rate_limited", "Too many requests.", retryAfterFor(GENERAL_PERIOD_SEC));
    return next();
  };
}
export function ipRateLimit(): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    if (c.req.method !== "POST") return next();
    const key = c.req.header("CF-Connecting-IP") ?? "unknown";
    const { success } = await c.env.RL_SESSION.limit({ key });
    if (!success) {
      return errorResponse(c, 429, "rate_limited", "Too many requests.", retryAfterFor(SESSION_PERIOD_SEC));
    }
    return next();
  };
}
