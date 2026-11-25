import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { currencyExponent } from "../../shared/currency";
import { fromProviderAmount, toProviderAmount } from "./amount";
import { PaymentGatewayError } from "./gateway";

const unsupported = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return e instanceof PaymentGatewayError && e.failure.kind === "unsupported_amount";
  }
  return false;
};

describe("provider amounts", () => {
  it("send the stay's minor units as they are for two-decimal and zero-decimal currencies", () => {
    expect(toProviderAmount(30000, "USD")).toBe(30000);
    expect(toProviderAmount(2450, "eur")).toBe(2450);
    expect(toProviderAmount(500, "JPY")).toBe(500);
  });

  it("send ISK and UGX in the two-decimal form the provider documents", () => {
    expect(toProviderAmount(5, "ISK")).toBe(500);
    expect(toProviderAmount(5, "ugx")).toBe(500);
    expect(fromProviderAmount(500, "ISK")).toBe(5);
    expect(fromProviderAmount(550, "ISK")).toBeUndefined();
  });

  it("refuse a three-decimal amount the provider would have to round, and accept one that ends in 0", () => {
    expect(toProviderAmount(5120, "KWD")).toBe(5120);
    expect(unsupported(() => toProviderAmount(5124, "KWD"))).toBe(true);
  });

  it("refuse an amount that is not a positive safe integer", () => {
    for (const amount of [0, -1, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 2]) expect(unsupported(() => toProviderAmount(amount, "USD"))).toBe(true);
  });

  // Feature: payment, task 3.1 support: the amount sent and the amount read back agree, whatever the currency
  it("read back what was sent, for any currency and amount the provider accepts", () => {
    const currency = fc.constantFrom("USD", "EUR", "GBP", "JPY", "ISK", "UGX", "KWD", "BHD", "CAD");
    fc.assert(
      fc.property(currency, fc.integer({ min: 1, max: 10_000_000 }), (code, raw) => {
        const amount = currencyExponent(code) === 3 ? raw * 10 : raw;
        expect(fromProviderAmount(toProviderAmount(amount, code), code)).toBe(amount);
      }),
      { numRuns: 200 },
    );
  });
});
