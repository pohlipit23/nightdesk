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
  const env = () => ({ assign: vi.fn(), document });

  it("follows a redirect to a web address", () => {
    const e = env();
    expect(followPaymentStart({ kind: "redirect", url: "https://pay.example.test/checkout?s=1" }, e)).toBe(true);
    expect(e.assign).toHaveBeenCalledWith("https://pay.example.test/checkout?s=1");
  });

  it("never follows a script or data address", () => {
    const e = env();
    expect(followPaymentStart({ kind: "redirect", url: "javascript:alert(1)" }, e)).toBe(false);
    expect(followPaymentStart({ kind: "form", action: "data:text/html,x", method: "POST", fields: {} }, e)).toBe(false);
    expect(e.assign).not.toHaveBeenCalled();
  });

  it("posts a hidden form with the provider's fields", () => {
    const submit = vi.spyOn(HTMLFormElement.prototype, "submit").mockImplementation(() => {});
    expect(followPaymentStart({ kind: "form", action: "https://pay.example.test/start", method: "POST", fields: { session: "s-1" } }, env())).toBe(true);
    const form = document.body.querySelector("form") as HTMLFormElement;
    expect(form.action).toBe("https://pay.example.test/start");
    expect(form.method).toBe("post");
    expect((form.elements.namedItem("session") as HTMLInputElement).value).toBe("s-1");
    expect(submit).toHaveBeenCalledTimes(1);
    form.remove();
    submit.mockRestore();
  });

  it("does nothing while unavailable", () => {
    const e = env();
    expect(followPaymentStart({ kind: "unavailable" }, e)).toBe(false);
    expect(e.assign).not.toHaveBeenCalled();
  });
});