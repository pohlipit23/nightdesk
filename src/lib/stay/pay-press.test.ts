import { afterEach, describe, expect, it, vi } from "vitest";
import { forgetPayPress, payPressedThisVisit, recordPayPress } from "./pay-press";

describe("pay press (spec lift-scare)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.sessionStorage.clear();
  });

  it("is recorded per stay, read back and forgotten", () => {
    expect(payPressedThisVisit("stay-a")).toBe(false);
    recordPayPress("stay-a");
    expect(payPressedThisVisit("stay-a")).toBe(true);
    expect(payPressedThisVisit("stay-b")).toBe(false);
    forgetPayPress("stay-a");
    expect(payPressedThisVisit("stay-a")).toBe(false);
  });

  it("keeps nothing but a flag under the stay id", () => {
    recordPayPress("stay-a");
    expect(Object.keys(window.sessionStorage)).toEqual(["nd-pay-press:stay-a"]);
    expect(window.sessionStorage.getItem("nd-pay-press:stay-a")).toBe("1");
  });

  it("records nothing and reads false when storage refuses", () => {
    vi.spyOn(window, "sessionStorage", "get").mockImplementation(() => {
      throw new Error("SecurityError");
    });
    expect(() => recordPayPress("stay-a")).not.toThrow();
    expect(payPressedThisVisit("stay-a")).toBe(false);
    expect(() => forgetPayPress("stay-a")).not.toThrow();
  });
});
