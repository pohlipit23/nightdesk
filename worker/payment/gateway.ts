// The seam between the stay service and a card provider (spec 08, R08.5). Only worker/payment/ knows a provider's
// paths, headers and field names; the service sees these plain shapes. Card data never appears in any of them.
import type { Money } from "../../shared/schemas/search";

export type SessionStatus = "open" | "complete" | "expired";
export type SessionPaymentStatus = "paid" | "unpaid" | "no_payment_required";

/** A hosted checkout session as the service needs it. `total` is in this app's minor units, like every stay amount. */
export interface CheckoutSession {
  id: string;
  /** Where the guest pays. Null once the session is no longer open. */
  url: string | null;
  status: SessionStatus;
  paymentStatus: SessionPaymentStatus;
  total: Money | null;
  /** The provider's reference to the charge. Null until the guest has paid. */
  paymentRef: string | null;
  /** The stay id the session was created for. */
  clientReference: string | null;
}

export interface CreateSessionInput {
  stayId: string;
  /** The acknowledged total. */
  total: Money;
  /** Epoch seconds. The service computes it from its own clock. */
  expiresAt: number;
  successUrl: string;
  cancelUrl: string;
  /** What the guest sees on the hosted page. Never guest details. */
  description: string;
  idempotencyKey: string;
  /** Read by the fixture gateway to pick a scenario; the Stripe gateway ignores it. Never sent to a provider. */
  scenarioHint?: string;
}

export interface RefundInput {
  paymentRef: string;
  idempotencyKey: string;
}

export interface PaymentGateway {
  createCheckoutSession(input: CreateSessionInput): Promise<CheckoutSession>;
  retrieveSession(id: string): Promise<CheckoutSession>;
  /** Ends an open session so it can no longer be paid. Rejects when the session is not open. */
  expireSession(id: string): Promise<void>;
  /** Refunds the whole charge. Calling it again with the same key gives the same answer. */
  refund(input: RefundInput): Promise<{ id: string }>;
}

/** The ways a gateway call ends badly. A provider's own text, body and key never travel with it. */
export type GatewayFailure =
  | { kind: "timeout" }
  | { kind: "network" }
  | { kind: "http"; status: number }
  | { kind: "contract" }
  | { kind: "config" }
  | { kind: "unsupported_amount" };

export class PaymentGatewayError extends Error {
  readonly failure: GatewayFailure;
  constructor(failure: GatewayFailure) {
    super(`payment gateway failure: ${failure.kind}`);
    this.name = "PaymentGatewayError";
    this.failure = failure;
  }
}

export function gatewayFailureOf(e: unknown): GatewayFailure {
  return e instanceof PaymentGatewayError ? e.failure : { kind: "config" };
}
