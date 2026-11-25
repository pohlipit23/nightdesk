// The payment gateway used when FIXTURE_MODE is "true" (R08.5.1, R08.7.1): no network, invented data, deterministic. A
// session carries its scenario, amount, currency and stay in its id, so every later call is stateless, as the partner
// fixtures are. The hosted page does not exist: the e2e suite intercepts the navigation to the checkout origin.
import type { Money } from "../../shared/schemas/search";
import { toProviderAmount } from "./amount";
import {
  PaymentGatewayError,
  type CheckoutSession,
  type CreateSessionInput,
  type PaymentGateway,
  type RefundInput,
} from "./gateway";

export const PAYMENT_SCENARIOS = [
  "paid", // the guest paid the acknowledged total
  "unpaid", // the session is complete but the provider has not been paid
  "expired", // the session ran out
  "cancelled", // the guest came back from the hosted page without paying: the session is still open
  "amount-mismatch", // paid, but for another amount than the acknowledged total
  "refund-fails", // paid, and every refund call fails
] as const;
export type PaymentScenario = (typeof PAYMENT_SCENARIOS)[number];

/** Reserved offer ids `nd-fixture-offer-pay-<scenario>` pick the scenario. Any other offer is `paid`. */
export const FIXTURE_PAY_OFFER_PREFIX = "nd-fixture-offer-pay-";

export function scenarioOfHint(hint: string | undefined): PaymentScenario {
  if (hint === undefined || !hint.startsWith(FIXTURE_PAY_OFFER_PREFIX)) return "paid";
  const name = hint.slice(FIXTURE_PAY_OFFER_PREFIX.length);
  return (PAYMENT_SCENARIOS as readonly string[]).includes(name) ? (name as PaymentScenario) : "paid";
}

export const FIXTURE_CHECKOUT_BASE = "https://checkout.stripe.com/c/pay/";
const SESSION_PREFIX = "cs_test_fx";
const CHARGE_PREFIX = "pi_test_fx";

export interface FixtureGatewayOptions {
  /** A scenario for every session, or a function of the create input. Defaults to the offer id in `scenarioHint`. */
  scenario?: PaymentScenario | ((input: CreateSessionInput) => PaymentScenario);
}

interface Parsed {
  scenario: PaymentScenario;
  total: Money;
  stayId: string;
  tail: string;
}

const STAY_HEX = /^[0-9a-f]{32}$/;

function tailOf(scenario: PaymentScenario, total: Money, stayId: string): string {
  const index = PAYMENT_SCENARIOS.indexOf(scenario);
  return `${index}_${total.currency.toLowerCase()}_${total.amount}_${stayId.replace(/-/g, "")}`;
}

function parse(id: string, prefix: string): Parsed {
  const bad = (): never => {
    throw new PaymentGatewayError({ kind: "http", status: 404 });
  };
  if (!id.startsWith(`${prefix}_`)) return bad();
  const [index, currency, amount, hex, ...rest] = id.slice(prefix.length + 1).split("_");
  const scenario = PAYMENT_SCENARIOS[Number(index)];
  if (rest.length > 0 || scenario === undefined || !/^[a-z]{3}$/.test(currency ?? "") || !/^[0-9]{1,15}$/.test(amount ?? "")) return bad();
  if (hex === undefined || !STAY_HEX.test(hex) || currency === undefined || amount === undefined) return bad();
  const stayId = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  return { scenario, total: { amount: Number(amount), currency: currency.toUpperCase() }, stayId, tail: id.slice(prefix.length + 1) };
}

// A short deterministic reference for a refund, so the same idempotency key gives the same refund id.
function fnv(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

export function createFixtureGateway(options: FixtureGatewayOptions = {}): PaymentGateway {
  const pick = (input: CreateSessionInput): PaymentScenario => {
    const s = options.scenario;
    if (typeof s === "function") return s(input);
    return s ?? scenarioOfHint(input.scenarioHint);
  };

  function sessionOf(id: string, parsed: Parsed): CheckoutSession {
    const { scenario, total, stayId, tail } = parsed;
    const base = { id, clientReference: stayId } as const;
    const charged: Money = scenario === "amount-mismatch" ? { amount: total.amount + 1, currency: total.currency } : total;
    switch (scenario) {
      case "expired":
        return { ...base, url: null, status: "expired", paymentStatus: "unpaid", total, paymentRef: null };
      case "cancelled":
        return { ...base, url: `${FIXTURE_CHECKOUT_BASE}${id}`, status: "open", paymentStatus: "unpaid", total, paymentRef: null };
      case "unpaid":
        return { ...base, url: null, status: "complete", paymentStatus: "unpaid", total, paymentRef: null };
      default:
        return { ...base, url: null, status: "complete", paymentStatus: "paid", total: charged, paymentRef: `${CHARGE_PREFIX}_${tail}` };
    }
  }

  return {
    async createCheckoutSession(input) {
      // The same refusals as the Stripe gateway, so a fixture run cannot accept an amount the provider would not.
      toProviderAmount(input.total.amount, input.total.currency);
      const scenario = pick(input);
      const id = `${SESSION_PREFIX}_${tailOf(scenario, input.total, input.stayId)}`;
      return {
        id,
        url: `${FIXTURE_CHECKOUT_BASE}${id}`,
        status: "open",
        paymentStatus: "unpaid",
        total: { amount: input.total.amount, currency: input.total.currency.toUpperCase() },
        paymentRef: null,
        clientReference: input.stayId,
      };
    },

    async retrieveSession(id) {
      return sessionOf(id, parse(id, SESSION_PREFIX));
    },

    async expireSession(id) {
      const { scenario } = parse(id, SESSION_PREFIX);
      // Only an open session can be expired: the guest came back without paying.
      if (scenario !== "cancelled") throw new PaymentGatewayError({ kind: "http", status: 400 });
    },

    async refund(input: RefundInput) {
      const { scenario } = parse(input.paymentRef, CHARGE_PREFIX);
      if (scenario === "refund-fails") throw new PaymentGatewayError({ kind: "http", status: 500 });
      return { id: `re_test_fx_${fnv(input.idempotencyKey)}` };
    },
  };
}
