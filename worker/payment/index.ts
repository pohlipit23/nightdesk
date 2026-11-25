import type { Env } from "../lib/session";
import { createFixtureGateway } from "./fixture-gateway";
import type { PaymentGateway } from "./gateway";
import { isStripeTestKey } from "./key";
import { createStripeGateway } from "./stripe-gateway";

export { PaymentGatewayError, gatewayFailureOf, type PaymentGateway } from "./gateway";

/**
 * Chosen once per object from FIXTURE_MODE. Undefined when the Stripe key is missing or is not a test key: the service
 * then answers payment calls as unavailable, and health reports `stripe_key`.
 */
export function createPaymentGateway(env: Pick<Env, "FIXTURE_MODE" | "STRIPE_SECRET_KEY">): PaymentGateway | undefined {
  if (env.FIXTURE_MODE === "true") return createFixtureGateway();
  if (!isStripeTestKey(env.STRIPE_SECRET_KEY)) return undefined;
  return createStripeGateway({ secretKey: env.STRIPE_SECRET_KEY, fetch: (input, init) => globalThis.fetch(input, init) });
}
