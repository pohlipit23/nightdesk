import { Hono } from "hono";
import { catchAll, correlationId, errorResponse, onError } from "./lib/errors";
import { isApiPath } from "./lib/paths";
import { ipRateLimit, rateLimit } from "./lib/rateLimit";
import { nowSec, sessionGuard, type Env } from "./lib/session";
import { health } from "./routes/health";
import { postSession } from "./routes/session";

export type AppEnv = { Bindings: Env; Variables: { correlationId: string; sid: string } };

export interface AppOptions {
  now?: () => number;
}

export function createApp(options: AppOptions = {}): Hono<AppEnv> {
  const now = options.now ?? nowSec;
  const app = new Hono<AppEnv>();
  app.use("*", correlationId());
  app.use("*", catchAll());
  app.use("/api/*", sessionGuard(now));
  app.use("/api/*", rateLimit());
  app.use("/api/session", ipRateLimit());
  app.post("/api/session", postSession(now));
  app.get("/api/health", health);
  app.notFound((c) => errorResponse(c, 404, "not_found", "This corridor leads nowhere."));
  app.onError(onError);
  return app;
}

const app = createApp();

export default {
  fetch(req: Request, env: Env, ctx: ExecutionContext): Response | Promise<Response> {
    if (!isApiPath(new URL(req.url).pathname)) return env.ASSETS.fetch(req);
    return app.fetch(req, env, ctx);
  },
};

export { StaySession } from "./stay/StaySession";

