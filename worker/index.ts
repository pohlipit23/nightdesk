import { Hono } from "hono";
import { secureHeaders } from "hono/secure-headers";
import type { CacheStore, Clock } from "./lib/cache";
import { catchAll, correlationId, errorResponse, onError } from "./lib/errors";
import { isWorkerPath } from "./lib/paths";
import { defaultClientFactory, partnerContext, type ClientFactory } from "./lib/partner-context";
import { ipRateLimit, openApiRateLimit, rateLimit } from "./lib/rateLimit";
import { nowSec, sessionGuard, type Env } from "./lib/session";
import type { PartnerClient } from "./partner/partner-client";
import { mountAgentSearch } from "./routes/agent-search";
import { health } from "./routes/health";
import { getOpenApi } from "./routes/openapi";
import { getPlaces } from "./routes/places";
import { getProperty, getPropertyImages } from "./routes/properties";
import { getRooms } from "./routes/rooms";
import { postSearch } from "./routes/search";
import { postSearchStream } from "./routes/search-stream";
import { postSession } from "./routes/session";
import { createStayRoutes } from "./routes/stays";

export type AppEnv = {
  Bindings: Env;
  Variables: { correlationId: string; sid: string; client: PartnerClient; cache: CacheStore; clock: Clock };
};

export interface AppOptions {
  now?: () => number;
  clientFactory?: ClientFactory;
  cacheStore?: CacheStore;
  clock?: Clock;
  /** Stay id generator for POST /api/stays. */
  uuid?: () => string;
  /** Wait for the site search binding before answering 503. */
  agentSearchTimeoutMs?: number;
}

export function createApp(options: AppOptions = {}): Hono<AppEnv> {
  const now = options.now ?? nowSec;
  const app = new Hono<AppEnv>();
  app.use("*", correlationId());
  app.use("*", catchAll());
  // Static assets get their headers from public/_headers; this covers every /api/* response.
  app.use("*", secureHeaders({ contentSecurityPolicy: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } }));
  // Registered before the session guard and listed in SESSION_EXEMPT. No session means no session key, so it is limited per IP.
  app.get("/api/openapi.json", openApiRateLimit(), () => getOpenApi());
  // Outside /api/*, so the session guard and the session rate limit below never run on it; RL_AGENT limits it per IP.
  mountAgentSearch(app, {
    ...(options.cacheStore ? { cacheStore: options.cacheStore } : {}),
    ...(options.clock ? { clock: options.clock } : {}),
    ...(options.agentSearchTimeoutMs === undefined ? {} : { timeoutMs: options.agentSearchTimeoutMs }),
  });
  app.use("/api/*", sessionGuard(now));
  app.use("/api/*", rateLimit());
  app.use("/api/session", ipRateLimit());
  const partner = partnerContext({
    clientFactory: options.clientFactory ?? defaultClientFactory,
    ...(options.cacheStore ? { cacheStore: options.cacheStore } : {}),
    clock: options.clock ?? { now: () => Date.now() },
  });
  for (const path of ["/api/places", "/api/search", "/api/search/*", "/api/properties/*"]) app.use(path, partner);
  app.post("/api/session", postSession(now));
  app.get("/api/health", health);
  app.get("/api/places", getPlaces);
  app.post("/api/search", postSearch);
  app.post("/api/search/stream", postSearchStream);
  app.get("/api/search/:searchId/rooms", getRooms);
  app.get("/api/properties/:id", getProperty);
  app.get("/api/properties/:id/images", getPropertyImages);
  const clock = options.clock;
  app.route(
    "/api/stays",
    createStayRoutes({
      now: clock ? () => clock.now() : () => Date.now(),
      ...(options.uuid ? { uuid: options.uuid } : {}),
    }),
  );
  app.notFound((c) => errorResponse(c, 404, "not_found", "This corridor leads nowhere."));
  app.onError(onError);
  return app;
}

const app = createApp();

export default {
  fetch(req: Request, env: Env, ctx: ExecutionContext): Response | Promise<Response> {
    if (!isWorkerPath(new URL(req.url).pathname)) return env.ASSETS.fetch(req);
    return app.fetch(req, env, ctx);
  },
};

export { StaySession } from "./stay/StaySession";
export { StayRegistry } from "./stay/StayRegistry";
