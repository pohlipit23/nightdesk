import { PAYMENT_MODES, type PaymentMode } from "../../shared/schemas/stay";
import { isStripeTestKey } from "../payment/key";
import type { Env } from "./session";

export type ConfigProblem = "partner_base_url" | "partner_key" | "session_secret" | "payment_provider" | "stripe_key";

const MIN_SESSION_SECRET_LENGTH = 32;

/**
 * The payment provider a setting names. An absent or empty setting is `none` (no payment state is reachable); a value
 * that is not one of the three modes is undefined, which health reports and the service reads as `none`.
 */
export function parsePaymentProvider(value: string | undefined): PaymentMode | undefined {
  if (value === undefined || value === "") return "none";
  return (PAYMENT_MODES as readonly string[]).includes(value) ? (value as PaymentMode) : undefined;
}

/** The provider the Worker runs with: an unknown value never opens a payment path. */
export function paymentProviderOf(env: Pick<Env, "PAYMENT_PROVIDER">): PaymentMode {
  return parsePaymentProvider(env.PAYMENT_PROVIDER) ?? "none";
}

// Lists the settings a deployed Worker cannot run without. Fixture mode needs no partner settings.
export function configProblems(
  env: Pick<Env, "FIXTURE_MODE" | "PARTNER_API_BASE_URL" | "PARTNER_API_KEY" | "SESSION_SECRET" | "PAYMENT_PROVIDER"> &
    Partial<Pick<Env, "STRIPE_SECRET_KEY">>,
): ConfigProblem[] {
  const problems: ConfigProblem[] = [];
  if (env.FIXTURE_MODE !== "true") {
    if (!/^https:\/\/\S+$/.test(env.PARTNER_API_BASE_URL ?? "")) problems.push("partner_base_url");
    if (!env.PARTNER_API_KEY) problems.push("partner_key");
  }
  if ((env.SESSION_SECRET ?? "").length < MIN_SESSION_SECRET_LENGTH) problems.push("session_secret");
  if (parsePaymentProvider(env.PAYMENT_PROVIDER) === undefined) problems.push("payment_provider");
  // A key of any shape but a test key is a problem whatever the provider (a live key must not sit in the Worker), and
  // `stripe-test` needs one unless the fixture gateway stands in. The value is never reported, only the name.
  const key = env.STRIPE_SECRET_KEY;
  const keyGiven = typeof key === "string" && key !== "";
  if (keyGiven ? !isStripeTestKey(key) : parsePaymentProvider(env.PAYMENT_PROVIDER) === "stripe-test" && env.FIXTURE_MODE !== "true") {
    problems.push("stripe_key");
  }
  return problems;
}
