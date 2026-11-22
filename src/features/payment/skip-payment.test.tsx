import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sampleStayView, SAMPLE_STAY_ID } from "../../../shared/testing/stay-view";
import type { StayView } from "../../../shared/schemas/stay";
import { pageTurns } from "../../components/blood/page-turn";
import { viewOf } from "../../theme/fright";
import type { FrightView } from "../../theme/fright";
import { demoDeedOf } from "../confirmation/demo-state";
import PaymentPage from "./payment-page";
import type { PaymentProvider } from "./payment-provider";

const fright = vi.hoisted(() => ({ view: null as FrightView | null }));
vi.mock("../../theme/fright", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../theme/fright")>();
  return { ...actual, useFrightView: () => fright.view ?? actual.viewOf("witching-hour"), getFrightView: () => fright.view ?? actual.viewOf("witching-hour") };
});

const NOW = Date.parse("2026-11-20T12:00:00.000Z");
const SKIP = /^Skip payment \(demo\)/;

function readyView(over: Partial<StayView> = {}): StayView {
  return sampleStayView({
    state: "ready_for_payment",
    expiresAt: "2026-11-20T12:25:00.000Z",
    dueAtHotel: [],
    travelers: [
      { room: 0, type: "adult", values: { first_name: "Ada", last_name: "Thornfield" } },
      { room: 0, type: "adult", values: {} },
    ],
    contact: { values: { email: "ada.thornfield@example.com" } },
    contactEmail: "ada.thornfield@example.com",
    ...over,
  });
}

function show(provider?: PaymentProvider, view = readyView()) {
  const router = createMemoryRouter(
    [
      { path: "/payment/:stayId", element: <PaymentPage now={() => NOW} view={view} {...(provider ? { provider } : {})} /> },
      { path: "/confirmation/:stayId", element: <h1>Confirmation</h1> },
    ],
    { initialEntries: [`/payment/${SAMPLE_STAY_ID}`] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

afterEach(() => {
  fright.view = null;
  vi.restoreAllMocks();
});

describe("Skip payment (demo) (amended 2026-11-22, owner feedback)", () => {
  it("sits under the inactive Pay while card payment is closed, named by its words and described by its note", () => {
    show();
    const skip = screen.getByRole("button", { name: SKIP });
    expect(skip).toHaveAccessibleName("Skip payment (demo), show a demonstration confirmation");
    expect(skip).toHaveAccessibleDescription(/A demonstration only.*Nothing is booked and nothing is charged\./);
    // Pay keeps its place, its state and its note.
    const pay = screen.getByRole("button", { name: /^Pay the ferryman/ });
    expect(pay).toHaveAttribute("aria-disabled", "true");
    expect(pay).toHaveAccessibleDescription(/Card payment opens in the next release/);
    expect(pay.compareDocumentPosition(skip) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("is not offered once a provider can take payment", () => {
    const open: PaymentProvider = { id: "test", isAvailable: () => true, begin: vi.fn() };
    show(open);
    expect(screen.queryByRole("button", { name: SKIP })).toBeNull();
  });

  it("is held while a price change waits, as Pay is: a press makes no deed from the unaccepted total", async () => {
    const router = createMemoryRouter(
      [
        {
          path: "/payment/:stayId",
          element: (
            <>
              <p id="lock-note">The price changed. Answer the banner first.</p>
              <PaymentPage now={() => NOW} view={readyView()} blocked lockNoteId="lock-note" />
            </>
          ),
        },
        { path: "/confirmation/:stayId", element: <h1>Confirmation</h1> },
      ],
      { initialEntries: [`/payment/${SAMPLE_STAY_ID}`] },
    );
    render(<RouterProvider router={router} />);
    const skip = screen.getByRole("button", { name: SKIP });
    expect(skip).toHaveAttribute("aria-disabled", "true");
    expect(skip).toHaveAccessibleDescription(/^The price changed\. Answer the banner first\./);
    await userEvent.click(skip);
    expect(router.state.location.pathname).toBe(`/payment/${SAMPLE_STAY_ID}`);
  });

  it("goes to the demo confirmation with this stay's own details, and makes no request at all", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const begin = vi.fn();
    const router = show({ id: "noop", isAvailable: () => false, begin });
    await userEvent.click(screen.getByRole("button", { name: SKIP }));
    expect(router.state.location.pathname).toBe("/confirmation/demo");
    const deed = demoDeedOf(router.state.location.state);
    expect(deed).not.toBeNull();
    expect(deed).toMatchObject({
      hotelName: "The Lantern Rooms",
      checkIn: "2026-12-10",
      checkOut: "2026-12-12",
      nights: 2,
      party: { adults: 2, children: 0, rooms: 1 },
      leadGuest: "Ada Thornfield",
      total: readyView().total,
      countersigned: true,
    });
    // The booked demo's own code: it can never be read as a real booking.
    expect(deed?.bookingCode).toBe("ND-DEMO-0001");
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(begin).not.toHaveBeenCalled();
  });

  it("goes there under hands on the glass at Witching Hour, as every later step does", async () => {
    const unmount = pageTurns.mount();
    const start = vi.spyOn(pageTurns, "start");
    try {
      show();
      await userEvent.click(screen.getByRole("button", { name: SKIP }));
      expect(start).toHaveBeenCalledTimes(1);
    } finally {
      const turn = pageTurns.getSnapshot();
      if (turn !== null) pageTurns.end(turn.id);
      unmount();
    }
  });

  it("is a cut with no cover at Lights On", async () => {
    for (const view of [viewOf("lights-on")]) {
      fright.view = view;
      const unmount = pageTurns.mount();
      const start = vi.spyOn(pageTurns, "start");
      try {
        const router = show();
        await userEvent.click(screen.getByRole("button", { name: SKIP }));
        expect(router.state.location.pathname).toBe("/confirmation/demo");
        expect(start).not.toHaveBeenCalled();
      } finally {
        start.mockRestore();
        unmount();
        cleanup();
      }
    }
  });
});
