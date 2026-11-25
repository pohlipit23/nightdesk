import { act, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiClientError } from "../../lib/api/client";
import type { StayTimers } from "../../lib/stay/use-stay";
import { lampTo, FRIGHT, seriousViolations } from "../../components/stay/stay-test-utils";
import { sampleStayView, SAMPLE_STAY_ID } from "../../../shared/testing/stay-view";
import type { Money } from "../../../shared/money";
import type { StayState, StayView } from "../../../shared/schemas/stay";
import { PaymentRoute } from "./index";

// Task 8.4: the payment page inside StayGate with expect="payment". The gate's own branches are tested in
// stay-gate.test.tsx; these check that the route hands every stay state to the right place.

const T0 = Date.parse("2026-11-20T12:00:00.000Z");
const PAY_NAME = "Pay the ferryman, pay USD\u00a0486 and book";

/** A hand-run clock and timer queue for the stay hook. */
function manualClock() {
  let now = T0;
  let queue: { fn: () => void; at: number }[] = [];
  const timers: StayTimers = {
    set: (fn, ms) => {
      const handle = { fn, at: now + ms };
      queue.push(handle);
      return handle;
    },
    clear: (handle) => {
      queue = queue.filter((h) => h !== handle);
    },
  };
  return {
    now: () => now,
    timers,
    advanceTo(at: number) {
      now = at;
      const due = queue.filter((h) => h.at <= at);
      queue = queue.filter((h) => h.at > at);
      for (const h of due) h.fn();
    },
  };
}

function ready(over: Partial<StayView> = {}): StayView {
  return sampleStayView({
    state: "ready_for_payment",
    expiresAt: "2026-11-20T12:20:00.000Z",
    travelers: [{ room: 0, type: "adult", values: { first_name: "Ada", last_name: "Thornfield" } }],
    contact: { values: { email: "ada.thornfield@example.com" } },
    contactEmail: "ada.thornfield@example.com",
    ...over,
  });
}

const usd = (amount: number) => ({ amount, currency: "USD" });

function priceChanged(resumeTo: "held" | "ready_for_payment"): StayView {
  return sampleStayView({
    state: "price_changed",
    expiresAt: "2026-11-20T12:20:00.000Z",
    total: usd(51000),
    priceChange: { previous: usd(48600), current: usd(51000), resumeTo },
  });
}

function open(
  getStay: () => Promise<StayView>,
  clock = manualClock(),
  acknowledgePrice: (id: string, total: Money) => Promise<StayView> = () => Promise.reject(new Error("unused")),
) {
  const router = createMemoryRouter(
    [
      {
        path: "/payment/:stayId",
        element: <PaymentRoute stayId={SAMPLE_STAY_ID} deps={{ getStay, now: clock.now, timers: clock.timers, acknowledgePrice }} />,
      },
      { path: "/ledger/:stayId", element: <h1>Ledger</h1> },
      { path: "/confirmation/:stayId", element: <h1>Confirmation</h1> },
      { path: "/hotel/:id", element: <h1>Hotel page</h1> },
      { path: "/", element: <h1>Front desk</h1> },
    ],
    { initialEntries: [`/payment/${SAMPLE_STAY_ID}`] },
  );
  render(<RouterProvider router={router} />);
  return { router, clock };
}

const apiError = (status: number, code: string, retryAfter?: number) =>
  new ApiClientError({ code, message: "x", correlationId: "c", ...(retryAfter === undefined ? {} : { retryAfter }) } as never, status);

afterEach(async () => {
  await lampTo("witching-hour");
});

describe("PaymentRoute inside StayGate (task 8.4)", () => {
  it("says it is finding the stay, then shows the page for a stay in ready_for_payment", async () => {
    open(() => Promise.resolve(ready()));
    expect(screen.getByRole("status")).toHaveTextContent("Finding your stay");
    expect(await screen.findByRole("button", { name: PAY_NAME })).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Pay the ferryman Payment");
    expect(document.title).toBe("Payment - Night Desk");
    // The gate's scene holds the page, so the lamp-lit wood and the plate come from the stay pages' own styles.
    expect(screen.getByRole("heading", { level: 1 }).closest('[data-slot="stay-scene"]')).not.toBeNull();
  });

  it("shows the contact email the Worker resolved", async () => {
    open(() => Promise.resolve(ready()));
    await screen.findByRole("button", { name: PAY_NAME });
    expect(document.querySelector('[data-part="entry"][data-entry="email"] [data-part="entry-value"]')).toHaveTextContent("ada.thornfield@example.com");
  });

  it.each(["held", "travelers_saved", "contact_saved"] as const)("sends a %s stay to the ledger with replace", async (state) => {
    const { router } = open(() => Promise.resolve(sampleStayView({ state, expiresAt: "2026-11-20T12:20:00.000Z" })));
    expect(await screen.findByRole("heading", { name: "Ledger" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(`/ledger/${SAMPLE_STAY_ID}`);
    expect(router.state.historyAction).toBe("REPLACE");
  });

  it("lapses at expiresAt on the guest's clock, with no guest details (R06.8.2)", async () => {
    const { clock } = open(() => Promise.resolve(ready()));
    await screen.findByRole("button", { name: PAY_NAME });
    await act(async () => clock.advanceTo(Date.parse("2026-11-20T12:20:00.000Z")));
    expect(await screen.findByRole("heading", { level: 1, name: "The hold has lapsed Your room is no longer held" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: PAY_NAME })).not.toBeInTheDocument();
    expect(screen.queryByText("Ada Thornfield")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Search again" })).toHaveAttribute("href", expect.stringMatching(/^\/hotel\/nd-h-1001\?/));
  });

  it("shows the room slipping away for a failed stay", async () => {
    open(() => Promise.resolve(sampleStayView({ state: "failed", failure: "room_unavailable" })));
    expect(await screen.findByRole("heading", { level: 1, name: "This room slipped away The room is no longer available" })).toBeInTheDocument();
  });

  it("a price change resuming to payment: the page under the dialog, Pay held with the reason (R06.7.2)", async () => {
    open(() => Promise.resolve(priceChanged("ready_for_payment")));
    const dialog = await screen.findByRole("alertdialog", { name: "The price has shifted" });
    expect(within(dialog).getByRole("button", { name: "Accept new price" })).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Choose another room" })).toBeInTheDocument();
    const pay = screen.getByRole("button", { name: /^Pay the ferryman, pay USD\u00a0510 and book$/, hidden: true });
    expect(pay).toHaveAttribute("aria-disabled", "true");
    expect(screen.getAllByText("Accept the new price or choose another room first").length).toBeGreaterThanOrEqual(1);
  });

  it("while the price waits, Start again with this hotel is held too: the banner is the one way out", async () => {
    const { router } = open(() => Promise.resolve(priceChanged("ready_for_payment")));
    await screen.findByRole("alertdialog");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    await userEvent.click(screen.getByRole("button", { name: "Change guest details" }));
    const restart = screen.getByRole("button", { name: "Start again with this hotel" });
    expect(restart).toHaveAttribute("aria-disabled", "true");
    expect(restart).toHaveAccessibleDescription("Accept the new price or choose another room first");
    await userEvent.click(restart);
    expect(router.state.location.pathname).toBe(`/payment/${SAMPLE_STAY_ID}`);
  });

  it("an answer lost while the stay moved on to a newer quote announces the newer total", async () => {
    const newer = sampleStayView({
      state: "price_changed",
      expiresAt: "2026-11-20T12:20:00.000Z",
      total: usd(52000),
      priceChange: { previous: usd(48600), current: usd(52000), resumeTo: "ready_for_payment" },
    });
    // The stay moves on to the newer quote only once the answer has been sent.
    let answered = false;
    const getStay = vi.fn(() => Promise.resolve(answered ? newer : priceChanged("ready_for_payment")));
    open(getStay, manualClock(), () => {
      answered = true;
      return Promise.reject(new TypeError("Failed to fetch"));
    });
    const dialog = await screen.findByRole("alertdialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "Accept new price" }));
    expect(await screen.findByText(/^The price changed again\. The new total is USD\s?520\.$/)).toBeInTheDocument();
  });

  it.each([
    ["a 404 shows no such door", apiError(404, "not_found"), { level: 1, name: "No such door on this floor Not found" }],
    ["a 429 shows the restless spirits", apiError(429, "rate_limited", 8), { name: "The spirits are restless" }],
  ] as const)("an answer lost and the re-read refused: %s, never the old bill", async (_label, readError, heading) => {
    let answered = false;
    const getStay = vi.fn(() => (answered ? Promise.reject(readError) : Promise.resolve(priceChanged("ready_for_payment"))));
    open(getStay, manualClock(), () => {
      answered = true;
      return Promise.reject(new TypeError("Failed to fetch"));
    });
    const dialog = await screen.findByRole("alertdialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "Accept new price" }));
    expect(await screen.findByRole("heading", heading)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Pay the ferryman/, hidden: true })).not.toBeInTheDocument();
    expect(screen.queryByText("Lead guest")).not.toBeInTheDocument();
  });

  it("a payment URL for a stay still being settled goes to the ledger on the first read", async () => {
    const { router } = open(() => Promise.resolve(sampleStayView({ state: "prebooked", expiresAt: "2026-11-20T12:20:00.000Z" })));
    expect(await screen.findByRole("heading", { name: "Ledger" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(`/ledger/${SAMPLE_STAY_ID}`);
    expect(router.state.historyAction).toBe("REPLACE");
  });

  it("names the tab by the lapse variant", async () => {
    open(() => Promise.resolve(sampleStayView({ state: "failed", failure: "hold_failed" })));
    await screen.findByRole("heading", { level: 1, name: "This room slipped away The room could not be held" });
    expect(document.title).toBe("The room could not be held - Night Desk");
  });

  it("accepting sends the shown total and shows the payment page for the stay it returns", async () => {
    const acknowledged = ready({ total: usd(51000), acknowledgedTotal: usd(51000) });
    const acknowledgePrice = vi.fn(() => Promise.resolve(acknowledged));
    open(() => Promise.resolve(priceChanged("ready_for_payment")), manualClock(), acknowledgePrice);
    const dialog = await screen.findByRole("alertdialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "Accept new price" }));
    expect(acknowledgePrice).toHaveBeenCalledWith(SAMPLE_STAY_ID, usd(51000));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    const pay = screen.getByRole("button", { name: "Pay the ferryman, pay USD\u00a0510 and book" });
    // Inactive for the provider now, not for the price.
    expect(screen.queryByText("Accept the new price or choose another room first")).not.toBeInTheDocument();
    expect(pay).toHaveAttribute("aria-disabled", "true");
  });

  it("an answer saved before its reply was lost: the re-read shows the payment page, with no failure", async () => {
    const getStay = vi
      .fn<() => Promise<StayView>>()
      .mockResolvedValueOnce(priceChanged("ready_for_payment"))
      .mockResolvedValue(ready({ total: usd(51000), acknowledgedTotal: usd(51000) }));
    open(getStay, manualClock(), () => Promise.reject(new TypeError("Failed to fetch")));
    const dialog = await screen.findByRole("alertdialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "Accept new price" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(getStay).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("button", { name: "Pay the ferryman, pay USD 510 and book" })).toBeInTheDocument();
    expect(screen.queryByText(/was not accepted/)).not.toBeInTheDocument();
  });

  it("an answer lost with the quote still waiting: the re-read keeps the dialog and says it did not go through", async () => {
    const getStay = vi.fn(() => Promise.resolve(priceChanged("ready_for_payment")));
    open(getStay, manualClock(), () => Promise.reject(new TypeError("Failed to fetch")));
    const dialog = await screen.findByRole("alertdialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "Accept new price" }));
    const said = await within(screen.getByRole("alertdialog")).findAllByText("The line went quiet. The new price was not accepted - try again.");
    expect(said.length).toBeGreaterThan(0);
    expect(getStay).toHaveBeenCalledTimes(2);
  });

  it("a retry that fails another way moves focus to the new notice", async () => {
    const getStay = vi
      .fn<() => Promise<StayView>>()
      .mockRejectedValueOnce(apiError(403, "session_rejected"))
      .mockRejectedValue(apiError(500, "internal"));
    open(getStay);
    const region = await screen.findByRole("region", { name: "Your stay could not be read" });
    await waitFor(() => expect(region).toHaveFocus());
    await userEvent.click(within(region).getByRole("button"));
    const next = await screen.findByRole("heading", { name: /^Something at the desk went wrong/ });
    await waitFor(() => expect(next.closest("section")).toHaveFocus());
  });

  it("a price change found before prebook goes to the ledger", async () => {
    const { router } = open(() => Promise.resolve(priceChanged("held")));
    await screen.findByRole("heading", { name: "Ledger" });
    expect(router.state.location.pathname).toBe(`/ledger/${SAMPLE_STAY_ID}`);
  });

  it("says no such door for an unknown stay", async () => {
    open(() => Promise.reject(apiError(404, "not_found")));
    expect(await screen.findByRole("heading", { level: 1, name: "No such door on this floor Not found" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to the front desk" })).toHaveAttribute("href", "/");
  });

  it("shows the restless spirits with a countdown when rate limited (R06.10.12)", async () => {
    open(() => Promise.reject(apiError(429, "rate_limited", 8)));
    expect(await screen.findByRole("heading", { name: "The spirits are restless" })).toBeInTheDocument();
    expect(screen.getAllByText(/8 seconds/).length).toBeGreaterThan(0);
  });

  it.each(["paying", "booking", "confirmed", "booking_failed"] as const satisfies readonly StayState[])(
    "sends a %s stay to its confirmation page with replace (R08.6.3)",
    async (state) => {
      const failure = state === "booking_failed" ? state : null;
      const { router } = open(() => Promise.resolve(sampleStayView({ state, failure, payment: { mode: "test-balance", status: "paid" }, booking: state === "confirmed" ? { code: "ND-TEST-0001", status: "confirmed" } : null })));
      expect(await screen.findByRole("heading", { name: "Confirmation" })).toBeInTheDocument();
      expect(router.state.location.pathname).toBe(`/confirmation/${SAMPLE_STAY_ID}`);
      expect(router.state.historyAction).toBe("REPLACE");
      expect(screen.queryByRole("button", { name: /^Pay the ferryman/ })).not.toBeInTheDocument();
    },
  );

  it("tells a stay whose payment did not go through what happened and what to do, with no Pay control (R08.6.3)", async () => {
    const { router } = open(() => Promise.resolve(sampleStayView({ state: "payment_failed", failure: "payment_failed", payment: { mode: "stripe-test", status: "failed" } })));
    const heading = await screen.findByRole("heading", { level: 1, name: "The ferryman turned back Payment did not go through" });
    expect(heading).toHaveFocus();
    expect(screen.getByText("Nothing was charged and nothing was booked. Search again to choose a room and pay again.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Search again" })).toHaveAttribute("href", expect.stringMatching(/^\/hotel\/nd-h-1001\?/));
    expect(screen.queryByRole("button", { name: /^Pay the ferryman/ })).not.toBeInTheDocument();
    expect(router.state.location.pathname).toBe(`/payment/${SAMPLE_STAY_ID}`);
  });

  it.each(["cancelled"] as const satisfies readonly StayState[])(
    "a %s stay (phase 2) gets no Pay control, only the plain failure and a fresh read",
    async (state) => {
      const getStay = vi.fn(() => Promise.resolve(sampleStayView({ state, expiresAt: "2026-11-20T12:20:00.000Z" })));
      open(getStay);
      const retry = await screen.findByRole("button", { name: "Try again" });
      expect(screen.queryByRole("button", { name: /^Pay the ferryman/ })).not.toBeInTheDocument();
      expect(screen.getByRole("heading", { level: 1, name: /^Something at the desk went wrong/ })).toHaveFocus();
      await userEvent.click(retry);
      expect(getStay).toHaveBeenCalledTimes(2);
    },
  );

  it.each(FRIGHT)("has no serious or critical axe violations at %s",async (level) => {
    await lampTo(level);
    open(() => Promise.resolve(ready()));
    await screen.findByRole("button", { name: PAY_NAME });
    expect(await seriousViolations()).toEqual([]);
  });
});
