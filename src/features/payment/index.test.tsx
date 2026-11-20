import { act, render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ApiClientError } from "../../lib/api/client";
import type { StayTimers } from "../../lib/stay/use-stay";
import { sampleStayView, SAMPLE_STAY_ID } from "../../../shared/testing/stay-view";
import type { Money } from "../../../shared/money";
import type { StayView } from "../../../shared/schemas/stay";
import { PaymentRoute } from "./index";

const T0 = Date.parse("2026-11-20T12:00:00.000Z");
const PAY_NAME = "Pay the ferryman, pay USD 486 and book";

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
        element: (
          <PaymentRoute
            stayId={SAMPLE_STAY_ID}
            deps={{ getStay, now: clock.now, timers: clock.timers }}
            acknowledgePrice={acknowledgePrice}
            page={{ now: clock.now }}
          />
        ),
      },
      { path: "/ledger/:stayId", element: <h1>Ledger</h1> },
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

describe("PaymentRoute (interim gate until StayGate lands)", () => {
  it("says it is finding the stay, then shows the page for a stay in ready_for_payment", async () => {
    open(() => Promise.resolve(ready()));
    expect(screen.getByRole("status")).toHaveTextContent("Finding your stay");
    expect(await screen.findByRole("button", { name: PAY_NAME })).toHaveAttribute("aria-disabled", "true");
  });

  it.each(["held", "travelers_saved", "contact_saved"] as const)("sends a %s stay to the ledger with replace", async (state) => {
    const { router } = open(() => Promise.resolve(sampleStayView({ state, expiresAt: "2026-11-20T12:20:00.000Z" })));
    expect(await screen.findByRole("heading", { name: "Ledger" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(`/ledger/${SAMPLE_STAY_ID}`);
    expect(router.state.historyAction).toBe("REPLACE");
  });

  it("lapses at expiresAt on the guest's clock (R06.8.2)", async () => {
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

  it("answers a price change before anything else: the change and exactly two actions, no Pay (R06.7.2)", async () => {
    const view = priceChanged("ready_for_payment");
    open(() => Promise.resolve(view));
    expect(await screen.findByRole("heading", { level: 1, name: "The price has shifted The price changed since you chose this room" })).toBeInTheDocument();
    expect(screen.getByText("Was USD 486, now USD 510.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Accept new price" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Choose another room" })).toHaveAttribute("href", expect.stringMatching(/^\/hotel\/nd-h-1001\?/));
    expect(screen.queryByRole("button", { name: /^Pay the ferryman/ })).not.toBeInTheDocument();
  });

  it("accepting sends the shown total and shows the payment page for the stay it returns", async () => {
    const view = priceChanged("ready_for_payment");
    const acknowledged = ready({ total: usd(51000), acknowledgedTotal: usd(51000) });
    const acknowledgePrice = vi.fn(() => Promise.resolve(acknowledged));
    open(() => Promise.resolve(view), manualClock(), acknowledgePrice);
    await userEvent.click(await screen.findByRole("button", { name: "Accept new price" }));
    expect(acknowledgePrice).toHaveBeenCalledWith(SAMPLE_STAY_ID, usd(51000));
    expect(await screen.findByRole("button", { name: "Pay the ferryman, pay USD\u00a0510 and book" })).toBeInTheDocument();
  });

  it("a refused answer re-reads the stay", async () => {
    const getStay = vi.fn(() => Promise.resolve(priceChanged("ready_for_payment")));
    open(getStay, manualClock(), () => Promise.reject(apiError(409, "invalid_state")));
    await userEvent.click(await screen.findByRole("button", { name: "Accept new price" }));
    await vi.waitFor(() => expect(getStay).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("any other failed answer re-reads the stay, says the answer did not arrive, and the guest can press again", async () => {
    const getStay = vi.fn(() => Promise.resolve(priceChanged("ready_for_payment")));
    const acknowledgePrice = vi.fn(() => Promise.reject(apiError(503, "upstream_unavailable")));
    open(getStay, manualClock(), acknowledgePrice);
    await userEvent.click(await screen.findByRole("button", { name: "Accept new price" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("The answer did not reach the desk. Nothing has changed. Try again.");
    expect(getStay).toHaveBeenCalledTimes(2);
    await userEvent.click(screen.getByRole("button", { name: "Accept new price" }));
    expect(acknowledgePrice).toHaveBeenCalledTimes(2);
  });

  it("an answer saved before its reply was lost shows the payment page the re-read finds", async () => {
    const getStay = vi
      .fn<() => Promise<StayView>>()
      .mockResolvedValueOnce(priceChanged("ready_for_payment"))
      .mockResolvedValue(ready({ total: usd(51000), acknowledgedTotal: usd(51000) }));
    open(getStay, manualClock(), () => Promise.reject(new TypeError("Failed to fetch")));
    await userEvent.click(await screen.findByRole("button", { name: "Accept new price" }));
    expect(await screen.findByRole("button", { name: "Pay the ferryman, pay USD 510 and book" })).toBeInTheDocument();
  });

  it("a stay gone when answering shows no such door", async () => {
    const getStay = vi
      .fn<() => Promise<StayView>>()
      .mockResolvedValueOnce(priceChanged("ready_for_payment"))
      .mockRejectedValue(apiError(404, "not_found"));
    open(getStay, manualClock(), () => Promise.reject(apiError(404, "not_found")));
    await userEvent.click(await screen.findByRole("button", { name: "Accept new price" }));
    expect(await screen.findByRole("heading", { level: 1, name: "No such door on this floor Not found" })).toBeInTheDocument();
  });

  it("announces the price change in a live region", async () => {
    open(() => Promise.resolve(priceChanged("ready_for_payment")));
    expect(await screen.findByText("Was USD 486, now USD 510.")).toHaveAttribute("role", "status");
  });

  it("an accepted change found before prebook goes on to the ledger", async () => {
    const acknowledged = sampleStayView({ state: "held", expiresAt: "2026-11-20T12:20:00.000Z", total: usd(51000), acknowledgedTotal: usd(51000) });
    const { router } = open(() => Promise.resolve(priceChanged("held")), manualClock(), () => Promise.resolve(acknowledged));
    await userEvent.click(await screen.findByRole("button", { name: "Accept new price" }));
    await screen.findByRole("heading", { name: "Ledger" });
    expect(router.state.location.pathname).toBe(`/ledger/${SAMPLE_STAY_ID}`);
  });
  it("says no such door for an unknown stay", async () => {
    open(() => Promise.reject(apiError(404, "not_found")));
    expect(await screen.findByRole("heading", { level: 1, name: "No such door on this floor Not found" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to the front desk" })).toHaveAttribute("href", "/");
  });

  it("shows the restless spirits with a countdown when rate limited", async () => {
    open(() => Promise.reject(apiError(429, "rate_limited", 8)));
    expect(await screen.findByRole("heading", { name: "The spirits are restless" })).toBeInTheDocument();
    // ApiErrorState titles with an h2, so focus goes to the notice that holds it.
    expect(document.activeElement).toBe(screen.getByRole("region", { name: "Payment" }));
  });

  it("offers to try again after any other failure", async () => {
    open(() => Promise.reject(apiError(500, "internal")));
    expect(await screen.findByRole("heading", { level: 1, name: /^Something at the desk went wrong/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });
});
