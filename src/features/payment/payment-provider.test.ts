import { describe, expect, it, vi } from "vitest";
import { sampleStayView } from "../../../shared/testing/stay-view";
import { JUDGE_NOTICE } from "./judge-notice";
import { noopPaymentProvider } from "./noop-payment-provider";
import { followPaymentStart, getPaymentProvider } from "./payment-provider";

describe("payment provider seam (R06.8.5)", () => {
  it("the one factory returns the noop provider in phase 1", () => {
    expect(getPaymentProvider()).toBe(noopPaymentProvider);
    expect(getPaymentProvider().id).toBe("noop");
  });

  it("the noop provider is never available and begins nothing", async () => {
    expect(noopPaymentProvider.isAvailable()).toBe(false);
    await expect(noopPaymentProvider.begin(sampleStayView({ state: "ready_for_payment" }))).resolves.toEqual({ kind: "unavailable" });
  });

  it("the judge notice is empty in phase 1 (R06.8.6)", () => {
    expect(JUDGE_NOTICE).toBe("");
  });
});

describe("followPaymentStart (the phase 2 handoff)", () => {
  const env = () => ({ assign: vi.fn() });

  it("follows an HTTPS redirect to the provider's checkout", () => {
    const e = env();
    expect(followPaymentStart({ kind: "redirect", url: "https://pay.example.test/checkout?s=1" }, e)).toBe(true);
    expect(e.assign).toHaveBeenCalledWith("https://pay.example.test/checkout?s=1");
  });

  it.each(["javascript:alert(1)", "data:text/html,x", "http://pay.example.test/checkout", "/relative", "not a url"])(
    "never follows %s",
    (url) => {
      const e = env();
      expect(followPaymentStart({ kind: "redirect", url }, e)).toBe(false);
      expect(e.assign).not.toHaveBeenCalled();
    },
  );

  it("follows no form handoff and nothing while unavailable (phase 2 adds forms with an origin allowlist)", () => {
    const e = env();
    expect(followPaymentStart({ kind: "form", action: "https://pay.example.test/start", method: "POST", fields: { a: "1" } }, e)).toBe(false);
    expect(followPaymentStart({ kind: "unavailable" }, e)).toBe(false);
    expect(e.assign).not.toHaveBeenCalled();
  });
});