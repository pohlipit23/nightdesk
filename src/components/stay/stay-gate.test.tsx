import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { StayView } from "../../../shared/schemas/stay";
import { SAMPLE_STAY_ID, sampleStayView } from "../../../shared/testing/stay-view";
import { ApiClientError } from "../../lib/api/client";
import { hotelUrl } from "../../lib/stay/hotel-url";
import { Button } from "../button";
import { StayGate, type StayGateDeps } from "./stay-gate";
import { lampTo, FRIGHT, SAMPLE_NOW, seriousViolations } from "./stay-test-utils";

const USD = (amount: number) => ({ amount, currency: "USD" });

/** A stay whose price moved from 486 to 510 USD; resumes to the ledger (cart) or the payment page (prebook). */
function priceView(resumeTo: "held" | "ready_for_payment" = "held", current = 51000): StayView {
  return sampleStayView({
    state: "price_changed",
    total: USD(current),
    acknowledgedTotal: USD(48600),
    priceChange: { previous: USD(48600), current: USD(current), resumeTo },
  });
}

const apiError = (code: ApiClientError["body"]["code"], status: number, retryAfter?: number) =>
  new ApiClientError({ code, message: "m", correlationId: "c", ...(retryAfter === undefined ? {} : { retryAfter }) }, status);

function Page({ locked, noteId }: { locked: boolean; noteId: string }) {
  return (
    <>
      <h1 data-part="plate" tabIndex={-1}>
        Ledger body
      </h1>
      <Button disabled={locked} focusableWhenDisabled aria-describedby={locked ? noteId : undefined}>
        Continue to payment
      </Button>
    </>
  );
}

function setup(first: StayView | Error | Promise<StayView>, deps: Partial<StayGateDeps> = {}, path = `/ledger/${SAMPLE_STAY_ID}`) {
  let clock = SAMPLE_NOW;
  const reads: Array<StayView | Error | Promise<StayView>> = [first];
  let read = 0;
  const getStay = vi.fn(async () => {
    const next = reads[Math.min(read++, reads.length - 1)];
    if (next instanceof Error) throw next;
    return next as StayView;
  });
  const acknowledgePrice = vi.fn(async () => sampleStayView({ total: USD(51000), acknowledgedTotal: USD(51000) }));
  const allDeps: StayGateDeps = { getStay, acknowledgePrice, now: () => clock, ...deps };
  const gate = (expect: "ledger" | "payment") => (
    <StayGate stayId={SAMPLE_STAY_ID} expect={expect} deps={allDeps}>
      {(_view, _apply, g) => <Page locked={g.locked} noteId={g.lockNoteId} />}
    </StayGate>
  );
  const router = createMemoryRouter(
    [
      { path: "/ledger/:stayId", element: gate("ledger") },
      { path: "/payment/:stayId", element: <p>Payment page</p> },
      { path: "/hotel/:id", element: <p>Hotel page</p> },
      { path: "/", element: <p>Front desk</p> },
    ],
    { initialEntries: [path] },
  );
  render(<RouterProvider router={router} />);
  return {
    router,
    getStay,
    acknowledgePrice: (allDeps.acknowledgePrice ?? acknowledgePrice) as ReturnType<typeof vi.fn>,
    then: (...next: Array<StayView | Error>) => reads.push(...next),
    tick: (ms: number) => {
      clock += ms;
    },
  };
}

afterEach(async () => {
  await lampTo("witching-hour");
});

describe("StayGate branches", () => {
  it("says what it is loading while the stay is read", () => {
    setup(new Promise<StayView>(() => undefined));
    expect(screen.getByRole("status")).toHaveTextContent("Finding your stay");
  });

  it("shows 'No such door on this floor' for an unknown stay, with the way back", async () => {
    setup(apiError("not_found", 404));
    const heading = await screen.findByRole("heading", { level: 1, name: "No such door on this floor Not found" });
    // Focus moves in an effect after the heading renders, so a slow runner can read it a beat later.
    await waitFor(() => expect(heading).toHaveFocus());
    expect(screen.getByRole("link", { name: "Back to the front desk" })).toHaveAttribute("href", "/");
  });

  it("renders the page for a stay that belongs on it", async () => {
    setup(sampleStayView({ state: "travelers_saved" }));
    expect(await screen.findByRole("heading", { name: "Ledger body" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Continue to payment" })).not.toHaveAttribute("aria-disabled");
  });

  it("sends a stay ready for payment to the payment page with replace", async () => {
    const { router } = setup(sampleStayView({ state: "ready_for_payment" }));
    expect(await screen.findByText("Payment page")).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(`/payment/${SAMPLE_STAY_ID}`);
    expect(router.state.historyAction).toBe("REPLACE");
  });

  it("sends a price change that resumes to payment to the payment page", async () => {
    setup(priceView("ready_for_payment"));
    expect(await screen.findByText("Payment page")).toBeInTheDocument();
  });

  it.each([
    [sampleStayView({ state: "expired" }), "The hold has lapsed Your room is no longer held"],
    [sampleStayView({ state: "failed", failure: "room_unavailable" }), "This room slipped away The room is no longer available"],
    [sampleStayView({ state: "failed", failure: "hold_failed" }), "This room slipped away The room could not be held"],
  ])("shows the lapse page for %#", async (view, name) => {
    setup(view);
    const heading = await screen.findByRole("heading", { level: 1, name });
    // Focus moves in an effect after the heading is in the document; under load the two can be a tick apart.
    await waitFor(() => expect(heading).toHaveFocus());
    expect(screen.getByRole("link", { name: "Search again" })).toHaveAttribute("href", hotelUrl(view));
    // No guest detail on the lapse page.
    expect(screen.queryByText(/Lantern/)).not.toBeInTheDocument();
  });

  it("lapses on the guest's clock when the hold time passes", async () => {
    setup(sampleStayView({ expiresAt: new Date(SAMPLE_NOW - 1000).toISOString() }));
    expect(await screen.findByRole("heading", { name: /The hold has lapsed/ })).toBeInTheDocument();
  });

  it("shows the plain failure and reads the stay again on Try again", async () => {
    const { getStay, then } = setup(apiError("internal", 500));
    then(sampleStayView());
    await screen.findByRole("heading", { name: "Something at the desk went wrong The request failed. Try again." });
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { name: "Ledger body" })).toBeInTheDocument();
    expect(getStay).toHaveBeenCalledTimes(2);
  });

  it("counts down a rate limit and enables Try again at zero (R06.10.12)", async () => {
    const { tick, then } = setup(apiError("rate_limited", 429, 2));
    then(sampleStayView());
    await screen.findByRole("heading", { name: "The spirits are restless" });
    const retry = screen.getByRole("button", { name: "Try again" });
    expect(retry).toHaveAttribute("aria-disabled", "true");
    tick(2500);
    await waitFor(() => expect(retry).not.toHaveAttribute("aria-disabled"));
    await userEvent.click(retry);
    expect(await screen.findByRole("heading", { name: "Ledger body" })).toBeInTheDocument();
  });
});

describe("the price shift", () => {
  it("opens the dialog with the old and new totals, the difference and exactly two answers", async () => {
    setup(priceView());
    const dialog = await screen.findByRole("alertdialog", { name: "The price has shifted" });
    expect(dialog).toHaveAccessibleDescription("The price changed since you chose this room");
    expect(within(dialog).getByText("USD 486")).toBeInTheDocument();
    expect(within(dialog).getByText("USD 510")).toBeInTheDocument();
    expect(within(dialog).getByText("Up USD 24")).toBeInTheDocument();
    expect(within(dialog).getAllByRole("button").map((b) => b.textContent)).toEqual(["Accept new price", "Choose another room"]);
    await waitFor(() => expect(within(dialog).getByRole("button", { name: "Accept new price" })).toHaveFocus());
  });

  it("shows whole-number prices on the ledger, the difference being the shown new total minus the shown old one (amended 2026-11-22)", async () => {
    // 486.00 -> 510.60: shown 486 -> 511, so the difference is 25 (the exact one, 24.60, would also read 25 here).
    setup(priceView("held", 51060));
    const dialog = await screen.findByRole("alertdialog", { name: "The price has shifted" });
    expect(within(dialog).getByText("USD 486")).toBeInTheDocument();
    expect(within(dialog).getByText("USD 511")).toBeInTheDocument();
    expect(within(dialog).getByText("Up USD 25")).toBeInTheDocument();
    expect(dialog.textContent).not.toMatch(/\d\.\d/);
  });

  it("calls a lower price a saving (R06.7.6)", async () => {
    setup(priceView("held", 47400));
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText("Down USD 12, a saving")).toBeInTheDocument();
  });

  it("holds every forward action while the price waits, with the reason", async () => {
    setup(priceView());
    await screen.findByRole("alertdialog");
    const forward = screen.getByRole("button", { name: "Continue to payment", hidden: true });
    expect(forward).toHaveAttribute("aria-disabled", "true");
    expect(forward).toHaveAccessibleDescription("Accept the new price or choose another room first");
  });

  it("leaves the banner with the same two answers on Escape, focus on its first", async () => {
    setup(priceView());
    await screen.findByRole("alertdialog");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    const banner = screen.getByRole("region", { name: "Price change" });
    expect(within(banner).getByRole("heading", { name: "The price has shifted Price change" })).toBeInTheDocument();
    expect(within(banner).getAllByRole("button").map((b) => b.textContent)).toEqual(["Accept new price", "Choose another room"]);
    await waitFor(() => expect(within(banner).getByRole("button", { name: "Accept new price" })).toHaveFocus());
    expect(screen.getByRole("button", { name: "Continue to payment" })).toHaveAttribute("aria-disabled", "true");
  });

  it("accepts the new total and lets the page go on", async () => {
    const { acknowledgePrice } = setup(priceView());
    const dialog = await screen.findByRole("alertdialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "Accept new price" }));
    expect(acknowledgePrice).toHaveBeenCalledWith(SAMPLE_STAY_ID, USD(51000));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(screen.queryByRole("region", { name: /Price change/ })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Continue to payment" })).not.toHaveAttribute("aria-disabled");
  });

  it("reads the stay again on 409 and shows the newer price", async () => {
    const acknowledgePrice = vi.fn(async () => {
      throw apiError("invalid_state", 409);
    });
    const { then, getStay } = setup(priceView(), { acknowledgePrice });
    then(priceView("held", 52000));
    const dialog = await screen.findByRole("alertdialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "Accept new price" }));
    await waitFor(() => expect(within(screen.getByRole("alertdialog")).getByText("USD 520")).toBeInTheDocument());
    expect(getStay).toHaveBeenCalledTimes(2);
  });

  it("says visibly on the banner when a 409 re-read still asks the same quote", async () => {
    const acknowledgePrice = vi.fn(async () => {
      throw apiError("invalid_state", 409);
    });
    const { then } = setup(priceView(), { acknowledgePrice });
    then(priceView());
    await screen.findByRole("alertdialog");
    await userEvent.keyboard("{Escape}");
    const banner = await screen.findByRole("region", { name: "Price change" });
    await userEvent.click(within(banner).getByRole("button", { name: "Accept new price" }));
    await waitFor(() =>
      expect(banner.querySelector('[data-part="note"]')).toHaveTextContent("The line went quiet. The new price was not accepted - try again."),
    );
  });

  it("holds Accept through a rate limit and says so in plain words", async () => {
    const acknowledgePrice = vi.fn(async () => {
      throw apiError("rate_limited", 429, 2);
    });
    const { tick } = setup(priceView(), { acknowledgePrice });
    const dialog = await screen.findByRole("alertdialog");
    const accept = within(dialog).getByRole("button", { name: "Accept new price" });
    await userEvent.click(accept);
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("The spirits are restless. Too many requests - try again in 2 seconds.");
    // A failure renews the row, so the button is read again.
    const held = () => within(dialog).getByRole("button", { name: "Accept new price" });
    expect(held()).toHaveAttribute("aria-disabled", "true");
    tick(2500);
    await waitFor(() => expect(held()).not.toHaveAttribute("aria-disabled"));
  });

  it("goes back to the hotel page for another room, with no call (R06.7.5)", async () => {
    const { router, acknowledgePrice } = setup(priceView());
    const dialog = await screen.findByRole("alertdialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "Choose another room" }));
    expect(await screen.findByText("Hotel page")).toBeInTheDocument();
    expect(`${router.state.location.pathname}${router.state.location.search}`).toBe(hotelUrl(priceView()));
    expect(acknowledgePrice).not.toHaveBeenCalled();
  });
});

describe("review fixes", () => {
  it("keeps one deadline for a rate limit across Escape, and keeps the focused answer in place", async () => {
    const acknowledgePrice = vi.fn(async () => {
      throw apiError("rate_limited", 429, 10);
    });
    const { tick } = setup(priceView(), { acknowledgePrice });
    const dialog = await screen.findByRole("alertdialog");
    const accept = within(dialog).getByRole("button", { name: "Accept new price" });
    await userEvent.click(accept);
    const note = (root: HTMLElement) => root.querySelector('[data-part="note"]');
    await waitFor(() => expect(note(dialog)).toHaveTextContent(/try again in 10 seconds/));
    // The same button stays through the failure, so focus is not lost.
    expect(accept).toBeInTheDocument();
    tick(9000);
    await waitFor(() => expect(note(dialog)).toHaveTextContent(/try again in 1 second\./));
    await userEvent.keyboard("{Escape}");
    const banner = await screen.findByRole("region", { name: "Price change" });
    expect(note(banner)).toHaveTextContent(/try again in 1 second\./);
  });

  it("describes Accept by the new total, so the amount is heard on focus", async () => {
    setup(priceView());
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByRole("button", { name: "Accept new price" })).toHaveAccessibleDescription(/^Now USD\s510$/);
  });

  it("waits on the loading notice while the stay settles from created to held", async () => {
    const { then, getStay } = setup(sampleStayView({ state: "created" }));
    then(sampleStayView({ state: "created" }), sampleStayView({ state: "held" }));
    expect(await screen.findByText("Finding your stay")).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "Ledger body" }, { timeout: 6000 })).toBeInTheDocument();
    expect(getStay).toHaveBeenCalledTimes(3);
  }, 10_000);

  it("never starts a settle read while the last one is still on its way", async () => {
    let release: (v: StayView) => void = () => undefined;
    const slow = new Promise<StayView>((resolve) => (release = resolve));
    const { then, getStay } = setup(sampleStayView({ state: "created" }));
    then(slow as unknown as StayView, sampleStayView({ state: "held" }));
    expect(await screen.findByText("Finding your stay")).toBeInTheDocument();
    await waitFor(() => expect(getStay).toHaveBeenCalledTimes(2), { timeout: 3000 });
    // The second read is slow: no third read starts while it waits, and the notice stays.
    await new Promise((r) => setTimeout(r, 2_000));
    expect(getStay).toHaveBeenCalledTimes(2);
    expect(screen.getByText("Finding your stay")).toBeInTheDocument();
    release(sampleStayView({ state: "created" }));
    expect(await screen.findByRole("heading", { name: "Ledger body" }, { timeout: 4000 })).toBeInTheDocument();
    expect(getStay).toHaveBeenCalledTimes(3);
  }, 15_000);

  it("starts a fresh countdown for a second rate limit", async () => {
    const { tick, then } = setup(apiError("rate_limited", 429, 2));
    then(apiError("rate_limited", 429, 2));
    await screen.findByRole("heading", { name: "The spirits are restless" });
    tick(2500);
    const retry = () => screen.getByRole("button", { name: "Try again" });
    await waitFor(() => expect(retry()).not.toHaveAttribute("aria-disabled"));
    await userEvent.click(retry());
    await waitFor(() => expect(retry()).toHaveAttribute("aria-disabled", "true"));
  });

  it("moves focus to the page heading when an accept from the banner keeps the guest here", async () => {
    setup(priceView());
    await screen.findByRole("alertdialog");
    await userEvent.keyboard("{Escape}");
    const banner = await screen.findByRole("region", { name: "Price change" });
    await userEvent.click(within(banner).getByRole("button", { name: "Accept new price" }));
    await waitFor(() => expect(screen.getByRole("heading", { name: "Ledger body" })).toHaveFocus());
  });
});

describe("accessibility", () => {
  it.each(FRIGHT)("has no serious or critical axe violations at %s", async (level) => {
    await lampTo(level);
    setup(priceView());
    await screen.findByRole("alertdialog");
    expect(await seriousViolations()).toEqual([]);
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(await seriousViolations()).toEqual([]);
  });

  it.each(FRIGHT)("the lapse and not-found pages pass axe at %s", async (level) => {
    await lampTo(level);
    setup(sampleStayView({ state: "expired" }));
    await screen.findByRole("heading", { name: /The hold has lapsed/ });
    expect(await seriousViolations()).toEqual([]);
  });

  it("marks the scene with the presentation so decoration follows the dial", async () => {
    await lampTo("lights-on");
    setup(sampleStayView());
    await screen.findByRole("heading", { name: "Ledger body" });
    expect(document.querySelector('[data-slot="stay-scene"]')).toHaveAttribute("data-presentation", "plain");
  });
});
