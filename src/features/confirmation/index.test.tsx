import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StrictMode } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FRIGHT, lampTo, seriousViolations } from "../../components/stay/stay-test-utils";
import BrandLamp, { LAMP_NAME_LIGHTS_OFF, LAMP_NAME_LIGHTS_ON } from "../../components/brand-lamp";
import { ApiClientError } from "../../lib/api/client";
import { payPressedThisVisit, recordPayPress } from "../../lib/stay/pay-press";
import { POLL_MS } from "../../lib/stay/use-stay";
import { createClock, createFakeTimers } from "../../../shared/testing/helpers";
import { SAMPLE_STAY_ID, sampleStayView } from "../../../shared/testing/stay-view";
import { STAY_STATES, type StayState, type StayView } from "../../../shared/schemas/stay";
import { BOOKED_DEMO } from "../gallery/booked-demo";
import { PaymentRoute } from "../payment";
import { DEMO_CONFIRMATION_PATH, demoDeedOf } from "./demo-state";
import ConfirmationRoute, { ConfirmationStay } from "./index";

const playCue = vi.hoisted(() => vi.fn());
vi.mock("../../sound/use-sound", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../sound/use-sound")>();
  return { ...actual, useSound: () => ({ ...actual.useSound(), play: playCue }) };
});
afterEach(async () => {
  playCue.mockClear();
  vi.restoreAllMocks();
  window.sessionStorage.clear();
  await lampTo("witching-hour");
});

function open(entry: string | { pathname: string; state: unknown }) {
  const router = createMemoryRouter([{ path: "/confirmation/:stayId", element: <ConfirmationRoute /> }], { initialEntries: [entry] });
  render(<RouterProvider router={router} />);
  return router;
}

describe("/confirmation/:stayId for an address that is not a stay (R07.10.4)", () => {
  it("shows only the not-found notice for an id no stay has, makes no request and shows no deed", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    open("/confirmation/stay-123");
    const heading = await screen.findByRole("heading", { level: 1, name: "No such door on this floor Not found" });
    expect(heading).toHaveFocus();
    expect(screen.getByRole("link", { name: "Back to the front desk" })).toHaveAttribute("href", "/");
    expect(document.querySelector('[data-slot="deed"]')).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(document.title).toBe("Not found - Night Desk");
  });

  it("shows the not-found notice for the demo address with no demo deed in its state (a shared or reloaded link)", async () => {
    open(DEMO_CONFIRMATION_PATH);
    expect(await screen.findByRole("heading", { level: 1, name: "No such door on this floor Not found" })).toBeInTheDocument();
    expect(document.querySelector('[data-slot="deed"]')).toBeNull();
  });

  it("ignores state that is not a whole demo deed", async () => {
    open({ pathname: DEMO_CONFIRMATION_PATH, state: { demoDeed: { ...BOOKED_DEMO, total: { amount: "lots", currency: "USD" } } } });
    expect(await screen.findByRole("heading", { level: 1, name: "No such door on this floor Not found" })).toBeInTheDocument();
  });
});

describe("the demo confirmation (amended 2026-11-22, owner feedback)", () => {
  const demoDeed = { ...BOOKED_DEMO, hotelName: "The Trial Rooms", leadGuest: "Ada Lantern" };

  it("shows the Deed of stay from the state, marked as a demonstration in its heading, a stamp and a note, and makes no request", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    open({ pathname: DEMO_CONFIRMATION_PATH, state: { demoDeed } });
    const heading = await screen.findByRole("heading", { level: 1, name: "Deed of stay Booking confirmation, demonstration" });
    expect(heading).toHaveFocus();
    const deed = document.querySelector('[data-slot="deed"]') as HTMLElement;
    expect(deed).toHaveAttribute("data-demo");
    expect(within(deed).getByText("Demonstration - not a booking")).toBeVisible();
    expect(screen.getByText(/Nothing was booked and nothing was charged/)).toBeVisible();
    expect(within(deed).getByText("The Trial Rooms")).toBeInTheDocument();
    expect(within(deed).getByText("ND-DEMO-0001")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Start a new search" })).toHaveAttribute("href", "/");
    expect(document.title).toBe("Deed of stay, booking confirmation, demonstration - Night Desk");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("signs the lead guest's name in the blood script, as the ledger and the payment page do", async () => {
    open({ pathname: DEMO_CONFIRMATION_PATH, state: { demoDeed } });
    await screen.findByRole("heading", { level: 1 });
    const signature = document.querySelector('[data-part="signatures"] [data-slot="blood-echo"]') as HTMLElement;
    expect(signature).toHaveAttribute("data-hand", "script");
    expect(signature).toHaveAttribute("aria-hidden", "true");
    expect(signature).toHaveTextContent("Ada Lantern");
  });
});

describe("the demo confirmation's address and history", () => {
  const demoDeed = { ...BOOKED_DEMO, leadGuest: "Ada Lantern" };

  it("shows Not found for a real stay id even when its history entry holds a whole demo deed", async () => {
    open({ pathname: "/confirmation/stay-123", state: { demoDeed } });
    expect(await screen.findByRole("heading", { level: 1, name: "No such door on this floor Not found" })).toBeInTheDocument();
    expect(document.querySelector('[data-slot="deed"]')).toBeNull();
  });

  it("replaces its history entry on Start a new search, so Back does not reopen the deed", async () => {
    const router = createMemoryRouter(
      [
        { path: "/", element: <p>Front desk</p> },
        { path: "/stay/:id/pay", element: <p>Payment</p> },
        { path: "/confirmation/:stayId", element: <ConfirmationRoute /> },
      ],
      { initialEntries: ["/stay/st-1/pay", { pathname: DEMO_CONFIRMATION_PATH, state: { demoDeed } }], initialIndex: 1 },
    );
    render(<RouterProvider router={router} />);
    await userEvent.click(await screen.findByRole("link", { name: "Start a new search" }));
    expect(await screen.findByText("Front desk")).toBeInTheDocument();
    await act(() => router.navigate(-1));
    expect(router.state.location.pathname).toBe("/stay/st-1/pay");
    expect(screen.queryByText("Ada Lantern")).toBeNull();
  });
});

describe("demoDeedOf", () => {
  it("reads a whole deed and nothing else", () => {
    expect(demoDeedOf({ demoDeed: BOOKED_DEMO })).toEqual(BOOKED_DEMO);
    for (const state of [null, undefined, "deed", { demoDeed: null }, { demoDeed: { ...BOOKED_DEMO, nights: -1 } }, { demoDeed: { ...BOOKED_DEMO, party: { adults: 2 } } }]) {
      expect(demoDeedOf(state)).toBeNull();
    }
  });

  it("builds a fresh deed: keys a deed does not have never reach the page", () => {
    const deed = demoDeedOf({ demoDeed: { ...BOOKED_DEMO, headingLevel: 2, demo: false } });
    expect(deed).toEqual(BOOKED_DEMO);
    expect(deed).not.toHaveProperty("headingLevel");
    expect(deed).not.toHaveProperty("demo");
  });

  it.each([
    ["a day that does not exist", { checkIn: "2027-02-30" }],
    ["a check-out before check-in", { checkIn: "2027-01-16", checkOut: "2027-01-14" }],
    ["a night count that does not match the dates", { nights: 3 }],
    ["no nights", { checkOut: "2027-01-14", nights: 0 }],
    ["fractional minor units", { total: { amount: 48600.5, currency: "USD" } }],
    ["another booking code", { bookingCode: "ND-4F7K2Q" }],
  ])("refuses %s", (_label, change) => {
    expect(demoDeedOf({ demoDeed: { ...BOOKED_DEMO, ...change } })).toBeNull();
  });
});

// ---- The live stay (spec 08 task 2.2, R08.6.3) ----

const T0 = Date.UTC(2026, 10, 20, 12);
const IN_30_MIN = new Date(T0 + 30 * 60_000).toISOString();
const BOOKING_CODE = "ND-TEST-0001";

const apiError = (status: number, code: string, retryAfter?: number) =>
  new ApiClientError({ code, message: "x", correlationId: "c", ...(retryAfter === undefined ? {} : { retryAfter }) } as never, status);

const usd = (amount: number) => ({ amount, currency: "USD" });

function viewIn(state: StayState, over: Partial<StayView> = {}): StayView {
  const base: Partial<StayView> = {
    expiresAt: IN_30_MIN,
    travelers: [{ room: 0, type: "adult", values: { first_name: "Ada", last_name: "Thornfield" } }],
    contact: { values: { email: "ada.thornfield@example.com" } },
    contactEmail: "ada.thornfield@example.com",
    payment: { mode: "test-balance", status: state === "ready_for_payment" ? "unpaid" : "paid" },
  };
  if (state === "failed") base.failure = "room_unavailable";
  if (state === "payment_failed" || state === "booking_failed") base.failure = state;
  if (state === "confirmed") base.booking = { code: BOOKING_CODE, status: "confirmed" };
  if (state === "price_changed") {
    base.total = usd(51000);
    base.priceChange = { previous: usd(48600), current: usd(51000), resumeTo: "ready_for_payment" };
  }
  return sampleStayView({ ...base, state, ...over });
}

/** The live page with a hand-run clock and timers, so a poll happens when the test advances them. */
function openLive(reads: Array<StayView | Error>, entry = `/confirmation/${SAMPLE_STAY_ID}`) {
  const clock = createClock(T0);
  const timers = createFakeTimers(clock);
  const queue = [...reads];
  const last = reads[reads.length - 1];
  const getStay = vi.fn(async () => {
    const next = queue.length > 1 ? queue.shift() : last;
    if (next instanceof Error) throw next;
    return next as StayView;
  });
  // The lift's own timers run on their own clock, so a test moves the scare and the scrape without moving the reads.
  const scene = createFakeTimers(createClock(T0));
  const deps = { now: clock.now, timers, getStay, sceneTimers: scene };
  const router = createMemoryRouter(
    [
      { path: "/confirmation/:stayId", element: <ConfirmationStay stayId={SAMPLE_STAY_ID} deps={deps} /> },
      { path: "/payment/:stayId", element: <PaymentRoute stayId={SAMPLE_STAY_ID} deps={deps} /> },
      { path: "/ledger/:stayId", element: <h1>Ledger</h1> },
      { path: "/hotel/:id", element: <h1>Hotel page</h1> },
      { path: "/", element: <h1>Front desk</h1> },
    ],
    { initialEntries: [entry] },
  );
  const { unmount } = render(<RouterProvider router={router} />);
  return { router, timers, getStay, clock, unmount, scene };
}

const live = () => document.querySelector('[data-part="live"]') as HTMLElement;
const poll = async (timers: { advance(ms: number): void }) => {
  await act(async () => timers.advance(POLL_MS));
};

describe("the live confirmation: waiting for the hotel (R08.6.3)", () => {
  it("says the desk is confirming, with focus on its heading, a polite live message and no Deed", async () => {
    openLive([viewIn("booking")]);
    const heading = await screen.findByRole("heading", { level: 1, name: "The desk is on the line Confirming your booking" });
    expect(heading).toHaveFocus();
    const notice = within(heading.closest("section") as HTMLElement);
    expect(notice.getByText("The desk is confirming your booking with the hotel. This can take a minute.")).toBeVisible();
    expect(notice.getByText("This page updates by itself.")).toBeVisible();
    expect(live()).toHaveAttribute("role", "status");
    expect(live()).toHaveAttribute("aria-live", "polite");
    expect(live()).toHaveTextContent("The desk is confirming your booking with the hotel. This can take a minute.");
    expect(document.querySelector('[data-slot="deed"]')).toBeNull();
    expect(document.title).toBe("Confirming your booking - Night Desk");
  });

  it("says it is finding the stay while the first read is on its way", async () => {
    const getStay = () => new Promise<StayView>(() => {});
    const router = createMemoryRouter([{ path: "/confirmation/:stayId", element: <ConfirmationStay stayId={SAMPLE_STAY_ID} deps={{ getStay }} /> }], {
      initialEntries: [`/confirmation/${SAMPLE_STAY_ID}`],
    });
    render(<RouterProvider router={router} />);
    expect(screen.getByText("Finding your stay")).toBeVisible();
  });

  it("a stay still paying is told as the payment being confirmed", async () => {
    openLive([viewIn("paying")]);
    const heading = await screen.findByRole("heading", { level: 1, name: "The desk is on the line Confirming your payment" });
    expect(heading).toHaveFocus();
    expect(within(heading.closest("section") as HTMLElement).getByText("The desk is confirming your payment. This can take a minute.")).toBeVisible();
  });

  it("moves to the Deed when a read finds the booking confirmed, moves focus and announces it once", async () => {
    const { timers, getStay } = openLive([viewIn("booking"), viewIn("booking"), viewIn("confirmed")]);
    await screen.findByRole("heading", { level: 1, name: /Confirming your booking/ });
    await poll(timers);
    expect(getStay).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("heading", { level: 1, name: /Confirming your booking/ })).toBeInTheDocument();
    await poll(timers);
    const heading = await screen.findByRole("heading", { level: 1, name: "Deed of stay Booking confirmation" });
    expect(heading).toHaveFocus();
    expect(live()).toHaveTextContent("Your booking is confirmed. The deed of stay is below.");
    expect(document.title).toBe("Deed of stay, booking confirmation - Night Desk");
    // Polling stopped on the terminal state.
    expect(timers.pending()).toBe(0);
    await act(async () => timers.advance(10 * POLL_MS));
    expect(getStay).toHaveBeenCalledTimes(3);
  });

  it("stays on the waiting page through a read that fails, and goes on", async () => {
    const { timers } = openLive([viewIn("booking"), apiError(502, "partner_unavailable"), viewIn("confirmed")]);
    await screen.findByRole("heading", { level: 1, name: /Confirming your booking/ });
    await poll(timers);
    expect(screen.getByRole("heading", { level: 1, name: /Confirming your booking/ })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Your stay could not be read" })).not.toBeInTheDocument();
  });
});

describe("the live confirmation: the Deed of a confirmed stay (R08.6.3)", () => {
  it("shows the real booking code and the stay's own facts, not the demonstration", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    openLive([viewIn("confirmed")]);
    const heading = await screen.findByRole("heading", { level: 1, name: "Deed of stay Booking confirmation" });
    expect(heading).toHaveFocus();
    const deed = document.querySelector('[data-slot="deed"]') as HTMLElement;
    expect(deed).not.toHaveAttribute("data-demo");
    expect(within(deed).getByText(BOOKING_CODE)).toBeInTheDocument();
    expect(within(deed).getByText("The Lantern Rooms")).toBeInTheDocument();
    expect(within(deed).getAllByText("Ada Thornfield").length).toBeGreaterThan(0);
    expect(within(deed).getByText("Total charged")).toBeInTheDocument();
    expect(within(deed).getByText(/^USD.486$/)).toBeInTheDocument();
    expect(within(deed).getByText(/Free to cancel until/)).toBeInTheDocument();
    expect(within(deed).getByText("Countersigned by the night desk")).toBeInTheDocument();
    expect(screen.queryByText("Demonstration - not a booking")).not.toBeInTheDocument();
    expect(screen.queryByText("Sample booking code")).not.toBeInTheDocument();
    expect(screen.queryByText(/Nothing was booked/)).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Start a new search" })).toHaveAttribute("href", "/");
    // The stay is read through the injected hook, never by a request of the page's own.
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("draws candlelight and the filed note at Witching Hour only, and never on the deed's facts", async () => {
    openLive([viewIn("confirmed")]);
    await screen.findByRole("heading", { level: 1, name: "Deed of stay Booking confirmation" });
    expect(document.querySelector('[data-part="candlelight"]')).toHaveAttribute("aria-hidden", "true");
    expect(document.querySelector('[data-part="filed-note"]')).toHaveAttribute("aria-hidden", "true");
    expect(document.querySelector('[data-part="code"]')?.closest("[data-slot='blood-echo']")).toBeNull();
  });

  it("is plain at Lights On: no candlelight, no filed note, the same words", async () => {
    await lampTo("lights-on");
    openLive([viewIn("confirmed")]);
    await screen.findByRole("heading", { level: 1, name: "Deed of stay Booking confirmation" });
    expect(document.querySelector('[data-part="candlelight"]')).toBeNull();
    expect(document.querySelector('[data-part="filed-note"]')).toBeNull();
    expect(screen.getByText(BOOKING_CODE)).toBeInTheDocument();
  });

  it("names a hotel the stay could not read, and a guest it does not hold, rather than inventing them", async () => {
    openLive([viewIn("confirmed", { hotel: { id: "nd-h-1001", name: null }, travelers: null })]);
    const deed = await waitFor(() => {
      const el = document.querySelector('[data-slot="deed"]');
      if (el === null) throw new Error("no deed yet");
      return el as HTMLElement;
    });
    expect(within(deed).getByText("Hotel name could not be loaded")).toBeInTheDocument();
    expect(within(deed).getAllByText("Not recorded").length).toBeGreaterThan(0);
  });
});

describe("the live confirmation: the hotel refused the booking (R08.6.3)", () => {
  const refused = (over: Partial<StayView> = {}) => viewIn("booking_failed", over);

  it("says what happened, that nothing was charged, and links to search again for this hotel", async () => {
    openLive([refused()]);
    const heading = await screen.findByRole("heading", { level: 1, name: "The desk could not book it Booking not confirmed" });
    expect(heading).toHaveFocus();
    expect(screen.getByText("The hotel did not confirm this booking. Nothing was charged. Search again for another room.")).toBeVisible();
    expect(screen.getByRole("link", { name: "Search again" })).toHaveAttribute("href", expect.stringMatching(/^\/hotel\/nd-h-1001\?/));
    expect(live()).toHaveTextContent("The hotel did not confirm this booking.");
    expect(document.querySelector('[data-slot="deed"]')).toBeNull();
    expect(document.title).toBe("Booking not confirmed - Night Desk");
  });

  it.each([
    ["a refund the stay records", { mode: "stripe-test", status: "refunded" }, "Your payment was refunded."],
    ["a card payment with no refund recorded", { mode: "stripe-test", status: "paid" }, "No refund is recorded on this stay yet."],
  ] as const)("claims money only as far as the stay knows it: %s", async (_label, payment, sentence) => {
    openLive([refused({ payment })]);
    await screen.findByRole("heading", { level: 1, name: /Booking not confirmed/ });
    expect(screen.getByText(new RegExp(sentence.replace(/[.]/g, "\\.")))).toBeVisible();
    expect(screen.queryByText(/Nothing was charged/)).not.toBeInTheDocument();
  });

  it("keeps Search again working from the keyboard", async () => {
    const { router } = openLive([refused()]);
    await screen.findByRole("heading", { level: 1, name: /Booking not confirmed/ });
    await userEvent.tab();
    expect(screen.getByRole("link", { name: "Search again" })).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    expect(await screen.findByRole("heading", { name: "Hotel page" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/hotel/nd-h-1001");
  });
});

describe("the live confirmation: stays that belong elsewhere, and failed reads", () => {
  it("sends a stay whose payment did not go through to the payment page, where it says so", async () => {
    const { router } = openLive([viewIn("payment_failed")]);
    const heading = await screen.findByRole("heading", { level: 1, name: "The ferryman turned back Payment did not go through" });
    expect(router.state.location.pathname).toBe(`/payment/${SAMPLE_STAY_ID}`);
    expect(router.state.historyAction).toBe("REPLACE");
    expect(heading).toHaveFocus();
    expect(screen.getByText("Nothing was charged and nothing was booked. Search again to choose a room and pay again.")).toBeVisible();
    expect(screen.getByRole("link", { name: "Search again" })).toHaveAttribute("href", expect.stringMatching(/^\/hotel\/nd-h-1001\?/));
    expect(screen.queryByRole("button", { name: /^Pay the ferryman/ })).not.toBeInTheDocument();
  });

  it.each([
    ["ready_for_payment", `/payment/${SAMPLE_STAY_ID}`],
    ["held", `/ledger/${SAMPLE_STAY_ID}`],
    ["price_changed", `/payment/${SAMPLE_STAY_ID}`],
  ] as const)("sends a %s stay to %s with replace", async (state, path) => {
    const { router } = openLive([viewIn(state)]);
    await waitFor(() => expect(router.state.location.pathname).toBe(path));
    expect(router.state.historyAction).toBe("REPLACE");
  });

  it("shows the lapse page, in place, for a stay whose hold ended", async () => {
    const { router } = openLive([viewIn("expired")]);
    expect(await screen.findByRole("heading", { level: 1, name: "The hold has lapsed Your room is no longer held" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(`/confirmation/${SAMPLE_STAY_ID}`);
  });

  it("says no such door for a stay the desk does not know, as the other stay pages do", async () => {
    openLive([apiError(404, "not_found")]);
    expect(await screen.findByRole("heading", { level: 1, name: "No such door on this floor Not found" })).toHaveFocus();
    expect(screen.getByRole("link", { name: "Back to the front desk" })).toHaveAttribute("href", "/");
  });

  it("shows the restless spirits with a countdown when rate limited", async () => {
    const { getStay } = openLive([apiError(429, "rate_limited", 8), viewIn("confirmed")]);
    expect(await screen.findByRole("heading", { name: "The spirits are restless" })).toBeInTheDocument();
    expect(screen.getAllByText(/8 seconds/).length).toBeGreaterThan(0);
    expect(getStay).toHaveBeenCalledTimes(1);
  });

  it("a stay id that is not one the desk issued shows not found and reads nothing", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const router = createMemoryRouter([{ path: "/confirmation/:stayId", element: <ConfirmationRoute /> }], { initialEntries: ["/confirmation/..%2F..%2Fsession"] });
    render(<RouterProvider router={router} />);
    expect(await screen.findByRole("heading", { level: 1, name: "No such door on this floor Not found" })).toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe("the payment page and the confirmation page never bounce a stay (R08.6.3)", () => {
  // Property over every state: start on either page, and the stay settles on one page and stays there.
  const PAGE: Partial<Record<StayState, string>> = {
    created: "ledger",
    held: "ledger",
    travelers_saved: "ledger",
    contact_saved: "ledger",
    prebooked: "ledger",
    ready_for_payment: "payment",
    price_changed: "payment",
    paying: "confirmation",
    booking: "confirmation",
    confirmed: "confirmation",
    booking_failed: "confirmation",
    payment_failed: "payment",
    cancelled: "payment",
  };

  it.each(STAY_STATES)("%s settles on one page whichever of the two it is opened on", async (state) => {
    const settledOn = async (start: "payment" | "confirmation") => {
      const { router, unmount } = openLive([viewIn(state)], `/${start}/${SAMPLE_STAY_ID}`);
      // Every settled page has an h1 (the price dialog hides the page behind it, hence `hidden`).
      await screen.findByRole("heading", { level: 1, hidden: true });
      const first = router.state.location.pathname;
      await act(async () => {});
      await act(async () => {});
      expect(router.state.location.pathname).toBe(first);
      unmount();
      return first;
    };
    const fromPayment = await settledOn("payment");
    const fromConfirmation = await settledOn("confirmation");
    const page = PAGE[state];
    if (page === undefined) {
      // A hold that ended is shown in place, on the page the guest opened.
      expect(fromPayment).toBe(`/payment/${SAMPLE_STAY_ID}`);
      expect(fromConfirmation).toBe(`/confirmation/${SAMPLE_STAY_ID}`);
    } else {
      expect(fromPayment).toBe(`/${page}/${SAMPLE_STAY_ID}`);
      expect(fromConfirmation).toBe(`/${page}/${SAMPLE_STAY_ID}`);
    }
  });
});

describe("the live confirmation is accessible at both levels", () => {
  it.each(FRIGHT)("has no serious or critical axe violations at %s: waiting, deed and refusal", async (level) => {
    await lampTo(level);
    for (const view of [viewIn("booking"), viewIn("confirmed"), viewIn("booking_failed")]) {
      const { unmount } = openLive([view]);
      await screen.findByRole("heading", { level: 1 });
      expect(await seriousViolations()).toEqual([]);
      unmount();
    }
  });
});

// ---- A return from the hosted page (spec 08 task 3.2, R08.6.4) ----

describe("the live confirmation after a return from the hosted page (?payment=return)", () => {
  const stripeView = (state: StayState, status: "pending" | "paid" | "failed" | "refunded" = "pending", over: Partial<StayView> = {}) =>
    viewIn(state, { payment: { mode: "stripe-test", status }, ...over });
  const returnEntry = `/confirmation/${SAMPLE_STAY_ID}?payment=return`;

  function openReturn(reads: Array<StayView | Error>, checkPayment: (id: string) => Promise<StayView>, entry = returnEntry, strict = false, after: StayView[] = []) {
    const clock = createClock(T0);
    const timers = createFakeTimers(clock);
    const queue = [...reads];
    let last = reads[reads.length - 1];
    const getStay = vi.fn(async () => {
      const next = queue.length > 1 ? queue.shift() : last;
      if (next instanceof Error) throw next;
      return next as StayView;
    });
    // The Worker records what the check found, so the next read of the stay shows it.
    const check = vi.fn(async (id: string) => {
      const answer = await checkPayment(id);
      queue.splice(0, queue.length, answer, ...after);
      last = after[after.length - 1] ?? answer;
      return answer;
    });
    const deps = { now: clock.now, timers, getStay, checkPayment: check };
    const router = createMemoryRouter(
      [
        { path: "/confirmation/:stayId", element: <ConfirmationStay stayId={SAMPLE_STAY_ID} deps={deps} /> },
        { path: "/payment/:stayId", element: <PaymentRoute stayId={SAMPLE_STAY_ID} deps={deps} restart={async () => stripeView("ready_for_payment", "failed")} /> },
        { path: "/hotel/:id", element: <h1>Hotel page</h1> },
      ],
      { initialEntries: [entry] },
    );
    const tree = <RouterProvider router={router} />;
    render(strict ? <StrictMode>{tree}</StrictMode> : tree);
    return { router, timers, getStay, check };
  }

  it("asks the Worker to check the payment once, takes the stay it answers with, and removes the query by replace", async () => {
    const { router, check, getStay } = openReturn([stripeView("paying")], async () => stripeView("booking", "paid"));
    expect(await screen.findByRole("heading", { level: 1, name: /Confirming your booking/ })).toBeInTheDocument();
    expect(check).toHaveBeenCalledTimes(1);
    expect(check).toHaveBeenCalledWith(SAMPLE_STAY_ID);
    expect(router.state.location.search).toBe("");
    expect(router.state.historyAction).toBe("REPLACE");
    // The answer is shown at once: no second read was needed to leave the paying state.
    expect(getStay.mock.calls.length).toBeLessThanOrEqual(1);
  });

  it("checks once even when the page mounts twice (React StrictMode)", async () => {
    const { check } = openReturn([stripeView("paying")], async () => stripeView("booking", "paid"), returnEntry, true);
    await screen.findByRole("heading", { level: 1, name: /Confirming your booking/ });
    expect(check).toHaveBeenCalledTimes(1);
  });

  it("then polls the stay as it does for a booking, down to the Deed", async () => {
    const { timers } = openReturn([stripeView("paying")], async () => stripeView("booking", "paid"), returnEntry, false, [stripeView("confirmed", "paid")]);
    await screen.findByRole("heading", { level: 1, name: /Confirming your booking/ });
    await poll(timers);
    await poll(timers);
    expect(await screen.findByRole("heading", { level: 1, name: "Deed of stay Booking confirmation" })).toBeInTheDocument();
  });

  it("sends a payment the Worker found unpaid to the payment page, where it says so and offers Pay again", async () => {
    const { router } = openReturn([stripeView("paying")], async () => stripeView("payment_failed", "failed"));
    expect(await screen.findByRole("heading", { level: 1, name: "The ferryman turned back Payment did not go through" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(`/payment/${SAMPLE_STAY_ID}`);
    expect(screen.getByRole("button", { name: "Pay again" })).toBeInTheDocument();
  });

  it("never trusts the address: a return to a stay that is not paying is read as it is, and says nothing of payment", async () => {
    const { check } = openReturn([stripeView("confirmed", "paid")], () => Promise.reject(apiError(409, "invalid_state")));
    expect(await screen.findByRole("heading", { level: 1, name: "Deed of stay Booking confirmation" })).toBeInTheDocument();
    expect(check).toHaveBeenCalledTimes(1);
  });

  it("shows the restless spirits when the check is rate limited, and checks again on the retry", async () => {
    const answers: Array<Error | StayView> = [apiError(429, "rate_limited", 0), stripeView("booking", "paid")];
    const { check } = openReturn([stripeView("paying")], async () => {
      const next = answers.shift();
      if (next instanceof Error) throw next;
      return next as StayView;
    });
    expect(await screen.findByRole("heading", { name: "The spirits are restless" })).toBeInTheDocument();
    await userEvent.click(await screen.findByRole("button", { name: /Try again/ }));
    expect(await screen.findByRole("heading", { level: 1, name: /Confirming your booking/ })).toBeInTheDocument();
    expect(check).toHaveBeenCalledTimes(2);
  });

  it.each([
    [`/confirmation/${SAMPLE_STAY_ID}`],
    [`/confirmation/${SAMPLE_STAY_ID}?payment=cancelled`],
    [`/confirmation/${SAMPLE_STAY_ID}?payment=true`],
  ])("makes no check for %s: a paying stay without the return flag is only read again", async (entry) => {
    const { check } = openReturn([stripeView("paying")], async () => stripeView("booking", "paid"), entry);
    expect(await screen.findByRole("heading", { level: 1, name: /Confirming your payment/ })).toBeInTheDocument();
    expect(check).not.toHaveBeenCalled();
  });

  it("claims a refund on a refused booking only when the stay records one", async () => {
    openReturn([stripeView("booking_failed", "paid")], async () => stripeView("booking_failed", "paid"));
    await screen.findByRole("heading", { level: 1, name: /Booking not confirmed/ });
    expect(screen.queryByText(/was refunded/)).not.toBeInTheDocument();
    expect(screen.getByText(/No refund is recorded on this stay yet\./)).toBeVisible();
  });
});

// ---- The lift (spec lift-scare) ----

const liftCues = () => playCue.mock.calls.map(([cue]) => cue as string).filter((cue) => cue !== "coin-drop");
const lift = () => document.querySelector<HTMLElement>('[data-part="lift"]');
const needle = () => document.querySelector<HTMLElement>('[data-part="lift-needle"]');
const scareOverlay = () => document.querySelector<HTMLElement>('[data-part="lift-scare"]');
const deedHeadingName = "Deed of stay Booking confirmation";

/** The page sees the stay waiting, then a read finds it confirmed: the ride ends with the Deed under the scare. */
async function rideToConfirmed() {
  const opened = openLive([viewIn("booking"), viewIn("confirmed")]);
  await screen.findByRole("heading", { level: 1, name: /Confirming your booking/ });
  await poll(opened.timers);
  await screen.findByRole("heading", { level: 1, name: deedHeadingName });
  return opened;
}

describe("the lift while the desk waits", () => {
  it.each(["paying", "booking"] as const)("at Witching Hour the needle stands at %s, the lift is hidden from assistive technology and the coin sounds once", async (state) => {
    openLive([viewIn(state)]);
    await screen.findByRole("heading", { level: 1, name: /Confirming your/ });
    expect(lift()).toHaveAttribute("aria-hidden", "true");
    expect(lift()).toHaveAttribute("data-stage", state);
    expect(needle()).toHaveAttribute("data-needle", state);
    expect(lift()?.querySelector("a, button, input, [tabindex]")).toBeNull();
    expect(playCue.mock.calls).toEqual([["coin-drop"]]);
    // Full screen (amended 2026-12-01, owner): the plate says the plain status; the notice keeps its words for
    // assistive technology and is marked so the stylesheet hides it from the eye.
    expect(lift()?.querySelector('[data-part="lift-plate"]')).toHaveTextContent(
      state === "paying" ? "Confirming your payment. This can take a few minutes. Nothing more to do." : "Booking your room. This can take a few minutes. Nothing more to do.",
    );
    expect(document.querySelector('[data-kind="waiting"]')).toHaveAttribute("data-lift", "");
  });

  it("moves the needle from paying to booking, keeps the notice's words and does not play the coin again", async () => {
    const { timers } = openLive([viewIn("paying"), viewIn("booking")]);
    await screen.findByRole("heading", { level: 1, name: /Confirming your payment/ });
    expect(needle()).toHaveAttribute("data-needle", "paying");
    await poll(timers);
    await screen.findByRole("heading", { level: 1, name: /Confirming your booking/ });
    expect(needle()).toHaveAttribute("data-needle", "booking");
    expect(document.querySelector('[data-kind="waiting"] [data-part="note"]')).toHaveTextContent("The desk is confirming your booking with the hotel. This can take a minute.");
    expect(playCue).toHaveBeenCalledTimes(1);
  });

  it("scrapes across the roof first after 2 s, then every 30 s, six times at most, through a move from paying to booking", async () => {
    const { timers, scene } = openLive([viewIn("paying"), viewIn("booking")]);
    await screen.findByRole("heading", { level: 1, name: /Confirming your payment/ });
    act(() => scene.advance(1_999));
    expect(liftCues()).toEqual([]);
    act(() => scene.advance(1));
    expect(liftCues()).toEqual(["roof-scrape"]);
    await poll(timers);
    await screen.findByRole("heading", { level: 1, name: /Confirming your booking/ });
    act(() => scene.advance(29_999));
    expect(liftCues()).toEqual(["roof-scrape"]);
    act(() => scene.advance(1));
    expect(liftCues()).toEqual(["roof-scrape", "roof-scrape"]);
    act(() => scene.advance(30_000 * 20));
    expect(liftCues()).toEqual(Array(6).fill("roof-scrape"));
    expect(scene.pending()).toBe(0);
  });

  it("draws no lift at Lights On, plays no lift cue, and the plain notice is all there is", async () => {
    await lampTo("lights-on");
    const { scene } = openLive([viewIn("booking")]);
    await screen.findByRole("heading", { level: 1, name: /Confirming your booking/ });
    act(() => scene.advance(120_000));
    expect(lift()).toBeNull();
    expect(liftCues()).toEqual([]);
    expect(screen.getByText("This page updates by itself.")).toBeVisible();
  });
});

describe("the scare when the booking is confirmed", () => {
  it("plays over the Deed, which is already there, focused and announced, with the needle at the ground floor", async () => {
    const { scene } = await rideToConfirmed();
    const overlay = scareOverlay();
    expect(overlay).not.toBeNull();
    expect(overlay).toHaveAttribute("aria-hidden", "true");
    expect(overlay).toHaveAttribute("data-phase", "jolt");
    expect(overlay?.querySelector("a, button, input, [tabindex]")).toBeNull();
    expect(overlay?.querySelector('[data-part="lift-needle"]')).toHaveAttribute("data-needle", "ground");
    // The Deed is under it in the same moment: code in the DOM, heading focused, the polite region saying so.
    expect(within(document.querySelector('[data-slot="deed"]') as HTMLElement).getByText(BOOKING_CODE)).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: deedHeadingName })).toHaveFocus();
    expect(live()).toHaveTextContent("Your booking is confirmed. The deed of stay is below.");
    expect(lift()).toBeNull();
    // The ride ends in order: the stop, the dark with no new cue, the face at the gate, the gate tearing open; gone by 2.4 s.
    expect(liftCues()).toEqual(["lift-jolt"]);
    act(() => scene.advance(300));
    expect(overlay).toHaveAttribute("data-phase", "dark");
    expect(liftCues()).toEqual(["lift-jolt"]);
    act(() => scene.advance(300));
    expect(overlay).toHaveAttribute("data-phase", "face");
    expect(liftCues()).toEqual(["lift-jolt", "scream"]);
    act(() => scene.advance(1_100));
    expect(overlay).toHaveAttribute("data-phase", "gate");
    expect(liftCues()).toEqual(["lift-jolt", "scream", "gate-rattle"]);
    act(() => scene.advance(300));
    expect(overlay).toHaveAttribute("data-phase", "reveal");
    act(() => scene.advance(399));
    expect(scareOverlay()).not.toBeNull();
    act(() => scene.advance(1));
    expect(scareOverlay()).toBeNull();
    expect(scene.pending()).toBe(0);
    expect(liftCues()).toEqual(["lift-jolt", "scream", "gate-rattle"]);
  });

  it.each([
    ["a key", () => fireEvent.keyDown(document.body, { key: "Tab" })],
    ["a pointer press", () => fireEvent.pointerDown(document.body)],
  ])("ends at once on %s, and plays no cue it had not reached", async (_label, press) => {
    const { scene } = await rideToConfirmed();
    act(() => scene.advance(300));
    expect(scareOverlay()).toHaveAttribute("data-phase", "dark");
    act(() => press());
    expect(scareOverlay()).toBeNull();
    expect(scene.pending()).toBe(0);
    act(() => scene.advance(5_000));
    expect(liftCues()).toEqual(["lift-jolt"]);
  });

  it("lets the press through: a click on Start a new search during the scare still goes there", async () => {
    const { router } = await rideToConfirmed();
    expect(scareOverlay()).not.toBeNull();
    await userEvent.click(screen.getByRole("link", { name: "Start a new search" }));
    expect(router.state.location.pathname).toBe("/");
    expect(scareOverlay()).toBeNull();
  });

  it("ends at once when the guest turns the lights on, even by a click with no key or pointer press (assistive technology)", async () => {
    await rideToConfirmed();
    const { getByRole } = render(<BrandLamp />);
    expect(scareOverlay()).not.toBeNull();
    act(() => getByRole("button", { name: LAMP_NAME_LIGHTS_ON }).click());
    expect(scareOverlay()).toBeNull();
    act(() => getByRole("button", { name: LAMP_NAME_LIGHTS_OFF }).click());
    expect(scareOverlay()).toBeNull();
    expect(screen.getByRole("heading", { level: 1, name: deedHeadingName })).toBeInTheDocument();
  });

  it("plays once in StrictMode: one jolt, one scream", async () => {
    const clock = createClock(T0);
    const timers = createFakeTimers(clock);
    const scene = createFakeTimers(createClock(T0));
    // StrictMode reads twice on mount, so the stay says booking until the test lets the hotel answer.
    let answered = false;
    const getStay = vi.fn(async () => viewIn(answered ? "confirmed" : "booking"));
    const deps = { now: clock.now, timers, getStay, sceneTimers: scene };
    const router = createMemoryRouter([{ path: "/confirmation/:stayId", element: <ConfirmationStay stayId={SAMPLE_STAY_ID} deps={deps} /> }], {
      initialEntries: [`/confirmation/${SAMPLE_STAY_ID}`],
    });
    render(
      <StrictMode>
        <RouterProvider router={router} />
      </StrictMode>,
    );
    await screen.findByRole("heading", { level: 1, name: /Confirming your booking/ });
    answered = true;
    await poll(timers);
    await screen.findByRole("heading", { level: 1, name: deedHeadingName });
    act(() => scene.advance(3_000));
    expect(liftCues()).toEqual(["lift-jolt", "scream", "gate-rattle"]);
    expect(scareOverlay()).toBeNull();
  });

  it("plays when the guest pressed Pay this visit, although the booking was confirmed before the first read", async () => {
    recordPayPress(SAMPLE_STAY_ID);
    const { scene } = openLive([viewIn("confirmed")]);
    const heading = await screen.findByRole("heading", { level: 1, name: deedHeadingName });
    expect(scareOverlay()).toHaveAttribute("data-phase", "jolt");
    expect(heading).toHaveFocus();
    expect(within(document.querySelector('[data-slot="deed"]') as HTMLElement).getByText(BOOKING_CODE)).toBeInTheDocument();
    expect(live()).toHaveTextContent("Your booking is confirmed. The deed of stay is below.");
    // The press is used once: a reload of the booked stay goes straight to the Deed.
    expect(payPressedThisVisit(SAMPLE_STAY_ID)).toBe(false);
    act(() => scene.advance(3_000));
    expect(liftCues()).toEqual(["lift-jolt", "scream", "gate-rattle"]);
    cleanup();
    const again = openLive([viewIn("confirmed")]);
    await screen.findByRole("heading", { level: 1, name: deedHeadingName });
    expect(scareOverlay()).toBeNull();
    act(() => again.scene.advance(3_000));
    expect(liftCues()).toEqual(["lift-jolt", "scream", "gate-rattle"]);
  });

  it("forgets a Pay press when the hotel refuses the booking, and plays no scare for it", async () => {
    recordPayPress(SAMPLE_STAY_ID);
    openLive([viewIn("booking_failed")]);
    await screen.findByRole("heading", { level: 1, name: "The desk could not book it Booking not confirmed" });
    expect(scareOverlay()).toBeNull();
    // The press is forgotten in an effect after the refusal renders.
    await waitFor(() => expect(payPressedThisVisit(SAMPLE_STAY_ID)).toBe(false));
  });

  it("does not play for a Pay press on another stay", async () => {
    recordPayPress("another-stay");
    openLive([viewIn("confirmed")]);
    await screen.findByRole("heading", { level: 1, name: deedHeadingName });
    expect(scareOverlay()).toBeNull();
    expect(payPressedThisVisit("another-stay")).toBe(true);
  });

  it("does not play for a stay confirmed on the first read with no Pay press this visit (a reload or a shared link)", async () => {
    const { scene } = openLive([viewIn("confirmed")]);
    await screen.findByRole("heading", { level: 1, name: deedHeadingName });
    expect(scareOverlay()).toBeNull();
    act(() => scene.advance(5_000));
    expect(liftCues()).toEqual([]);
  });

  // amended 2026-12-01, owner: the scare is always shown, however long the booking took.
  it("is put off, not skipped, when the document is hidden as the booking is confirmed, and plays once it is visible", async () => {
    recordPayPress(SAMPLE_STAY_ID);
    const { timers, scene } = openLive([viewIn("booking"), viewIn("confirmed")]);
    await screen.findByRole("heading", { level: 1, name: /Confirming your booking/ });
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    act(() => document.dispatchEvent(new Event("visibilitychange")));
    await poll(timers);
    await screen.findByRole("heading", { level: 1, name: deedHeadingName });
    expect(scareOverlay()).toBeNull();
    // Still owed: a reload while the tab is hidden would scare too.
    expect(payPressedThisVisit(SAMPLE_STAY_ID)).toBe(true);
    visibility.mockReturnValue("visible");
    act(() => document.dispatchEvent(new Event("visibilitychange")));
    expect(scareOverlay()).toHaveAttribute("data-phase", "jolt");
    expect(payPressedThisVisit(SAMPLE_STAY_ID)).toBe(false);
    act(() => scene.advance(3_000));
    expect(liftCues()).toEqual(["lift-jolt", "scream", "gate-rattle"]);
    visibility.mockRestore();
  });

  it("plays after a long wait: many waiting reads, then confirmed", async () => {
    const reads = [...Array.from({ length: 12 }, () => viewIn("booking")), viewIn("confirmed")];
    const { timers, scene } = openLive(reads);
    await screen.findByRole("heading", { level: 1, name: /Confirming your booking/ });
    for (let i = 0; i < 12 && !screen.queryByRole("heading", { level: 1, name: deedHeadingName }); i += 1) await poll(timers);
    await screen.findByRole("heading", { level: 1, name: deedHeadingName });
    expect(scareOverlay()).toHaveAttribute("data-phase", "jolt");
    act(() => scene.advance(3_000));
    expect(liftCues()).toEqual(["lift-jolt", "scream", "gate-rattle"]);
  });

  it("does not play at Lights On: no lift, no scare, no cue, the same Deed", async () => {
    await lampTo("lights-on");
    const { timers, scene } = openLive([viewIn("booking"), viewIn("confirmed")]);
    await screen.findByRole("heading", { level: 1, name: /Confirming your booking/ });
    await poll(timers);
    expect(await screen.findByRole("heading", { level: 1, name: deedHeadingName })).toHaveFocus();
    expect(scareOverlay()).toBeNull();
    expect(lift()).toBeNull();
    act(() => scene.advance(5_000));
    expect(liftCues()).toEqual([]);
    expect(screen.getByText(BOOKING_CODE)).toBeInTheDocument();
  });
});

describe("the stopped lift when the hotel refuses the booking", () => {
  it("hangs between floors, dark and still, beside the unchanged notice, with no scare and no cue", async () => {
    const { timers, scene } = openLive([viewIn("booking"), viewIn("booking_failed")]);
    await screen.findByRole("heading", { level: 1, name: /Confirming your booking/ });
    await poll(timers);
    const heading = await screen.findByRole("heading", { level: 1, name: "The desk could not book it Booking not confirmed" });
    expect(heading).toHaveFocus();
    expect(lift()).toHaveAttribute("data-stage", "stopped");
    expect(lift()).toHaveAttribute("aria-hidden", "true");
    expect(needle()).toHaveAttribute("data-needle", "between");
    expect(screen.getByText("The hotel did not confirm this booking. Nothing was charged. Search again for another room.")).toBeVisible();
    expect(screen.getByRole("link", { name: "Search again" })).toBeInTheDocument();
    expect(scareOverlay()).toBeNull();
    act(() => scene.advance(120_000));
    expect(liftCues()).toEqual([]);
  });

  it("draws nothing at Lights On, with the same words", async () => {
    await lampTo("lights-on");
    openLive([viewIn("booking_failed")]);
    await screen.findByRole("heading", { level: 1, name: "The desk could not book it Booking not confirmed" });
    expect(lift()).toBeNull();
    expect(screen.getByText("The hotel did not confirm this booking. Nothing was charged. Search again for another room.")).toBeVisible();
  });
});