import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StrictMode } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { lampTo } from "../../components/stay/stay-test-utils";
import { ApiClientError } from "../../lib/api/client";
import { createClock, createFakeTimers } from "../../../shared/testing/helpers";
import { SAMPLE_STAY_ID, sampleStayView } from "../../../shared/testing/stay-view";
import type { StayState, StayView } from "../../../shared/schemas/stay";
import { PaymentRoute } from "./index";
import { paymentFailedNote } from "./payment-failed";
import type { PaymentStart } from "./payment-provider";

// Stripe test mode on the payment page (spec 08 task 3.2, R08.6.4, R08.6.5): Pay hands the guest to the hosted page, a
// return without paying restarts payment, and a payment that failed can be paid again. Nothing reaches the network.
const api = vi.hoisted(() => ({ beginPayment: vi.fn() }));
vi.mock("../../lib/api/stays", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../lib/api/stays")>()),
  beginPayment: api.beginPayment,
}));

const T0 = Date.parse("2026-11-20T12:00:00.000Z");
const PAY_NAME = "Pay the ferryman, pay USD\u00a0486 and book";
const CHECKOUT = "https://checkout.stripe.com/c/pay/cs_test_fx_paid";
const CANCELLED = "Payment was cancelled. Nothing was charged.";

const stripe = (state: StayState, status: "unpaid" | "pending" | "paid" | "failed" | "refunded" = "unpaid", over: Partial<StayView> = {}): StayView =>
  sampleStayView({
    state,
    expiresAt: "2026-11-20T12:20:00.000Z",
    travelers: [{ room: 0, type: "adult", values: { first_name: "Ada", last_name: "Thornfield" } }],
    contact: { values: { email: "ada.thornfield@example.com" } },
    contactEmail: "ada.thornfield@example.com",
    payment: { mode: "stripe-test", status },
    ...(state === "payment_failed" ? { failure: "payment_failed" as const } : {}),
    ...over,
  });

const apiError = (status: number, code: string, retryAfter?: number) =>
  new ApiClientError({ code, message: "x", correlationId: "c", ...(retryAfter === undefined ? {} : { retryAfter }) } as never, status);

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

interface OpenOptions {
  reads: Array<StayView | Error>;
  restart?: (id: string) => Promise<StayView>;
  entry?: string;
  strict?: boolean;
  handoff?: (start: PaymentStart) => boolean;
}

function open({ reads, restart = () => Promise.reject(new Error("unused")), entry = `/payment/${SAMPLE_STAY_ID}`, strict = false, handoff }: OpenOptions) {
  const clock = createClock(T0);
  const timers = createFakeTimers(clock);
  const queue = [...reads];
  const last = reads[reads.length - 1];
  const getStay = vi.fn(async () => {
    const next = queue.length > 1 ? queue.shift() : last;
    if (next instanceof Error) throw next;
    return next as StayView;
  });
  const restartSpy = vi.fn(restart);
  const router = createMemoryRouter(
    [
      {
        path: "/payment/:stayId",
        element: <PaymentRoute stayId={SAMPLE_STAY_ID} deps={{ getStay, now: clock.now, timers }} restart={restartSpy} page={handoff ? { handoff } : undefined} />,
      },
      { path: "/confirmation/:stayId", element: <h1>Confirmation</h1> },
      { path: "/ledger/:stayId", element: <h1>Ledger</h1> },
      { path: "/hotel/:id", element: <h1>Hotel page</h1> },
    ],
    { initialEntries: [entry] },
  );
  const tree = <RouterProvider router={router} />;
  render(strict ? <StrictMode>{tree}</StrictMode> : tree);
  return { router, getStay, restart: restartSpy };
}

afterEach(async () => {
  api.beginPayment.mockReset();
  await lampTo("witching-hour");
});

describe("Pay with stripe-test (R08.6.1, R08.6.2, R08.6.4)", () => {
  it("is live, says that a press accepts the terms, shows the test card notice and hides Skip payment", async () => {
    open({ reads: [stripe("ready_for_payment")] });
    const pay = await screen.findByRole("button", { name: PAY_NAME });
    expect(pay).not.toHaveAttribute("aria-disabled", "true");
    expect(screen.getByText("Pressing Pay accepts the cancellation terms shown above.")).toBeVisible();
    expect(screen.getByText("Test mode. Use card 4242 4242 4242 4242, any future date, any three digits.")).toBeVisible();
    expect(screen.queryByRole("button", { name: /Skip payment/ })).not.toBeInTheDocument();
  });

  it("posts the press once and hands the guest to the hosted page, as a redirect and not an in-app move", async () => {
    const view = stripe("ready_for_payment");
    api.beginPayment.mockResolvedValue({ view: { ...view, state: "paying" }, redirect: { kind: "redirect", url: CHECKOUT } });
    const handoff = vi.fn(() => true);
    open({ reads: [view], handoff });
    await userEvent.click(await screen.findByRole("button", { name: PAY_NAME }));
    await waitFor(() => expect(handoff).toHaveBeenCalledTimes(1));
    expect(handoff).toHaveBeenCalledWith({ kind: "redirect", url: CHECKOUT });
    expect(api.beginPayment).toHaveBeenCalledTimes(1);
    expect(api.beginPayment).toHaveBeenCalledWith(SAMPLE_STAY_ID);
  });

  it("says payment could not start when the hosted address is not the checkout origin, and goes nowhere", async () => {
    const view = stripe("ready_for_payment");
    // The client refuses such an address before the page sees it; a provider that still handed one over is not followed.
    api.beginPayment.mockResolvedValue({ view, redirect: { kind: "redirect", url: "https://checkout.stripe.com.evil.test/c/pay/x" } });
    open({ reads: [view] });
    await userEvent.click(await screen.findByRole("button", { name: PAY_NAME }));
    expect(await screen.findByText("Payment could not start. Nothing was charged. Try again.")).toBeInTheDocument();
  });
});

describe("a return without paying: /payment/:stayId?payment=cancelled (R08.6.5)", () => {
  const cancelledEntry = `/payment/${SAMPLE_STAY_ID}?payment=cancelled`;

  it("restarts payment first, then shows the payment page with the cancelled note and Pay available again", async () => {
    const gate = deferred<StayView>();
    const { router, getStay, restart } = open({ reads: [stripe("ready_for_payment")], restart: () => gate.promise, entry: cancelledEntry });
    // Nothing reads the stay (which the gate would route to the confirmation page while paying) until the restart answers.
    expect(screen.getByText("Finding your stay")).toBeVisible();
    expect(getStay).not.toHaveBeenCalled();
    expect(restart).toHaveBeenCalledTimes(1);
    expect(restart).toHaveBeenCalledWith(SAMPLE_STAY_ID);
    await act(async () => gate.resolve(stripe("ready_for_payment")));
    const pay = await screen.findByRole("button", { name: PAY_NAME });
    expect(pay).not.toHaveAttribute("aria-disabled", "true");
    expect(screen.getByText(CANCELLED)).toBeVisible();
    // The query is gone, by replace, and a reload would not ask again.
    expect(router.state.location.search).toBe("");
    expect(router.state.historyAction).toBe("REPLACE");
  });

  it("asks the Worker to restart once even when the page mounts twice (React StrictMode)", async () => {
    const { restart } = open({ reads: [stripe("ready_for_payment")], restart: async () => stripe("ready_for_payment"), entry: cancelledEntry, strict: true });
    await screen.findByRole("button", { name: PAY_NAME });
    expect(restart).toHaveBeenCalledTimes(1);
  });

  it("does not say cancelled for a stay the Worker found paid after all: it goes on to the confirmation page", async () => {
    const { router } = open({ reads: [stripe("booking", "paid")], restart: async () => stripe("booking", "paid"), entry: cancelledEntry });
    expect(await screen.findByRole("heading", { name: "Confirmation" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(`/confirmation/${SAMPLE_STAY_ID}`);
    expect(screen.queryByText(CANCELLED)).not.toBeInTheDocument();
  });

  it("is no error when the Worker will not restart (409): the page shows whatever the stay is", async () => {
    open({ reads: [stripe("payment_failed", "failed")], restart: () => Promise.reject(apiError(409, "invalid_state")), entry: cancelledEntry });
    expect(await screen.findByRole("heading", { level: 1, name: "The ferryman turned back Payment did not go through" })).toBeInTheDocument();
  });

  it("shows the restless spirits with a countdown for a rate limit, and reads no stay behind it", async () => {
    const { restart, getStay } = open({ reads: [stripe("ready_for_payment")], restart: () => Promise.reject(apiError(429, "rate_limited", 8)), entry: cancelledEntry });
    expect(await screen.findByRole("heading", { name: "The spirits are restless" })).toBeInTheDocument();
    expect(screen.getAllByText(/8 seconds/).length).toBeGreaterThan(0);
    expect(restart).toHaveBeenCalledTimes(1);
    expect(getStay).not.toHaveBeenCalled();
  });

  it.each([`/payment/${SAMPLE_STAY_ID}`, `/payment/${SAMPLE_STAY_ID}?payment=return`, `/payment/${SAMPLE_STAY_ID}?payment=Cancelled`])(
    "never restarts for %s, which does not carry the cancelled flag",
    async (entry) => {
      const { restart } = open({ reads: [stripe("ready_for_payment")], entry });
      await screen.findByRole("button", { name: PAY_NAME });
      expect(restart).not.toHaveBeenCalled();
      expect(screen.queryByText(CANCELLED)).not.toBeInTheDocument();
    },
  );
});

describe("a payment that did not go through: Pay again (R08.6.5)", () => {
  it("offers Pay again beside Search again for a stripe-test stay, and restarts payment on the press", async () => {
    const { restart } = open({ reads: [stripe("payment_failed", "failed")], restart: async () => stripe("ready_for_payment") });
    const heading = await screen.findByRole("heading", { level: 1, name: "The ferryman turned back Payment did not go through" });
    expect(heading).toHaveFocus();
    expect(screen.getByText("Nothing was charged and nothing was booked. Search again to choose a room and pay again.")).toBeVisible();
    expect(screen.getByRole("link", { name: "Search again" })).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Pay again" }));
    expect(restart).toHaveBeenCalledTimes(1);
    expect(restart).toHaveBeenCalledWith(SAMPLE_STAY_ID);
    expect(await screen.findByRole("button", { name: PAY_NAME })).not.toHaveAttribute("aria-disabled", "true");
    expect(screen.queryByRole("button", { name: "Pay again" })).not.toBeInTheDocument();
  });

  it("is reachable and pressable from the keyboard", async () => {
    open({ reads: [stripe("payment_failed", "failed")], restart: async () => stripe("ready_for_payment") });
    await screen.findByRole("heading", { level: 1, name: /Payment did not go through/ });
    await userEvent.tab();
    expect(screen.getByRole("button", { name: "Pay again" })).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    expect(await screen.findByRole("button", { name: PAY_NAME })).toBeInTheDocument();
  });

  it("shows the lapse page when the Worker answers that the hold ended meanwhile", async () => {
    open({
      reads: [stripe("payment_failed", "failed")],
      restart: async () => stripe("expired", "failed"),
    });
    await userEvent.click(await screen.findByRole("button", { name: "Pay again" }));
    expect(await screen.findByRole("heading", { level: 1, name: "The hold has lapsed Your room is no longer held" })).toBeInTheDocument();
  });

  it("says payment could not be reopened after a failure that is not a rate limit, and reads the stay again", async () => {
    const { getStay } = open({ reads: [stripe("payment_failed", "failed")], restart: () => Promise.reject(apiError(502, "partner_unavailable")) });
    await userEvent.click(await screen.findByRole("button", { name: "Pay again" }));
    expect(await screen.findByText("Payment could not be reopened. Try again.")).toBeVisible();
    expect(getStay).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("button", { name: "Pay again" })).toBeInTheDocument();
  });

  it("shows the restless spirits for a rate limit under the control", async () => {
    open({ reads: [stripe("payment_failed", "failed")], restart: () => Promise.reject(apiError(429, "rate_limited", 8)) });
    await userEvent.click(await screen.findByRole("button", { name: "Pay again" }));
    expect(await screen.findByRole("heading", { name: "The spirits are restless" })).toBeInTheDocument();
  });

  it.each([
    ["the stay is not a Stripe payment", sampleStayView({ state: "payment_failed", failure: "payment_failed", payment: { mode: "test-balance", status: "failed" } })],
    ["its charge has no refund recorded yet", stripe("payment_failed", "paid")],
  ])("has no Pay again when %s", async (_label, view) => {
    open({ reads: [view] });
    await screen.findByRole("heading", { level: 1, name: /Payment did not go through/ });
    expect(screen.queryByRole("button", { name: "Pay again" })).not.toBeInTheDocument();
  });
});

describe("refund wording uses only what the stay records (R08.6.3)", () => {
  it.each([
    ["unpaid", "Nothing was charged and nothing was booked. Search again to choose a room and pay again."],
    ["failed", "Nothing was charged and nothing was booked. Search again to choose a room and pay again."],
    ["refunded", "Your payment was refunded and nothing was booked. Pay again, or search again to choose another room."],
    ["paid", "Nothing was booked. No refund is recorded on this stay yet."],
  ] as const)("a payment_failed stay with payment status %s says: %s", (status, words) => {
    expect(paymentFailedNote({ mode: "stripe-test", status })).toBe(words);
  });

  it("never says refunded or charged-nothing against the other status", async () => {
    open({ reads: [stripe("payment_failed", "paid")] });
    await screen.findByRole("heading", { level: 1, name: /Payment did not go through/ });
    expect(screen.queryByText(/refunded/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Nothing was charged/)).not.toBeInTheDocument();
  });
});
