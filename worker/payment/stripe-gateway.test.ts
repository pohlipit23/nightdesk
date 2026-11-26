import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { currencyExponent } from "../../shared/currency";
import { PaymentGatewayError, type CreateSessionInput } from "./gateway";
import { STRIPE_API_BASE, createStripeGateway } from "./stripe-gateway";

// Composed at run time so no key-shaped literal sits in the source.
const KEY = "sk_" + "test_" + "FAKEFAKEFAKE1234";
const STAY = "5a4c1d2e-3b4f-4a5b-8c6d-7e8f9a0b1c2d";
const SESSION_ID = "cs_test_" + "a1b2C3d4E5f6G7h8";
const SECRET_TEXT = "Your card was declined with a very specific reason";

interface Seen {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: URLSearchParams | undefined;
}

function recorder(reply: (seen: Seen) => Response | Promise<Response>) {
  const calls: Seen[] = [];
  const fetch = async (url: string, init: RequestInit): Promise<Response> => {
    const seen: Seen = {
      url,
      method: String(init.method),
      headers: init.headers as Record<string, string>,
      body: typeof init.body === "string" ? new URLSearchParams(init.body) : undefined,
    };
    calls.push(seen);
    return reply(seen);
  };
  return { calls, fetch };
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const session = (over: Record<string, unknown> = {}) => ({
  id: SESSION_ID,
  object: "checkout.session",
  url: "https://checkout.stripe.com/c/pay/" + SESSION_ID,
  status: "open",
  payment_status: "unpaid",
  amount_total: 30000,
  currency: "usd",
  payment_intent: null,
  client_reference_id: STAY,
  livemode: false,
  ...over,
});

const input = (over: Partial<CreateSessionInput> = {}): CreateSessionInput => ({
  stayId: STAY,
  total: { amount: 30000, currency: "USD" },
  expiresAt: 1_800_001_860,
  successUrl: "https://nightdesk.example/confirmation/" + STAY + "?payment=return",
  cancelUrl: "https://nightdesk.example/payment/" + STAY + "?payment=cancelled",
  description: "Night Desk stay",
  idempotencyKey: "nd-pay-key-1",
  ...over,
});

async function failureOf(work: Promise<unknown>) {
  try {
    await work;
  } catch (e) {
    if (e instanceof PaymentGatewayError) return e;
    throw e;
  }
  return undefined;
}

describe("Stripe gateway", () => {
  it("refuses to be built with a key that is not a test key", () => {
    for (const secretKey of ["sk_" + "live_" + "FAKEFAKEFAKE1234", "rk_" + "live_" + "FAKEFAKEFAKE1234", "", "nope"]) {
      expect(() => createStripeGateway({ secretKey, fetch: recorder(() => json({})).fetch })).toThrow(PaymentGatewayError);
    }
    expect(() => createStripeGateway({ secretKey: "rk_" + "test_" + "FAKEFAKEFAKE1234", fetch: recorder(() => json({})).fetch })).not.toThrow();
  });

  it("creates a hosted payment session with a form body, a bearer key and an idempotency key", async () => {
    const r = recorder(() => json(session()));
    const created = await createStripeGateway({ secretKey: KEY, fetch: r.fetch }).createCheckoutSession(input());
    const call = r.calls[0];
    expect(call?.url).toBe(`${STRIPE_API_BASE}/checkout/sessions`);
    expect(call?.method).toBe("POST");
    expect(call?.headers).toMatchObject({ Authorization: `Bearer ${KEY}`, "Content-Type": "application/x-www-form-urlencoded", "Idempotency-Key": "nd-pay-key-1" });
    const form = Object.fromEntries(call?.body ?? []);
    expect(form).toEqual({
      mode: "payment",
      client_reference_id: STAY,
      success_url: "https://nightdesk.example/confirmation/" + STAY + "?payment=return",
      cancel_url: "https://nightdesk.example/payment/" + STAY + "?payment=cancelled",
      expires_at: "1800001860",
      "allowed_payment_method_types[0]": "card",
      "line_items[0][quantity]": "1",
      "line_items[0][price_data][currency]": "usd",
      "line_items[0][price_data][unit_amount]": "30000",
      "line_items[0][price_data][product_data][name]": "Night Desk stay",
    });
    expect(created).toEqual({
      id: SESSION_ID,
      url: "https://checkout.stripe.com/c/pay/" + SESSION_ID,
      status: "open",
      paymentStatus: "unpaid",
      total: { amount: 30000, currency: "USD" },
      paymentRef: null,
      clientReference: STAY,
    });
  });

  it("sends the amount in the provider's form for zero-decimal and special currencies", async () => {
    const r = recorder(() => json(session({ currency: "jpy", amount_total: 5000 })));
    const gateway = createStripeGateway({ secretKey: KEY, fetch: r.fetch });
    await gateway.createCheckoutSession(input({ total: { amount: 5000, currency: "JPY" } }));
    expect(r.calls[0]?.body?.get("line_items[0][price_data][unit_amount]")).toBe("5000");
    expect(r.calls[0]?.body?.get("line_items[0][price_data][currency]")).toBe("jpy");
    const isk = recorder(() => json(session({ currency: "isk", amount_total: 500 })));
    const read = await createStripeGateway({ secretKey: KEY, fetch: isk.fetch }).createCheckoutSession(input({ total: { amount: 5, currency: "ISK" } }));
    expect(isk.calls[0]?.body?.get("line_items[0][price_data][unit_amount]")).toBe("500");
    expect(read.total).toEqual({ amount: 5, currency: "ISK" });
  });

  it("refuses to create a session for another stay than the one asked for", async () => {
    const r = recorder(() => json(session({ client_reference_id: "someone-else" })));
    const e = await failureOf(createStripeGateway({ secretKey: KEY, fetch: r.fetch }).createCheckoutSession(input()));
    expect(e?.failure).toEqual({ kind: "contract" });
  });

  it("reads a paid session: status, payment status, total in stay minor units and the charge reference", async () => {
    const r = recorder(() => json(session({ status: "complete", payment_status: "paid", payment_intent: "pi_test_abc123", url: null })));
    const read = await createStripeGateway({ secretKey: KEY, fetch: r.fetch }).retrieveSession(SESSION_ID);
    expect(r.calls[0]).toMatchObject({ url: `${STRIPE_API_BASE}/checkout/sessions/${SESSION_ID}`, method: "GET", body: undefined });
    expect(r.calls[0]?.headers).not.toHaveProperty("Idempotency-Key");
    expect(read).toMatchObject({ status: "complete", paymentStatus: "paid", paymentRef: "pi_test_abc123", url: null, total: { amount: 30000, currency: "USD" } });
  });

  it("reads a total it cannot express in stay minor units as no total", async () => {
    const r = recorder(() => json(session({ currency: "isk", amount_total: 550 })));
    expect((await createStripeGateway({ secretKey: KEY, fetch: r.fetch }).retrieveSession(SESSION_ID)).total).toBeNull();
  });

  it("never puts an id that is not a session id into a path", async () => {
    const r = recorder(() => json(session()));
    const gateway = createStripeGateway({ secretKey: KEY, fetch: r.fetch });
    expect((await failureOf(gateway.retrieveSession("../refunds")))?.failure).toEqual({ kind: "config" });
    expect((await failureOf(gateway.expireSession("cs_live_" + "abc")))?.failure).toEqual({ kind: "config" });
    expect(r.calls).toHaveLength(0);
  });

  it("expires a session with a POST under its own idempotency key", async () => {
    const r = recorder(() => json(session({ status: "expired" })));
    await createStripeGateway({ secretKey: KEY, fetch: r.fetch }).expireSession(SESSION_ID);
    expect(r.calls[0]).toMatchObject({ url: `${STRIPE_API_BASE}/checkout/sessions/${SESSION_ID}/expire`, method: "POST" });
    expect(r.calls[0]?.headers["Idempotency-Key"]).toBeTruthy();
  });

  it("refunds by payment intent under the given idempotency key, and reads a failed refund as a failure", async () => {
    const ok = recorder(() => json({ id: "re_test_abc", status: "succeeded" }));
    expect(await createStripeGateway({ secretKey: KEY, fetch: ok.fetch }).refund({ paymentRef: "pi_test_abc123", idempotencyKey: "nd-refund-1" })).toEqual({ id: "re_test_abc" });
    expect(ok.calls[0]).toMatchObject({ url: `${STRIPE_API_BASE}/refunds`, method: "POST" });
    expect(Object.fromEntries(ok.calls[0]?.body ?? [])).toEqual({ payment_intent: "pi_test_abc123" });
    expect(ok.calls[0]?.headers["Idempotency-Key"]).toBe("nd-refund-1");

    const failed = recorder(() => json({ id: "re_test_abc", status: "failed" }));
    const e = await failureOf(createStripeGateway({ secretKey: KEY, fetch: failed.fetch }).refund({ paymentRef: "pi_test_abc123", idempotencyKey: "nd-refund-1" }));
    expect(e?.failure).toEqual({ kind: "contract" });
  });

  it("reports an HTTP failure by status only: no body text, no key reaches the error", async () => {
    const r = recorder(() => json({ error: { message: SECRET_TEXT, type: "card_error" } }, 402));
    const e = await failureOf(createStripeGateway({ secretKey: KEY, fetch: r.fetch }).createCheckoutSession(input()));
    expect(e?.failure).toEqual({ kind: "http", status: 402 });
    const shown = JSON.stringify({ message: e?.message, failure: e?.failure, stack: undefined });
    expect(shown).not.toContain(SECRET_TEXT);
    expect(shown).not.toContain(KEY);
  });

  it("reads a reply that is not a session as a contract failure, without echoing it", async () => {
    for (const reply of [() => new Response("not json", { status: 200 }), () => json({ id: SESSION_ID, status: "weird", payment_status: "paid" }), () => json({ object: "list" })]) {
      const e = await failureOf(createStripeGateway({ secretKey: KEY, fetch: recorder(reply).fetch }).retrieveSession(SESSION_ID));
      expect(e?.failure).toEqual({ kind: "contract" });
    }
  });

  it("times out a call that never answers, and never retries a POST", async () => {
    const r = recorder(() => new Promise<Response>(() => undefined));
    const e = await failureOf(createStripeGateway({ secretKey: KEY, fetch: r.fetch, timeoutMs: 5 }).createCheckoutSession(input()));
    expect(e?.failure).toEqual({ kind: "timeout" });
    expect(r.calls).toHaveLength(1);
  });

  it("reports a network error as such", async () => {
    const fetch = async (): Promise<Response> => {
      throw new TypeError(`connect failed for ${KEY}`);
    };
    const e = await failureOf(createStripeGateway({ secretKey: KEY, fetch }).retrieveSession(SESSION_ID));
    expect(e?.failure).toEqual({ kind: "network" });
    expect(e?.message).not.toContain(KEY);
  });
});

describe("properties", () => {
  // The provider's own rule, written from https://docs.stripe.com/currencies and not from amount.ts: a charge in a
  // currency is `unit_amount` smallest units of the exponent the provider uses for it. That exponent is the stay's, except
  // that ISK and UGX are zero-decimal currencies the API takes in the two-decimal form (and a three-decimal amount must
  // end in 0). The amount charged is the same value as the acknowledged total when unit_amount / 10^providerExponent
  // equals amount / 10^stayExponent, compared here without division.
  const providerExponent = (code: string) => (code === "ISK" || code === "UGX" ? 2 : currencyExponent(code));
  const chargesSameValue = (unit: number, amount: number, code: string) => {
    const stay = currencyExponent(code);
    const provider = providerExponent(code);
    return BigInt(unit) * 10n ** BigInt(stay) === BigInt(amount) * 10n ** BigInt(provider);
  };

  // A session as the provider reads it back: the form the gateway sent, echoed.
  const echoed = (seen: Seen) =>
    json(
      session({
        client_reference_id: seen.body?.get("client_reference_id"),
        currency: seen.body?.get("line_items[0][price_data][currency]"),
        amount_total: Number(seen.body?.get("line_items[0][price_data][unit_amount]")),
      }),
    );
  const currencies = fc.constantFrom("USD", "EUR", "GBP", "CAD", "AUD", "SGD", "JPY", "KRW", "VND", "ISK", "UGX", "KWD", "BHD", "JOD", "OMR");
  const amounts = fc.oneof(fc.integer({ min: 1, max: 10_000_000 }), fc.integer({ min: 1, max: Number.MAX_SAFE_INTEGER }));

  // Feature: payment, Property 7: The Stripe session amount in minor units equals the acknowledged total
  // Validates: Requirements R08.5
  it("asks Stripe for exactly the acknowledged total, and reads exactly that total back, for any amount and currency", async () => {
    await fc.assert(
      fc.asyncProperty(currencies, amounts, fc.boolean(), async (code, raw, lowerCase) => {
        const amount = currencyExponent(code) === 3 ? Math.floor(raw / 10) * 10 || 10 : raw;
        const r = recorder(echoed);
        const calls = r.calls;
        const currency = lowerCase ? code.toLowerCase() : code;
        const gateway = createStripeGateway({ secretKey: KEY, fetch: r.fetch });
        const attempt = await gateway.createCheckoutSession(input({ total: { amount, currency } })).then(
          (created) => ({ created }),
          (e: unknown) => ({ refused: e instanceof PaymentGatewayError ? e.failure.kind : "other" }),
        );
        // Zero-decimal and ISK/UGX amounts that overflow once scaled are refused, never charged at another value.
        if ("refused" in attempt) {
          expect(attempt.refused).toBe("unsupported_amount");
          expect(code === "ISK" || code === "UGX").toBe(true);
          expect(Number.isSafeInteger(amount * 100)).toBe(false);
          expect(calls).toHaveLength(0);
          return;
        }
        const unit = Number(calls[0]?.body?.get("line_items[0][price_data][unit_amount]"));
        expect(chargesSameValue(unit, amount, code)).toBe(true);
        expect(calls[0]?.body?.get("line_items[0][price_data][currency]")).toBe(code.toLowerCase());
        // What the gateway reports as the session's total is the acknowledged total, in the stay's minor units.
        expect(attempt.created.total).toEqual({ amount, currency: code });
      }),
      { numRuns: 300 },
    );
  });

  // Feature: payment, Property 7: The Stripe session amount in minor units equals the acknowledged total
  // Validates: Requirements R08.5
  it("refuses, before any call, a total the provider would have to round or cannot express, in any currency", async () => {
    const bad = fc.oneof(
      fc.tuple(fc.constantFrom("KWD", "BHD", "JOD", "OMR", "IQD"), fc.integer({ min: 1, max: 1_000_000 }).filter((n) => n % 10 !== 0)),
      fc.tuple(currencies, fc.oneof(fc.constant(0), fc.integer({ min: -1_000_000, max: -1 }), fc.double({ min: 0.01, max: 1e6, noNaN: true }).filter((n) => !Number.isInteger(n)), fc.constant(Number.NaN))),
    );
    await fc.assert(
      fc.asyncProperty(bad, async ([code, amount]) => {
        const r = recorder(echoed);
        const gateway = createStripeGateway({ secretKey: KEY, fetch: r.fetch });
        const e = await failureOf(gateway.createCheckoutSession(input({ total: { amount, currency: code } })));
        expect(e?.failure).toEqual({ kind: "unsupported_amount" });
        expect(r.calls).toHaveLength(0);
      }),
      { numRuns: 200 },
    );
  });
});
