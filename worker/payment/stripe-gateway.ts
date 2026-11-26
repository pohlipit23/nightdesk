// The Stripe gateway over `fetch` (R08.5). Field names and paths follow the Stripe API reference:
//   POST /v1/checkout/sessions            mode=payment, line_items[0][price_data][currency|unit_amount|product_data][name],
//                                         client_reference_id, expires_at (30 min to 24 h ahead), success_url, cancel_url
//   GET  /v1/checkout/sessions/{id}       status (open|complete|expired), payment_status (paid|unpaid|no_payment_required),
//                                         amount_total, currency, payment_intent, client_reference_id, url
//   POST /v1/checkout/sessions/{id}/expire
//   POST /v1/refunds                      payment_intent
// Bodies are form-encoded, the key is a bearer token, every POST carries an Idempotency-Key and none is retried here.
// A failure carries its kind and HTTP status only: Stripe's text, bodies and the key never leave this file.
import { z } from "zod";
import { fromProviderAmount, toProviderAmount } from "./amount";
import { PaymentGatewayError, type CheckoutSession, type CreateSessionInput, type PaymentGateway, type RefundInput } from "./gateway";
import { isStripeTestKey } from "./key";

export const STRIPE_API_BASE = "https://api.stripe.com/v1";
export const STRIPE_TIMEOUT_MS = 15_000;

export interface StripeGatewayOptions {
  secretKey: string;
  fetch: (input: string, init: RequestInit) => Promise<Response>;
  timeoutMs?: number;
}

const SESSION_ID = /^cs_test_[A-Za-z0-9_]{1,200}$/;
const IDEMPOTENCY_KEY_MAX = 255;

// Only what Night Desk reads. Anything else in the reply is ignored, a missing or odd value is a contract failure.
const StripeSessionSchema = z.object({
  id: z.string().regex(SESSION_ID),
  url: z.string().nullable().optional(),
  status: z.enum(["open", "complete", "expired"]),
  payment_status: z.enum(["paid", "unpaid", "no_payment_required"]),
  amount_total: z.number().int().nullable().optional(),
  currency: z.string().regex(/^[A-Za-z]{3}$/).nullable().optional(),
  payment_intent: z.string().min(1).max(255).nullable().optional(),
  client_reference_id: z.string().max(255).nullable().optional(),
});

const StripeRefundSchema = z.object({
  id: z.string().min(1).max(255),
  status: z.string().nullable().optional(),
});

function contract(): never {
  throw new PaymentGatewayError({ kind: "contract" });
}

export function createStripeGateway(options: StripeGatewayOptions): PaymentGateway {
  // The caller checks the key too; this keeps a live key from ever being put in a header.
  if (!isStripeTestKey(options.secretKey)) throw new PaymentGatewayError({ kind: "config" });
  const timeoutMs = options.timeoutMs ?? STRIPE_TIMEOUT_MS;

  async function call(method: "GET" | "POST", path: string, body?: URLSearchParams, idempotencyKey?: string): Promise<unknown> {
    if (idempotencyKey !== undefined && (idempotencyKey.length === 0 || idempotencyKey.length > IDEMPOTENCY_KEY_MAX)) {
      throw new PaymentGatewayError({ kind: "config" });
    }
    const headers: Record<string, string> = { Authorization: `Bearer ${options.secretKey}`, Accept: "application/json" };
    if (body !== undefined) headers["Content-Type"] = "application/x-www-form-urlencoded";
    if (idempotencyKey !== undefined) headers["Idempotency-Key"] = idempotencyKey;

    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timedOut = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new PaymentGatewayError({ kind: "timeout" }));
      }, timeoutMs);
    });
    // A call that fails after the timeout has already been read as a timeout.
    const request = options.fetch(`${STRIPE_API_BASE}${path}`, {
      method,
      headers,
      ...(body === undefined ? {} : { body: body.toString() }),
      signal: controller.signal,
    });
    request.catch(() => undefined);
    let res: Response;
    try {
      res = await Promise.race([request, timedOut]);
    } catch (e) {
      if (e instanceof PaymentGatewayError) throw e;
      throw new PaymentGatewayError({ kind: controller.signal.aborted ? "timeout" : "network" });
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
    if (!res.ok) {
      await res.body?.cancel().catch(() => undefined);
      throw new PaymentGatewayError({ kind: "http", status: res.status });
    }
    try {
      return (await res.json()) as unknown;
    } catch {
      return contract();
    }
  }

  function toSession(raw: unknown): CheckoutSession {
    const parsed = StripeSessionSchema.safeParse(raw);
    if (!parsed.success) return contract();
    const s = parsed.data;
    const currency = s.currency ?? null;
    const minor = s.amount_total === null || s.amount_total === undefined || currency === null ? undefined : fromProviderAmount(s.amount_total, currency);
    return {
      id: s.id,
      url: s.url ?? null,
      status: s.status,
      paymentStatus: s.payment_status,
      // A total that cannot be read in stay minor units is no total: it can never equal the acknowledged one.
      total: minor === undefined || currency === null ? null : { amount: minor, currency: currency.toUpperCase() },
      paymentRef: s.payment_intent ?? null,
      clientReference: s.client_reference_id ?? null,
    };
  }

  function sessionPath(id: string): string {
    if (!SESSION_ID.test(id)) throw new PaymentGatewayError({ kind: "config" });
    return `/checkout/sessions/${id}`;
  }

  return {
    async createCheckoutSession(input: CreateSessionInput) {
      const total = input.total;
      const form = new URLSearchParams();
      form.set("mode", "payment");
      form.set("client_reference_id", input.stayId);
      form.set("success_url", input.successUrl);
      form.set("cancel_url", input.cancelUrl);
      form.set("expires_at", String(input.expiresAt));
      // Card only: a delayed payment method would end `complete` and `unpaid` with no webhook to hear its outcome.
      // `payment_method_types` was removed from this call in API version 2026-09-30 (a 400 now); `allowed_payment_method_types`
      // filters the dashboard defaults instead. https://docs.stripe.com/changelog/endive/2026-09-30/remove-payment-method-types-checkout-sessions
      form.set("allowed_payment_method_types[0]", "card");
      form.set("line_items[0][quantity]", "1");
      form.set("line_items[0][price_data][currency]", total.currency.toLowerCase());
      form.set("line_items[0][price_data][unit_amount]", String(toProviderAmount(total.amount, total.currency)));
      form.set("line_items[0][price_data][product_data][name]", input.description);
      const session = toSession(await call("POST", "/checkout/sessions", form, input.idempotencyKey));
      // A session for another stay is never handed to this one.
      if (session.clientReference !== input.stayId) return contract();
      return session;
    },

    async retrieveSession(id) {
      return toSession(await call("GET", sessionPath(id)));
    },

    async expireSession(id) {
      await call("POST", `${sessionPath(id)}/expire`, new URLSearchParams(), `nd-expire-${id}`);
    },

    async refund(input: RefundInput) {
      const form = new URLSearchParams();
      form.set("payment_intent", input.paymentRef);
      const parsed = StripeRefundSchema.safeParse(await call("POST", "/refunds", form, input.idempotencyKey));
      if (!parsed.success) return contract();
      // A refund that failed or was cancelled returned no money.
      if (parsed.data.status === "failed" || parsed.data.status === "canceled") return contract();
      return { id: parsed.data.id };
    },
  };
}
