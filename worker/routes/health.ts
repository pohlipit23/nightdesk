import type { Context } from "hono";
import type { AppEnv } from "../index";

declare const __APP_VERSION__: string;

export function health(c: Context<AppEnv>): Response {
  return c.json({
    status: "ok",
    version: typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "dev",
    fixtureMode: c.env.FIXTURE_MODE === "true",
  });
}
