import { describe, expect, it } from "vitest";
import { configProblems, paymentProviderOf } from "./config";

// Shapes are composed at run time so no key-shaped literal sits in the source.
const TEST_KEY = "sk_" + "test_" + "a1B2c3D4e5F6g7H8i9J0";
const LIVE_KEY = "sk_" + "live_" + "a1B2c3D4e5F6g7H8i9J0";

const good = {
  FIXTURE_MODE: "false",
  PARTNER_API_BASE_URL: "https://partner.example.test/v1",
  PARTNER_API_KEY: "k",
  SESSION_SECRET: "s".repeat(32),
};

describe("configProblems", () => {
  it("is empty for a complete live config", () => {
    expect(configProblems(good)).toEqual([]);
  });

  it("flags an empty or non-https base URL and a missing key in live mode", () => {
    expect(configProblems({ ...good, PARTNER_API_BASE_URL: "" })).toEqual(["partner_base_url"]);
    expect(configProblems({ ...good, PARTNER_API_BASE_URL: "http://partner.example.test" })).toEqual(["partner_base_url"]);
    expect(configProblems({ ...good, PARTNER_API_KEY: "" })).toEqual(["partner_key"]);
  });

  it("needs no partner settings in fixture mode", () => {
    expect(configProblems({ ...good, FIXTURE_MODE: "true", PARTNER_API_BASE_URL: "", PARTNER_API_KEY: "" })).toEqual([]);
  });

  it("flags a session secret shorter than 32 characters", () => {
    expect(configProblems({ ...good, SESSION_SECRET: "short" })).toEqual(["session_secret"]);
  });

  it("accepts the three payment providers and an absent or empty setting", () => {
    // stripe-test also needs a Stripe test key outside fixture mode; see the Stripe key tests below.
    for (const PAYMENT_PROVIDER of ["none", "test-balance", "", undefined]) {
      expect(configProblems(PAYMENT_PROVIDER === undefined ? good : { ...good, PAYMENT_PROVIDER })).toEqual([]);
    }
    expect(configProblems({ ...good, PAYMENT_PROVIDER: "stripe-test", STRIPE_SECRET_KEY: TEST_KEY })).toEqual([]);
  });

  it("flags any other payment provider by setting name, whatever the case or spacing", () => {
    for (const PAYMENT_PROVIDER of ["stripe", "Test-Balance", " none", "wowpay"]) {
      expect(configProblems({ ...good, PAYMENT_PROVIDER })).toEqual(["payment_provider"]);
    }
  });
});

describe("Stripe key", () => {
  const stripe = { ...good, PAYMENT_PROVIDER: "stripe-test" };

  it("is needed for stripe-test outside fixture mode, and named by setting only", () => {
    expect(configProblems(stripe)).toEqual(["stripe_key"]);
    expect(configProblems({ ...stripe, STRIPE_SECRET_KEY: "" })).toEqual(["stripe_key"]);
    expect(configProblems({ ...stripe, STRIPE_SECRET_KEY: TEST_KEY })).toEqual([]);
    expect(configProblems({ ...stripe, STRIPE_SECRET_KEY: "rk_" + "test_" + "a1B2c3D4e5F6" })).toEqual([]);
  });

  it("is not needed in fixture mode or for the other providers", () => {
    expect(configProblems({ ...stripe, FIXTURE_MODE: "true" })).toEqual([]);
    expect(configProblems({ ...good, PAYMENT_PROVIDER: "test-balance" })).toEqual([]);
  });

  it("flags any key that is not a test key, whatever the provider, without echoing it", () => {
    for (const key of [LIVE_KEY, "pk_" + "test_" + "a1B2c3D4e5F6", "sk_" + "test_", "not-a-key", " " + TEST_KEY]) {
      for (const PAYMENT_PROVIDER of ["stripe-test", "test-balance", "none"]) {
        const problems = configProblems({ ...good, PAYMENT_PROVIDER, STRIPE_SECRET_KEY: key });
        expect(problems).toEqual(["stripe_key"]);
        expect(JSON.stringify(problems)).not.toContain(key.trim());
      }
    }
    expect(configProblems({ ...good, FIXTURE_MODE: "true", STRIPE_SECRET_KEY: LIVE_KEY })).toEqual(["stripe_key"]);
  });
});

describe("paymentProviderOf", () => {
  it("reads a known value, reads an absent or empty one as none, and never opens a path on an unknown one", () => {
    expect(paymentProviderOf({ PAYMENT_PROVIDER: "test-balance" })).toBe("test-balance");
    expect(paymentProviderOf({ PAYMENT_PROVIDER: "stripe-test" })).toBe("stripe-test");
    expect(paymentProviderOf({})).toBe("none");
    expect(paymentProviderOf({ PAYMENT_PROVIDER: "" })).toBe("none");
    expect(paymentProviderOf({ PAYMENT_PROVIDER: "typo" })).toBe("none");
  });
});
