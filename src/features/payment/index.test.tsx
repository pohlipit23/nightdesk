import { act, render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { describe, expect, it } from "vitest";
import { ApiClientError } from "../../lib/api/client";
import type { StayTimers } from "../../lib/stay/use-stay";
import { sampleStayView, SAMPLE_STAY_ID } from "../../../shared/testing/stay-view";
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

function open(getStay: () => Promise<StayView>, clock = manualClock()) {
  const router = createMemoryRouter(
    [
      {
        path: "/payment/:stayId",
        element: <PaymentRoute stayId={SAMPLE_STAY_ID} deps={{ getStay, now: clock.now, timers: clock.timers }} page={{ now: clock.now }} />,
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

  it("holds Pay while a price change found at prebook waits for an answer", async () => {
    const view = ready({
      state: "price_changed",
      total: { amount: 51000, currency: "USD" },
      priceChange: { previous: { amount: 48600, currency: "USD" }, current: { amount: 51000, currency: "USD" }, resumeTo: "ready_for_payment" },
    });
    open(() => Promise.resolve(view));
    const pay = await screen.findByRole("button", { name: "Pay the ferryman, pay USD 510 and book" });
    expect(pay).toHaveAccessibleDescription("Accept the new price or choose another room first");
  });

  it("sends a price change from before prebook to the ledger", async () => {
    const view = sampleStayView({
      state: "price_changed",
      expiresAt: "2026-11-20T12:20:00.000Z",
      total: { amount: 51000, currency: "USD" },
      priceChange: { previous: { amount: 48600, currency: "USD" }, current: { amount: 51000, currency: "USD" }, resumeTo: "held" },
    });
    const { router } = open(() => Promise.resolve(view));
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
  });

  it("offers to try again after any other failure", async () => {
    open(() => Promise.reject(apiError(500, "internal")));
    expect(await screen.findByRole("heading", { level: 1, name: /^Something at the desk went wrong/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });
});
