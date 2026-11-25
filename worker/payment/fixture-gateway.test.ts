import { describe, expect, it } from "vitest";
import { isCheckoutUrl } from "../../shared/schemas/stay";
import { PaymentGatewayError, type CreateSessionInput } from "./gateway";
import { FIXTURE_PAY_OFFER_PREFIX, PAYMENT_SCENARIOS, createFixtureGateway, scenarioOfHint, type PaymentScenario } from "./fixture-gateway";

const STAY = "5a4c1d2e-3b4f-4a5b-8c6d-7e8f9a0b1c2d";
const input = (over: Partial<CreateSessionInput> = {}): CreateSessionInput => ({
  stayId: STAY,
  total: { amount: 30000, currency: "USD" },
  expiresAt: 1_800_000_000,
  successUrl: "https://nightdesk.example/confirmation/x?payment=return",
  cancelUrl: "https://nightdesk.example/payment/x?payment=cancelled",
  description: "Night Desk stay",
  idempotencyKey: "nd-pay-test",
  ...over,
});

const failureOf = async (work: Promise<unknown>) => {
  try {
    await work;
  } catch (e) {
    if (e instanceof PaymentGatewayError) return e.failure;
  }
  return undefined;
};

describe("fixture gateway", () => {
  it("creates an open, unpaid session on the allowed checkout origin for the stay and the total", async () => {
    const gateway = createFixtureGateway();
    const session = await gateway.createCheckoutSession(input());
    expect(session).toMatchObject({ status: "open", paymentStatus: "unpaid", total: { amount: 30000, currency: "USD" }, paymentRef: null, clientReference: STAY });
    expect(isCheckoutUrl(session.url)).toBe(true);
  });

  it("is deterministic: the same input gives the same session, and a read gives back what was created", async () => {
    const gateway = createFixtureGateway();
    const a = await gateway.createCheckoutSession(input());
    const b = await createFixtureGateway().createCheckoutSession(input());
    expect(a).toEqual(b);
    const read = await gateway.retrieveSession(a.id);
    expect(read).toMatchObject({ id: a.id, clientReference: STAY, status: "complete", paymentStatus: "paid", total: { amount: 30000, currency: "USD" } });
    expect(read.paymentRef).not.toBeNull();
  });

  const reads: Record<PaymentScenario, object> = {
    paid: { status: "complete", paymentStatus: "paid", total: { amount: 30000, currency: "USD" } },
    unpaid: { status: "complete", paymentStatus: "unpaid", paymentRef: null },
    expired: { status: "expired", paymentStatus: "unpaid", url: null, paymentRef: null },
    cancelled: { status: "open", paymentStatus: "unpaid", paymentRef: null },
    "amount-mismatch": { status: "complete", paymentStatus: "paid", total: { amount: 30001, currency: "USD" } },
    "refund-fails": { status: "complete", paymentStatus: "paid", total: { amount: 30000, currency: "USD" } },
  };
  it.each(PAYMENT_SCENARIOS)("scenario %s reads as the provider would", async (scenario) => {
    const gateway = createFixtureGateway({ scenario });
    const created = await gateway.createCheckoutSession(input());
    expect(await gateway.retrieveSession(created.id)).toMatchObject(reads[scenario]);
  });

  it("picks the scenario from a reserved offer id and reads any other offer as paid", async () => {
    expect(scenarioOfHint(`${FIXTURE_PAY_OFFER_PREFIX}expired`)).toBe("expired");
    expect(scenarioOfHint(`${FIXTURE_PAY_OFFER_PREFIX}nonsense`)).toBe("paid");
    expect(scenarioOfHint("nd-trials-offer-1")).toBe("paid");
    expect(scenarioOfHint(undefined)).toBe("paid");
    const gateway = createFixtureGateway();
    const created = await gateway.createCheckoutSession(input({ scenarioHint: `${FIXTURE_PAY_OFFER_PREFIX}cancelled` }));
    expect((await gateway.retrieveSession(created.id)).status).toBe("open");
  });

  it("expires only an open session, as the provider does", async () => {
    const open = await createFixtureGateway({ scenario: "cancelled" }).createCheckoutSession(input());
    await expect(createFixtureGateway().expireSession(open.id)).resolves.toBeUndefined();
    const paid = await createFixtureGateway({ scenario: "paid" }).createCheckoutSession(input());
    expect(await failureOf(createFixtureGateway().expireSession(paid.id))).toEqual({ kind: "http", status: 400 });
  });

  it("refunds a charge, gives the same refund for the same key, and fails every refund in refund-fails", async () => {
    const gateway = createFixtureGateway();
    const created = await gateway.createCheckoutSession(input());
    const paymentRef = (await gateway.retrieveSession(created.id)).paymentRef ?? "";
    const first = await gateway.refund({ paymentRef, idempotencyKey: "k1" });
    expect(await gateway.refund({ paymentRef, idempotencyKey: "k1" })).toEqual(first);
    expect(first.id).not.toEqual((await gateway.refund({ paymentRef, idempotencyKey: "k2" })).id);

    const failing = createFixtureGateway({ scenario: "refund-fails" });
    const bad = await failing.createCheckoutSession(input());
    const ref = (await failing.retrieveSession(bad.id)).paymentRef ?? "";
    expect(await failureOf(failing.refund({ paymentRef: ref, idempotencyKey: "k1" }))).toEqual({ kind: "http", status: 500 });
  });

  it("answers 404 for an id it did not issue, and refuses an amount the provider would not take", async () => {
    const gateway = createFixtureGateway();
    expect(await failureOf(gateway.retrieveSession("cs_test_other"))).toEqual({ kind: "http", status: 404 });
    expect(await failureOf(gateway.refund({ paymentRef: "pi_other", idempotencyKey: "k" }))).toEqual({ kind: "http", status: 404 });
    expect(await failureOf(gateway.createCheckoutSession(input({ total: { amount: 0, currency: "USD" } })))).toEqual({ kind: "unsupported_amount" });
  });
});
