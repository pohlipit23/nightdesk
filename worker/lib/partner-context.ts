import type { MiddlewareHandler } from "hono";
import { createFixtureClient, bundledFixtureLoader } from "../partner/fixtures";
import { createLivePartnerClient, realTimers, type PartnerClient } from "../partner/partner-client";
import type { AppEnv } from "../index";
import { getDefaultCacheStore, type CacheStore, type Clock } from "./cache";
import type { Env } from "./session";

declare const __APP_VERSION__: string;

export type ClientFactory = (env: Env) => PartnerClient;

const realSleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

// Chosen once per request from FIXTURE_MODE.
export const defaultClientFactory: ClientFactory = (env) => {
  const clock: Clock = { now: () => Date.now() };
  if (env.FIXTURE_MODE === "true") return createFixtureClient(bundledFixtureLoader, clock, realSleep);
  return createLivePartnerClient({
    baseUrl: env.PARTNER_API_BASE_URL,
    apiKey: env.PARTNER_API_KEY,
    version: typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "dev",
    fetch: (input, init) => globalThis.fetch(input, init),
    sleep: realSleep,
    timers: realTimers,
    now: () => Date.now(),
    genId: () => crypto.randomUUID(),
  });
};

export interface PartnerContextOptions {
  clientFactory: ClientFactory;
  cacheStore?: CacheStore;
  clock: Clock;
}

// Puts the client, cache store and clock in context, and marks responses served from fixtures.
export function partnerContext(options: PartnerContextOptions): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const client = options.clientFactory(c.env);
    c.set("client", client);
    c.set("cache", options.cacheStore ?? getDefaultCacheStore());
    c.set("clock", options.clock);
    await next();
    if (client.isFixture) c.res.headers.set("X-Night-Desk-Fixture", "1");
  };
}
