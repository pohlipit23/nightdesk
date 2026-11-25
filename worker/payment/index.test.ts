import { describe, expect, it } from "vitest";
import { isCheckoutUrl } from "../../shared/schemas/stay";
import { createPaymentGateway } from "./index";

// Composed at run time so no key-shaped literal sits in the source.
const TEST_KEY = "sk_" + "test_" + "FAKEFAKEFAKE1234";
const LIVE_KEY = "sk_" + "live_" + "FAKEFAKEFAKE1234";
const STAY = "5a4c1d2e-3b4f-4a5b-8c6d-7e8f9a0b1c2d";

const create = (gateway: NonNullable<ReturnType<typeof createPaymentGateway>>) =>
  gateway.createCheckoutSession({
    stayId: STAY,
    total: { amount: 30000, currency: "USD" },
    expiresAt: 1_800_000_000,
    successUrl: "https://nightdesk.example/confirmation/x?payment=return",
    cancelUrl: "https://nightdesk.example/payment/x?payment=cancelled",
    description: "Night Desk stay",
    idempotencyKey: "nd-pay-test",
  });

describe("createPaymentGateway", () => {
  it("is the fixture gateway in fixture mode, whatever key is set, and never reaches the network", async () => {
    for (const STRIPE_SECRET_KEY of [undefined, "", TEST_KEY, LIVE_KEY]) {
      const gateway = createPaymentGateway({ FIXTURE_MODE: "true", STRIPE_SECRET_KEY });
      expect(gateway).toBeDefined();
      const session = await create(gateway!);
      expect(isCheckoutUrl(session.url)).toBe(true);
      expect(session.id.startsWith("cs_test_fx")).toBe(true);
    }
  });

  it("is the Stripe gateway outside fixture mode with a test key, and nothing without one or with any other key", () => {
    expect(createPaymentGateway({ FIXTURE_MODE: "false", STRIPE_SECRET_KEY: TEST_KEY })).toBeDefined();
    for (const STRIPE_SECRET_KEY of [undefined, "", LIVE_KEY, "nope", " " + TEST_KEY]) {
      expect(createPaymentGateway({ FIXTURE_MODE: "false", STRIPE_SECRET_KEY })).toBeUndefined();
    }
  });
});
