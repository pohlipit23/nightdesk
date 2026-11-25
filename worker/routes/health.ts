import type { Context } from "hono";
import type { AppEnv } from "../index";
import { configProblems, parsePaymentProvider } from "../lib/config";

declare const __APP_VERSION__: string;

// "degraded" names the missing settings (never their values), so a deploy check can fail loudly.
export function health(c: Context<AppEnv>): Response {
  const problems = configProblems(c.env);
  return c.json({
    status: problems.length === 0 ? "ok" : "degraded",
    version: typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "dev",
    fixtureMode: c.env.FIXTURE_MODE === "true",
    // The mode only; a value the Worker does not know is reported as such and never echoed.
    paymentProvider: parsePaymentProvider(c.env.PAYMENT_PROVIDER) ?? "unknown",
    ...(problems.length > 0 ? { problems } : {}),
  });
}
