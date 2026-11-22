import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BOOKED_DEMO } from "../gallery/booked-demo";
import { DEMO_CONFIRMATION_PATH, demoDeedOf } from "./demo-state";
import ConfirmationRoute from "./index";

afterEach(() => vi.restoreAllMocks());

function open(entry: string | { pathname: string; state: unknown }) {
  const router = createMemoryRouter([{ path: "/confirmation/:stayId", element: <ConfirmationRoute /> }], { initialEntries: [entry] });
  render(<RouterProvider router={router} />);
  return router;
}

describe("/confirmation/:stayId in phase 1 (R07.10.4)", () => {
  it("shows only the not-found notice for a stay id, makes no request and shows no deed", async () => {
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
