import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiClientError } from "../lib/api/client";
import { classifyApiError, MAX_RETRY_AFTER_SEC, normalizeRetryAfter, secondsLeft } from "./api-error-kind";
import { ApiErrorState } from "./api-error-state";
import { ErrorBoundary } from "./ErrorBoundary";

const apiError = (code: ApiClientError["body"]["code"], status: number, retryAfter?: number) =>
  new ApiClientError({ code, message: "m", correlationId: "c", ...(retryAfter === undefined ? {} : { retryAfter }) }, status);

afterEach(() => vi.useRealTimers());

describe("classifyApiError", () => {
  it("maps the three guest-facing cases and leaves the rest alone", () => {
    expect(classifyApiError(apiError("session_rejected", 403))).toEqual({ kind: "turnstile" });
    expect(classifyApiError(new Error("turnstile_failed"))).toEqual({ kind: "turnstile" });
    expect(classifyApiError(new Error("turnstile_blocked"))).toEqual({ kind: "turnstile" });
    expect(classifyApiError(apiError("session_required", 401))).toEqual({ kind: "cold_key" });
    expect(classifyApiError(apiError("rate_limited", 429, 8))).toEqual({ kind: "rate_limited", retryAfter: 8 });
    expect(classifyApiError(apiError("internal", 500))).toEqual({ kind: "other" });
    expect(classifyApiError(new Error("boom"))).toEqual({ kind: "other" });
  });
});

describe("properties", () => {
  it("normalized retryAfter is a whole number from 0 to the maximum", () => {
    fc.assert(
      fc.property(fc.oneof(fc.double({ noNaN: false }), fc.integer(), fc.constant(undefined)), (v) => {
        const n = normalizeRetryAfter(v);
        expect(Number.isInteger(n)).toBe(true);
        expect(n).toBeGreaterThanOrEqual(0);
        expect(n).toBeLessThanOrEqual(MAX_RETRY_AFTER_SEC);
      }),
      { numRuns: 100 },
    );
  });
  it("seconds left never rises with time and never goes below zero", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 120 }), fc.nat(500_000), fc.nat(500_000), (retry, a, b) => {
        const [early, late] = a <= b ? [a, b] : [b, a];
        expect(secondsLeft(retry, late)).toBeLessThanOrEqual(secondsLeft(retry, early));
        expect(secondsLeft(retry, late)).toBeGreaterThanOrEqual(0);
        expect(secondsLeft(retry, 0)).toBe(retry);
      }),
      { numRuns: 100 },
    );
  });
});

describe("turnstile failed", () => {
  it("shows the plain meaning and adds help only after the third failure", async () => {
    const onRetry = vi.fn();
    render(<ApiErrorState kind={{ kind: "turnstile" }} onRetry={onRetry} />);
    expect(screen.getByRole("heading", { name: "The night clerk needs to see your face" })).toBeInTheDocument();
    expect(screen.getByText("We could not verify you are human.")).toBeInTheDocument();
    expect(document.querySelector('[data-slot="api-error-help"]')).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(document.querySelector('[data-slot="api-error-help"]')).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledTimes(2);
    expect(document.querySelector('[data-slot="api-error-help"]')).toHaveTextContent(/reload the page/);
  });
});

describe("room key gone cold", () => {
  it("offers Reload", async () => {
    const onReload = vi.fn();
    render(<ApiErrorState kind={{ kind: "cold_key" }} onRetry={vi.fn()} onReload={onReload} />);
    expect(screen.getByRole("heading", { name: "Your room key has gone cold" })).toBeInTheDocument();
    expect(screen.getByText(/A session could not be created/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Reload" }));
    expect(onReload).toHaveBeenCalledOnce();
  });
});

describe("rate limited countdown", () => {
  it("counts down, keeps the button inert until zero, then enables it", async () => {
    vi.useFakeTimers();
    let clock = 0;
    const now = () => clock;
    const onRetry = vi.fn();
    render(<ApiErrorState kind={{ kind: "rate_limited", retryAfter: 3 }} onRetry={onRetry} now={now} />);
    const button = screen.getByRole("button", { name: "Try again" });
    expect(screen.getByText("Too many requests. Try again in 3 seconds.", { selector: '[data-slot="api-error-countdown"]' })).toBeInTheDocument();
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("status")).toHaveTextContent("Try again in 3 seconds.");
    for (const [ms, text] of [
      [1000, "Try again in 2 seconds."],
      [2000, "Try again in 1 second."],
    ] as const) {
      clock = ms;
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1000);
      });
      expect(screen.getByText(new RegExp(text.replace(".", "\\.")), { selector: '[data-slot="api-error-countdown"]' })).toBeInTheDocument();
    }
    clock = 3000;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(screen.getByText("Too many requests. You can try again now.", { selector: '[data-slot="api-error-countdown"]' })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("You can try again now.");
    expect(button).not.toHaveAttribute("aria-disabled", "true");
  });
});

describe("ErrorBoundary with API errors", () => {
  it("shows the cold key state and renders the children again on retry", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    let fail = true;
    const Child = () => {
      if (fail) throw apiError("rate_limited", 429, 0);
      return <p>Rooms are in.</p>;
    };
    render(
      <ErrorBoundary>
        <Child />
      </ErrorBoundary>,
    );
    // The whole page changed: the state's heading is the h1, has focus and names the page.
    const h1 = screen.getByRole("heading", { level: 1, name: "The spirits are restless" });
    expect(h1).toHaveFocus();
    expect(document.title).toBe("The spirits are restless - Night Desk");
    fail = false;
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(screen.getByText("Rooms are in.")).toBeInTheDocument();
  });
});
