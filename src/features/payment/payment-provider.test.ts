import fc from "fast-check";
import { describe, expect, it, vi } from "vitest";
import { PAYMENT_MODES } from "../../../shared/schemas/stay";
import { sampleStayView } from "../../../shared/testing/stay-view";
import { judgeNoticeFor, JUDGE_NOTICE } from "./judge-notice";
import { noopPaymentProvider } from "./noop-payment-provider";
import { followPaymentStart, getPaymentProvider } from "./payment-provider";
import { createStripeTestPaymentProvider, stripeTestPaymentProvider } from "./stripe-test-payment-provider";
import { createTestBalancePaymentProvider, testBalancePaymentProvider } from "./test-balance-payment-provider";

const withMode = (mode: (typeof PAYMENT_MODES)[number]) => sampleStayView({ state: "ready_for_payment", payment: { mode, status: "unpaid" } });

describe("payment provider seam (R06.8.5, R08.6.1)", () => {
  it("the factory returns the noop provider for a stay whose payment mode is none", () => {
    expect(getPaymentProvider(withMode("none"))).toBe(noopPaymentProvider);
    expect(getPaymentProvider(withMode("none")).id).toBe("noop");
  });

  it("the factory returns the test-balance provider for a stay whose payment mode is test-balance", () => {
    expect(getPaymentProvider(withMode("test-balance"))).toBe(testBalancePaymentProvider);
    expect(getPaymentProvider(withMode("test-balance")).id).toBe("test-balance");
  });

  it("the factory returns the stripe-test provider for a stay whose payment mode is stripe-test (R08.6.1, R08.6.4)", () => {
    expect(getPaymentProvider(withMode("stripe-test"))).toBe(stripeTestPaymentProvider);
    expect(getPaymentProvider(withMode("stripe-test")).id).toBe("stripe-test");
  });

  it("the noop provider is never available and begins nothing", async () => {
    expect(noopPaymentProvider.isAvailable()).toBe(false);
    await expect(noopPaymentProvider.begin(sampleStayView({ state: "ready_for_payment" }))).resolves.toEqual({ kind: "unavailable" });
  });

  it("the judge notice is empty for none (R06.8.6) and says test mode for test-balance (R08.6)", () => {
    expect(JUDGE_NOTICE).toBe("");
    expect(judgeNoticeFor("none")).toBe("");
    expect(judgeNoticeFor("test-balance")).toBe("Test mode. No card is charged.");
    expect(judgeNoticeFor("stripe-test")).toBe("Test mode. Use card 4242 4242 4242 4242, any future date, any three digits.");
  });
});

describe("test-balance provider (R08.6.1)", () => {
  it("is available, posts the press for this stay once, and starts an in-app move to its confirmation page", async () => {
    const view = withMode("test-balance");
    const startPayment = vi.fn(async () => ({ ...view, state: "booking" as const }));
    const provider = createTestBalancePaymentProvider(startPayment);
    expect(provider.isAvailable()).toBe(true);
    await expect(provider.begin(view)).resolves.toEqual({ kind: "route", path: `/confirmation/${view.stayId}` });
    expect(startPayment).toHaveBeenCalledTimes(1);
    expect(startPayment).toHaveBeenCalledWith(view.stayId);
  });

  it("lets a failed start reject, so the page can say so", async () => {
    const provider = createTestBalancePaymentProvider(async () => {
      throw new Error("down");
    });
    await expect(provider.begin(withMode("test-balance"))).rejects.toThrow("down");
  });
});

describe("stripe-test provider (R08.6.4)", () => {
  const checkout = "https://checkout.stripe.com/c/pay/cs_test_fx_paid";

  it("is available, posts the press for this stay once, and starts a redirect to the hosted page", async () => {
    const view = withMode("stripe-test");
    const begin = vi.fn(async () => ({ view: { ...view, state: "paying" as const }, redirect: { kind: "redirect" as const, url: checkout } }));
    const provider = createStripeTestPaymentProvider(begin);
    expect(provider.isAvailable()).toBe(true);
    await expect(provider.begin(view)).resolves.toEqual({ kind: "redirect", url: checkout });
    expect(begin).toHaveBeenCalledTimes(1);
    expect(begin).toHaveBeenCalledWith(view.stayId);
  });

  it("reads a stay the Worker answers without an address on its confirmation page, rather than inventing one", async () => {
    const view = withMode("stripe-test");
    const provider = createStripeTestPaymentProvider(async () => ({ view: { ...view, state: "paying" as const }, redirect: null }));
    await expect(provider.begin(view)).resolves.toEqual({ kind: "route", path: `/confirmation/${view.stayId}` });
  });

  it("lets a failed start reject, so the page can say so", async () => {
    const provider = createStripeTestPaymentProvider(async () => {
      throw new Error("down");
    });
    await expect(provider.begin(withMode("stripe-test"))).rejects.toThrow("down");
  });
});

describe("followPaymentStart (the handoff)", () => {
  const env = () => ({ assign: vi.fn(), navigate: vi.fn() });

  it("follows an HTTPS redirect to the Stripe checkout origin as a top-level hand-off, never in the app (R08.6.4)", () => {
    const e = env();
    const url = "https://checkout.stripe.com/c/pay/cs_test_fx_paid#fid=abc";
    expect(followPaymentStart({ kind: "redirect", url }, e)).toBe(true);
    expect(e.assign).toHaveBeenCalledWith(url);
    expect(e.navigate).not.toHaveBeenCalled();
  });

  it.each([
    "javascript:alert(1)",
    "data:text/html,x",
    "http://checkout.stripe.com/c/pay/x",
    "https://pay.example.test/checkout?s=1",
    "https://checkout.stripe.com.evil.test/c/pay/x",
    "https://evilcheckout.stripe.com/c/pay/x",
    "https://stripe.com/c/pay/x",
    "https://checkout.stripe.com@evil.test/c/pay/x",
    "https://checkout.stripe.com:evil@evil.test/c/pay/x",
    "https://user:pw@checkout.stripe.com/c/pay/x",
    "https://evil.test\\@checkout.stripe.com/c/pay/x",
    "https://checkout.stripe.com:8443/c/pay/x",
    "https://checkout.stripe.com./c/pay/x",
    "//checkout.stripe.com/c/pay/x",
    "/relative",
    "not a url",
    "",
  ])("never follows %s", (url) => {
    const e = env();
    expect(followPaymentStart({ kind: "redirect", url }, e)).toBe(false);
    expect(e.assign).not.toHaveBeenCalled();
  });

  it("follows a route start inside the app, to the confirmation page only", () => {
    const e = env();
    expect(followPaymentStart({ kind: "route", path: "/confirmation/abc" }, e)).toBe(true);
    expect(e.navigate).toHaveBeenCalledWith("/confirmation/abc");
    expect(e.assign).not.toHaveBeenCalled();
  });

  it.each(["//evil.example.test/confirmation/a", "/confirmation/..", "/confirmation/.", "/confirmation/", "/confirmation/a/b", "/confirmation/a?x=1", "/payment/abc", "https://evil.example.test/confirmation/a", "confirmation/a"])(
    "never follows the route %s",
    (path) => {
      const e = env();
      expect(followPaymentStart({ kind: "route", path }, e)).toBe(false);
      expect(e.navigate).not.toHaveBeenCalled();
    },
  );

  it("does not follow a route start where the caller has no router", () => {
    expect(followPaymentStart({ kind: "route", path: "/confirmation/abc" }, { assign: vi.fn() })).toBe(false);
  });

  it("follows no form handoff and nothing while unavailable (the Stripe provider adds forms with an origin allowlist)", () => {
    const e = env();
    expect(followPaymentStart({ kind: "form", action: "https://pay.example.test/start", method: "POST", fields: { a: "1" } }, e)).toBe(false);
    expect(followPaymentStart({ kind: "unavailable" }, e)).toBe(false);
    expect(e.assign).not.toHaveBeenCalled();
    expect(e.navigate).not.toHaveBeenCalled();
  });
});

describe("properties", () => {
  // Feature: payment, R08.6.1: the factory is total over the payment modes and available for every mode but none.
  it("getPaymentProvider answers one provider per mode, and only none cannot take a press", () => {
    fc.assert(
      fc.property(fc.constantFrom(...PAYMENT_MODES), (mode) => {
        const provider = getPaymentProvider(withMode(mode));
        expect(provider.isAvailable()).toBe(mode !== "none");
        expect(provider.id).toBe(mode === "none" ? "noop" : mode);
      }),
      { numRuns: 100 },
    );
  });

  // Feature: payment, R08.6.4: a redirect is followed only for exactly https://checkout.stripe.com, with no
  // credentials and no other port, whatever the scheme, host, userinfo, port or path around it.
  it("followPaymentStart follows a redirect only to the one checkout origin", () => {
    const scheme = fc.constantFrom("https", "http", "javascript", "data", "ftp", "wss");
    const userinfo = fc.constantFrom("", "u@", "u:p@", "checkout.stripe.com@");
    const host = fc.constantFrom(
      "checkout.stripe.com",
      "CHECKOUT.STRIPE.COM",
      "checkout.stripe.com.evil.test",
      "evilcheckout.stripe.com",
      "checkout.stripe.com.",
      "stripe.com",
      "evil.test",
      "checkout.stripe.com%2eevil.test",
    );
    const port = fc.constantFrom("", ":443", ":8443", ":80");
    const path = fc.stringMatching(/^(\/[a-zA-Z0-9_.~%-]{0,12}){0,3}$/);
    const allowedHost = (h: string) => h.toLowerCase() === "checkout.stripe.com";
    fc.assert(
      fc.property(scheme, userinfo, host, port, path, (s, u, h, p, rest) => {
        const url = `${s}://${u}${h}${p}${rest}`;
        const assign = vi.fn();
        const followed = followPaymentStart({ kind: "redirect", url }, { assign });
        const expected = s === "https" && u === "" && allowedHost(h) && (p === "" || p === ":443");
        expect(followed).toBe(expected);
        expect(assign).toHaveBeenCalledTimes(expected ? 1 : 0);
        if (expected) expect(new URL(assign.mock.calls[0]?.[0] as string).origin).toBe("https://checkout.stripe.com");
      }),
      { numRuns: 300 },
    );
  });

  // Feature: payment, R08.6.1: a route start is followed only for one confirmation path segment.
  it("followPaymentStart follows a route start only for /confirmation/ plus one plain segment", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 40 }), (id) => {
        const navigate = vi.fn();
        const path = `/confirmation/${encodeURIComponent(id)}`;
        const followed = followPaymentStart({ kind: "route", path }, { assign: vi.fn(), navigate });
        expect(followed).toBe(id !== "" && id !== "." && id !== "..");
        expect(navigate).toHaveBeenCalledTimes(followed ? 1 : 0);
      }),
      { numRuns: 100 },
    );
  });
});
