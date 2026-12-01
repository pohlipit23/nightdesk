import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { useState } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sampleStayView, SAMPLE_STAY_ID } from "../../../shared/testing/stay-view";
import type { StayView } from "../../../shared/schemas/stay";
import { viewOf } from "../../theme/fright";
import type { FrightView } from "../../theme/fright";
import { FRIGHT_LEVELS } from "../../theme/tokens";
import { pageTurns } from "../../components/blood/page-turn";
import { lampTo } from "../../components/stay/stay-test-utils";
import { ApiClientError } from "../../lib/api/client";
import { payPressedThisVisit } from "../../lib/stay/pay-press";
import PaymentPage from "./payment-page";
import type { PaymentPageProps } from "./payment-page";
import type { PaymentProvider } from "./payment-provider";

// The real provider for a test-balance stay posts through the stays client; nothing here reaches the network.
const api = vi.hoisted(() => ({ startPayment: vi.fn() }));
vi.mock("../../lib/api/stays", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../lib/api/stays")>()),
  startPayment: api.startPayment,
}));

// The page reads the level through useFrightView only; each case sets the view the dial would give.
const fright = vi.hoisted(() => ({ view: null as FrightView | null }));
vi.mock("../../theme/fright", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../theme/fright")>();
  return { ...actual, useFrightView: () => fright.view ?? actual.viewOf("witching-hour") };
});

const NOW = Date.parse("2026-11-20T12:00:00.000Z");
const PAY_NAME = "Pay the ferryman, pay USD\u00a0486 and book";

function readyView(over: Partial<StayView> = {}): StayView {
  return sampleStayView({
    state: "ready_for_payment",
    expiresAt: "2026-11-20T12:25:00.000Z",
    dueAtHotel: ["City tax, USD 4 per guest per night", "Payable at the hotel in USD by: Credit card, Cash"],
    travelers: [
      { room: 0, type: "adult", values: { first_name: "Ada", last_name: "Thornfield" } },
      { room: 0, type: "adult", values: { first_name: "Edmund", last_name: "Thornfield" } },
    ],
    contact: { values: { email: "ada.thornfield@example.com" } },
    contactEmail: "ada.thornfield@example.com",
    ...over,
  });
}

function show(props: Partial<PaymentPageProps> = {}, view = readyView()) {
  const router = createMemoryRouter(
    [
      { path: "/payment/:stayId", element: <PaymentPage now={() => NOW} {...props} view={view} /> },
      { path: "/hotel/:id", element: <h1>Hotel page</h1> },
      { path: "/confirmation/:stayId", element: <h1>Confirmation page</h1> },
    ],
    { initialEntries: [`/payment/${SAMPLE_STAY_ID}`] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

async function seriousViolations(): Promise<string[]> {
  // Contrast needs real layout; the browser run (e2e and the visual check) covers it.
  const result = await axe.run(document.body, { rules: { "color-contrast": { enabled: false } } });
  return result.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id);
}

/** The value of one of the sheet's entries ("name" or "email"), the way the ledger wrote it. */
const entry = (kind: "name" | "email") => document.querySelector(`[data-part="entry"][data-entry="${kind}"] [data-part="entry-value"]`) as HTMLElement;

afterEach(() => {
  fright.view = null;
});

describe("PaymentPage", () => {
  it("shows every item R06.8.1 lists for a stay in ready_for_payment", () => {
    show();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Pay the ferryman Payment");
    expect(screen.getByText("The Lantern Rooms")).toBeInTheDocument();
    expect(screen.getByText("10 Dec 2026 to 12 Dec 2026, 2 nights")).toBeInTheDocument();
    expect(screen.getByText("1 room, 2 adults")).toBeInTheDocument();
    expect(screen.getByText("Room 1").nextElementSibling).toHaveTextContent("Garden Twin, Room only");
    expect(screen.getAllByText("USD 486").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("USD 243 average per night, 2 nights")).toBeInTheDocument();
    // The closet, open on this page, with the due-at-hotel lines.
    const closet = screen.getByRole("button", { name: "Skeletons in the closet Taxes and fees" });
    expect(closet).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("City tax, USD 4 per guest per night")).toBeVisible();
    // The curse clause as a heading in this page's outline.
    expect(screen.getByRole("heading", { level: 2, name: /^The curse clause/ })).toBeInTheDocument();
    expect(screen.getByText("Free to cancel until 8 Dec 2026, 18:00 UTC")).toBeInTheDocument();
    expect(entry("name")).toHaveTextContent("Ada Thornfield");
    expect(entry("email")).toHaveTextContent("ada.thornfield@example.com");
  });

  it("keeps exact cents on the payment page, in the total, the Pay control, the average and the closet (amended 2026-11-22)", () => {
    const view = readyView({ total: { amount: 48649, currency: "USD" } });
    show({}, { ...view, offer: { ...view.offer, total: { amount: 48649, currency: "USD" }, tax: { amount: 5837, currency: "USD" } } });
    expect(screen.getAllByText("USD 486.49").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByRole("button", { name: "Pay the ferryman, pay USD 486.49 and book" })).toBeInTheDocument();
    expect(screen.getByText("USD 243.25 average per night, 2 nights")).toBeInTheDocument();
    expect(screen.getByText("Taxes").nextElementSibling).toHaveTextContent("USD 58.37");
    expect(screen.getByText("Room price before tax").nextElementSibling).toHaveTextContent("USD 428.12");
  });

  it("shows the email the Worker resolved, not a value it guesses from the contact keys", () => {
    show({}, readyView({ contact: { values: { email_address: "ada@example.com", booking_email: "edmund@example.com" } }, contactEmail: "edmund@example.com" }));
    expect(entry("email")).toHaveTextContent("edmund@example.com");
    expect(screen.queryByText("ada@example.com")).not.toBeInTheDocument();
  });

  it("says Not recorded when the Worker resolved no email, in ink and not in blood", () => {
    show({}, readyView({ contactEmail: null }));
    expect(entry("email")).toHaveTextContent("Not recorded");
    expect(entry("email")).toHaveAttribute("data-missing");
  });

  it("moves focus to the heading and names the document on load", () => {
    show();
    expect(screen.getByRole("heading", { level: 1 })).toHaveFocus();
    expect(document.title).toBe("Payment - Night Desk");
  });

  it("says the hotel fees could not be loaded when dueAtHotel is null, never None reported", () => {
    show({}, readyView({ dueAtHotel: null }));
    expect(screen.getByText("Hotel fees could not be loaded. Ask the hotel before you travel.")).toBeVisible();
    expect(screen.queryByText("None reported")).not.toBeInTheDocument();
  });

  it("says None reported when the hotel fees were read and there are none", () => {
    show({}, readyView({ dueAtHotel: [] }));
    expect(screen.getByText("None reported")).toBeVisible();
  });

  it("says plainly when the hotel name could not be loaded", () => {
    show({}, readyView({ hotel: { id: "nd-h-1001", name: null } }));
    expect(screen.getByText("Hotel name could not be loaded")).toBeInTheDocument();
  });

  it("shows the hold as a clock time, with minutes only in its last five (R06.8.2)", () => {
    show({ now: () => NOW });
    expect(screen.getByText(/^Held until \d\d:\d\d$/)).toBeInTheDocument();
  });

  it("counts the minutes in the last five", () => {
    show({ now: () => Date.parse("2026-11-20T12:21:30.000Z") });
    expect(screen.getByText(/^Held until \d\d:\d\d, 4 minutes left$/)).toBeInTheDocument();
  });

  it("renders the Pay control with its name, agent attribute and aria-disabled; a press calls nothing (R06.8.3, R06.8.4)", async () => {
    const begin = vi.fn(async () => ({ kind: "unavailable" as const }));
    const provider: PaymentProvider = { id: "spy", isAvailable: () => false, begin };
    show({ provider });
    const pay = screen.getByRole("button", { name: PAY_NAME });
    expect(pay).toHaveTextContent("Pay the ferryman");
    expect(pay).toHaveAttribute("data-agent-confirm", "Pays the total and books the room");
    expect(pay).toHaveAttribute("aria-disabled", "true");
    expect(pay).toHaveAccessibleDescription(/Card payment opens in the next release/);
    await userEvent.click(pay);
    expect(begin).not.toHaveBeenCalled();
  });

  it("with an available provider, a press begins payment once and hands its start to the checkout handoff", async () => {
    const start = { kind: "redirect" as const, url: "https://pay.example.test/checkout" };
    const begin = vi.fn(async () => start);
    const handoff = vi.fn(() => true);
    show({ provider: { id: "test", isAvailable: () => true, begin }, handoff });
    const pay = screen.getByRole("button", { name: PAY_NAME });
    expect(pay).not.toHaveAttribute("aria-disabled");
    await userEvent.click(pay);
    await vi.waitFor(() => expect(handoff).toHaveBeenCalledWith(start));
    expect(begin).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it.each([
    ["the provider cannot start", () => Promise.reject(new Error("down")), () => true],
    ["the start cannot be followed", async () => ({ kind: "unavailable" as const }), () => false],
  ])("says so when %s, and the guest can press again", async (_, begin, handoff) => {
    const beginSpy = vi.fn(begin);
    show({ provider: { id: "test", isAvailable: () => true, begin: beginSpy }, handoff });
    const pay = screen.getByRole("button", { name: PAY_NAME });
    await userEvent.click(pay);
    expect(await screen.findByRole("alert")).toHaveTextContent("Payment could not start. Nothing was charged. Try again.");
    expect(pay).toHaveAccessibleDescription("Payment could not start. Nothing was charged. Try again.");
    await userEvent.click(pay);
    expect(beginSpy).toHaveBeenCalledTimes(2);
  });

  it("never follows a start that arrives after the hold lapsed", async () => {
    let clock = NOW;
    let resolve: (s: { kind: "redirect"; url: string }) => void = () => {};
    const begin = () => new Promise<{ kind: "redirect"; url: string }>((r) => (resolve = r));
    const handoff = vi.fn(() => true);
    show({ provider: { id: "test", isAvailable: () => true, begin }, handoff, now: () => clock });
    await userEvent.click(screen.getByRole("button", { name: PAY_NAME }));
    clock = Date.parse("2026-11-20T12:25:00.000Z");
    resolve({ kind: "redirect", url: "https://pay.example.test/checkout" });
    await new Promise((r) => setTimeout(r, 0));
    expect(handoff).not.toHaveBeenCalled();
  });

  it("starts nothing when pressed after the deadline, before the lapse timer has fired", async () => {
    const begin = vi.fn(async () => ({ kind: "redirect" as const, url: "https://pay.example.test/checkout" }));
    show({ provider: { id: "test", isAvailable: () => true, begin }, now: () => Date.parse("2026-11-20T12:26:00.000Z") });
    await userEvent.click(screen.getByRole("button", { name: PAY_NAME }));
    expect(begin).not.toHaveBeenCalled();
  });

  it("never follows a start once a price change came to wait while it was pending", async () => {
    let resolve: (s: { kind: "redirect"; url: string }) => void = () => {};
    const begin = () => new Promise<{ kind: "redirect"; url: string }>((r) => (resolve = r));
    const handoff = vi.fn(() => true);
    const props = { provider: { id: "test", isAvailable: () => true, begin }, handoff, now: () => NOW };
    const view = readyView();
    let setBlocked: (b: boolean) => void = () => {};
    function Harness() {
      const [blocked, set] = useState(false);
      setBlocked = set;
      return <PaymentPage {...props} view={view} blocked={blocked} />;
    }
    render(<RouterProvider router={createMemoryRouter([{ path: "/", element: <Harness /> }])} />);
    await userEvent.click(screen.getByRole("button", { name: PAY_NAME }));
    act(() => setBlocked(true));
    // Same page, still mounted: only the waiting price change stops the start.
    expect(screen.getByRole("button", { name: PAY_NAME })).toHaveAttribute("aria-disabled", "true");
    resolve({ kind: "redirect", url: "https://pay.example.test/checkout" });
    await new Promise((r) => setTimeout(r, 0));
    expect(handoff).not.toHaveBeenCalled();
  });

  it("shows the minutes from the moment the last five begin", async () => {
    vi.useFakeTimers();
    try {
      let clock = Date.parse("2026-11-20T12:20:00.000Z"); // exactly 5:00 left
      show({ now: () => clock });
      expect(screen.getByText(/^Held until \d\d:\d\d$/)).toBeInTheDocument();
      clock += 1;
      await act(async () => vi.advanceTimersByTime(1));
      expect(screen.getByText(/^Held until \d\d:\d\d, 5 minutes left$/)).toBeInTheDocument();
      clock += 60_000;
      await act(async () => vi.advanceTimersByTime(60_000));
      expect(screen.getByText(/^Held until \d\d:\d\d, 4 minutes left$/)).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("uses the factory's noop provider by default", () => {
    show();
    expect(screen.getByRole("button", { name: PAY_NAME })).toHaveAttribute("aria-disabled", "true");
  });

  it("holds Pay with the reason while a price change waits", () => {
    show({ blocked: true });
    expect(screen.getByRole("button", { name: PAY_NAME })).toHaveAccessibleDescription("Accept the new price or choose another room first");
  });

  it("renders nothing for an empty judge notice (R06.8.6)", () => {
    show();
    const fare = screen.getByRole("heading", { name: "The fare What this stay costs" }).parentElement as HTMLElement;
    expect(fare.querySelector('[data-part="judge-notice"]')).toBeNull();
  });

  it("shows a non-empty judge notice above the Pay control", () => {
    show({ judgeNotice: "Use the test card 4242 4242 4242 4242." });
    const slip = screen.getByText("Use the test card 4242 4242 4242 4242.");
    const pay = screen.getByRole("button", { name: PAY_NAME });
    expect(slip.compareDocumentPosition(pay) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("explains locked details and starts again with this hotel (R06.8.7)", async () => {
    const router = show();
    const toggle = screen.getByRole("button", { name: "Change guest details" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    const panel = document.getElementById(toggle.getAttribute("aria-controls") ?? "") as HTMLElement;
    expect(within(panel).getByText(/Guest details are locked once the price has been checked\./)).toBeVisible();
    await userEvent.click(within(panel).getByRole("button", { name: "Start again with this hotel" }));
    expect(router.state.location.pathname).toBe("/hotel/nd-h-1001");
    expect(router.state.location.search).not.toContain("nd-search");
  });

  it.each(FRIGHT_LEVELS)("has no serious or critical axe violations at %s", async (level) => {
    fright.view = viewOf(level);
    show();
    const root = document.querySelector('[data-slot="payment-page"]');
    expect(root).toHaveAttribute("data-presentation", level === "lights-on" ? "plain" : "full");
    expect(await seriousViolations()).toEqual([]);
  });
});

describe("hands on the glass at the hand-off to the confirmation (R07.9.6)", () => {
  const start = { kind: "redirect" as const, url: "https://pay.example.test/checkout" };
  // The cover belongs to a hand-off that stays in the app; a hosted checkout is a full page load (see staysInApp).
  const available = (handoff: () => boolean, staysInApp = () => true) => ({
    provider: { id: "t", isAvailable: () => true, begin: async () => start },
    handoff,
    staysInApp,
  });

  it("covers the step when the provider's start is followed in the app", async () => {
    fright.view = viewOf("witching-hour");
    const off = pageTurns.mount();
    show(available(() => true));
    await userEvent.click(screen.getByRole("button", { name: PAY_NAME }));
    await vi.waitFor(() => expect(pageTurns.getSnapshot()).not.toBeNull());
    off();
    expect(pageTurns.getSnapshot()).toBeNull();
  });

  it("follows a hosted checkout by a full page load with no cover, because no in-memory turn survives it", async () => {
    fright.view = viewOf("witching-hour");
    const off = pageTurns.mount();
    const handoff = vi.fn(() => true);
    // The default: a redirect or form hand-off leaves the app.
    show({ provider: { id: "t", isAvailable: () => true, begin: async () => start }, handoff });
    await userEvent.click(screen.getByRole("button", { name: PAY_NAME }));
    await vi.waitFor(() => expect(handoff).toHaveBeenCalledWith(start));
    expect(pageTurns.getSnapshot()).toBeNull();
    off();
  });

  it("reads the motion preference again when the start arrives: Lights On rendered while it was pending means no cover", async () => {
    fright.view = viewOf("witching-hour");
    const off = pageTurns.mount();
    let resolve: (s: typeof start) => void = () => undefined;
    const begin = () => new Promise<typeof start>((r) => (resolve = r));
    const handoff = vi.fn(() => true);
    function Harness() {
      const [, setTick] = useState(0);
      return (
        <>
          <button type="button" onClick={() => setTick((n) => n + 1)}>
            Refresh
          </button>
          <PaymentPage now={() => NOW} view={readyView()} provider={{ id: "t", isAvailable: () => true, begin }} handoff={handoff} staysInApp={() => true} />
        </>
      );
    }
    render(
      <RouterProvider router={createMemoryRouter([{ path: "*", element: <Harness /> }], { initialEntries: [`/payment/${SAMPLE_STAY_ID}`] })} />,
    );
    await userEvent.click(screen.getByRole("button", { name: PAY_NAME }));
    fright.view = viewOf("lights-on");
    await userEvent.click(screen.getByRole("button", { name: "Refresh" }));
    await act(async () => resolve(start));
    expect(handoff).toHaveBeenCalledTimes(1);
    expect(pageTurns.getSnapshot()).toBeNull();
    off();
  });

  it("asks the fright store when the start resolves, not the last render: Lights On chosen in the same tick means no cover", async () => {
    // The rendered view stays full motion: nothing re-renders the page between the choice and the resolution.
    fright.view = viewOf("witching-hour");
    const off = pageTurns.mount();
    let resolve: (s: typeof start) => void = () => undefined;
    const begin = () => new Promise<typeof start>((r) => (resolve = r));
    const handoff = vi.fn(() => true);
    render(
      <RouterProvider
        router={createMemoryRouter(
          [{ path: "*", element: <PaymentPage now={() => NOW} view={readyView()} provider={{ id: "t", isAvailable: () => true, begin }} handoff={handoff} staysInApp={() => true} /> }],
          { initialEntries: [`/payment/${SAMPLE_STAY_ID}`] },
        )}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: PAY_NAME }));
    try {
      await lampTo("lights-on");
      await act(async () => resolve(start));
      expect(handoff).toHaveBeenCalledTimes(1);
      expect(pageTurns.getSnapshot()).toBeNull();
    } finally {
      await lampTo("witching-hour");
      off();
    }
  });

  it("does not cover a start that was not followed", async () => {
    fright.view = viewOf("witching-hour");
    const off = pageTurns.mount();
    show(available(() => false));
    await userEvent.click(screen.getByRole("button", { name: PAY_NAME }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(pageTurns.getSnapshot()).toBeNull();
    off();
  });
});

describe("countersigned (R07.9)", () => {
  it("shows the guest's thumbprint with their name and the desk's countersignature at the foot of the sheet at Witching Hour, drawn and hidden from assistive technology", () => {
    fright.view = viewOf("witching-hour");
    show();
    const foot = document.querySelector('[data-part="countersign"]') as HTMLElement;
    expect(foot).not.toBeNull();
    // The foot is inside the sheet, after the money and the terms.
    const sheet = document.querySelector('[data-part="sheet"]') as HTMLElement;
    expect(sheet.lastElementChild).toBe(foot);
    expect(foot.querySelector('svg[data-part="signed-thumb"]')).toHaveAttribute("aria-hidden", "true");
    expect(within(foot).getByText("Undersigned")).toBeVisible();
    expect(within(foot).getByText("Ada Thornfield")).toBeVisible();
    expect(within(foot).getByText("Countersigned by the night desk")).toBeVisible();
    expect(foot.querySelector('[data-slot="desk-mark"]')).toHaveAttribute("aria-hidden", "true");
  });

  // Amended 2026-11-22 (owner ruling): the OS reduced-motion setting is ignored; Lights On is what stops the motion.
  it("keeps the same two lines at Lights On with nothing drawn: plain words, no blood", () => {
    fright.view = viewOf("lights-on");
    show();
    const foot = document.querySelector('[data-part="countersign"]') as HTMLElement;
    expect(within(foot).getByText("Countersigned by the night desk")).toBeVisible();
    expect(within(foot).getByText("Undersigned")).toBeVisible();
    expect(within(foot).getByText("Ada Thornfield")).toBeVisible();
    expect(foot.querySelector("svg")).toBeNull();
    expect(document.querySelector('[data-slot="blood-echo"], [data-slot="blood-canvas"], [data-slot="desk-mark"]')).toBeNull();
  });

  it("keeps Pay inactive with its note, and never puts money, dates or terms in blood", async () => {
    fright.view = viewOf("witching-hour");
    show();
    const pay = screen.getByRole("button", { name: PAY_NAME });
    expect(pay).toHaveAttribute("aria-disabled", "true");
    expect(pay).toHaveAccessibleDescription(/Card payment opens in the next release/);
    // Blood is the guest's two entries, the thumbprint and the desk's mark; the totals, the dates and the terms are outside them.
    const blood = [...document.querySelectorAll('[data-part="entry-value"], [data-part="countersign"] svg')];
    expect(blood.length).toBeGreaterThan(0);
    for (const total of document.querySelectorAll('[data-part="tot"] b')) {
      expect(blood.some((el) => el.contains(total))).toBe(false);
    }
    for (const part of document.querySelectorAll('[data-part="facts"], [data-slot="closet"], [data-slot="curse-clause"]')) {
      expect(blood.some((el) => el.contains(part) || part.contains(el))).toBe(false);
    }
  });
});

describe("the contract sheet, countersigned (amended 2026-11-22, ledger and payment layout)", () => {
  const sheet = () => document.querySelector('[data-slot="payment-page"] [data-part="sheet"]') as HTMLElement;

  it("is a leaf of the book of accounts, naming the undersigned guest in the contract sentence", () => {
    show();
    expect(within(sheet()).getByRole("heading", { level: 2, name: "The book of accounts Your stay and its price" })).toBeInTheDocument();
    expect(sheet().querySelector('[data-part="terms-clause"]')?.textContent).toBe(
      "Ada Thornfield takes Garden Twin at The Lantern Rooms for two nights and agrees to the house rules, which are few and are enforced.",
    );
  });

  it("puts the guest's entries first, as rows with a label and a value: Name and Letters to", () => {
    show();
    const rows = [...sheet().querySelectorAll('[data-part="entry"]')];
    expect(rows.map((r) => r.getAttribute("data-entry"))).toEqual(["name", "email"]);
    expect(rows[0]?.querySelector('[data-part="entry-label"]')).toHaveTextContent("Name, lead guest");
    expect(rows[1]?.querySelector('[data-part="entry-label"]')).toHaveTextContent("Letters to, contact email");
    // Entries come before the stay, the total and the terms.
    const stay = sheet().querySelector('[data-part="stay"]') as HTMLElement;
    expect(rows[1]!.compareDocumentPosition(stay) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("keeps the entries as real text for every reader: the value is in the page, not in a picture or an aria-hidden echo", () => {
    show();
    for (const el of document.querySelectorAll('[data-part="entry-value"]')) {
      expect(el.closest('[aria-hidden="true"]')).toBeNull();
    }
    expect(within(entry("name")).getByText("Ada Thornfield")).toBeVisible();
  });

  it("keeps the exact decimal amounts and the dates and terms in plain type", () => {
    show();
    for (const text of ["USD 486", "USD 243 average per night, 2 nights", "10 Dec 2026 to 12 Dec 2026, 2 nights"]) {
      for (const el of screen.getAllByText(text)) expect(el.closest('[data-part="entry-value"]')).toBeNull();
    }
    expect(screen.getByText("Free to cancel until 8 Dec 2026, 18:00 UTC")).toBeVisible();
  });
});

describe("the book of accounts by candlelight (amended 2026-11-22, owner feedback: a much creepier payment page)", () => {
  it("lights the page by a candle and writes faint notes in its margins, all hidden from assistive technology, at Witching Hour", () => {
    show();
    const candle = document.querySelector('[data-part="candlelight"]');
    expect(candle).toHaveAttribute("aria-hidden", "true");
    const margins = document.querySelector('[data-part="marginalia"]') as HTMLElement;
    expect(margins).toHaveAttribute("aria-hidden", "true");
    const notes = [...margins.querySelectorAll('[data-part="margin-note"]')].map((n) => n.textContent ?? "");
    expect(notes.length).toBeGreaterThanOrEqual(3);
    // About the book and the house: never money, a date or a term, never aimed at the guest.
    for (const note of notes) expect(note).not.toMatch(/\d|USD|cancel|you\b|your\b/i);
  });

  it("has no candle and no notes at Lights On", () => {
    fright.view = viewOf("lights-on");
    show();
    expect(document.querySelector('[data-part="candlelight"], [data-part="marginalia"]')).toBeNull();
  });

  it("writes the guest's name as signed, in blood, as real text", () => {
    show();
    const name = entry("name");
    expect(name.querySelector('[data-slot="blood-ink"] [data-part="ink-text"]')).toHaveTextContent("Ada Thornfield");
    expect(name.closest('[aria-hidden="true"]')).toBeNull();
  });

  it("sets the total as the balance owing, with its plain meaning beside it, in type", () => {
    show();
    const total = document.querySelector('[data-part="sheet"] [data-part="total"] [data-part="tot"]') as HTMLElement;
    expect(within(total).getByText("Balance owing")).toBeInTheDocument();
    expect(within(total).getByText("Total charged now")).toBeInTheDocument();
    expect(total.querySelector("b")).toHaveTextContent(/^USD.486$/);
    expect(total.closest('[data-slot="blood-ink"], [data-slot="blood-echo"]')).toBeNull();
  });

  it("seals the desk's countersignature in wax at Witching Hour", () => {
    show();
    expect(document.querySelector('[data-part="countersign"] [data-slot="desk-seal"] [data-part="wax-seal"]')).not.toBeNull();
  });
});

describe("the test-balance provider on the page (R08.6.1, R08.6.2)", () => {
  const live = () => readyView({ payment: { mode: "test-balance", status: "unpaid" } });
  const booking = () => ({ ...live(), state: "booking" as const, payment: { mode: "test-balance" as const, status: "paid" as const } });
  const apiError = (code: "invalid_state" | "rate_limited" | "session_rejected", status: number, retryAfter?: number) =>
    new ApiClientError({ code, message: "m", correlationId: "c1", ...(retryAfter === undefined ? {} : { retryAfter }) }, status);
  const press = () => userEvent.click(screen.getByRole("button", { name: PAY_NAME }));

  afterEach(() => {
    api.startPayment.mockReset();
    window.sessionStorage.clear();
  });

  it("records the Pay press for this stay in this visit, so the confirmation page ends the lift's ride (spec lift-scare)", async () => {
    fright.view = viewOf("lights-on");
    api.startPayment.mockResolvedValue(booking());
    window.sessionStorage.clear();
    const router = show({}, live());
    expect(payPressedThisVisit(SAMPLE_STAY_ID)).toBe(false);
    await press();
    await vi.waitFor(() => expect(router.state.location.pathname).toBe(`/confirmation/${SAMPLE_STAY_ID}`));
    expect(payPressedThisVisit(SAMPLE_STAY_ID)).toBe(true);
  });

  it("makes Pay available, hides the demo skip, says test mode and says that a press accepts the terms", () => {
    fright.view = viewOf("lights-on");
    show({}, live());
    const pay = screen.getByRole("button", { name: PAY_NAME });
    expect(pay).not.toHaveAttribute("aria-disabled");
    expect(pay).toHaveAccessibleDescription("Pressing Pay accepts the cancellation terms shown above.");
    expect(screen.getByText("Test mode. No card is charged.")).toBeVisible();
    expect(screen.queryByRole("button", { name: /Skip payment/ })).not.toBeInTheDocument();
    expect(document.querySelector('[data-part="demo"]')).toBeNull();
  });

  it("keeps Pay inactive, the demo skip and no judge notice for a stay whose mode is none", () => {
    fright.view = viewOf("lights-on");
    show({}, readyView());
    expect(screen.getByRole("button", { name: PAY_NAME })).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("button", { name: /Skip payment/ })).toBeInTheDocument();
    expect(document.querySelector('[data-part="judge-notice"]')).toBeNull();
    expect(screen.queryByText("Pressing Pay accepts the cancellation terms shown above.")).not.toBeInTheDocument();
  });

  it("a press posts for this stay once and moves in the app to its confirmation page", async () => {
    fright.view = viewOf("lights-on");
    api.startPayment.mockResolvedValue(booking());
    const router = show({}, live());
    await press();
    await vi.waitFor(() => expect(router.state.location.pathname).toBe(`/confirmation/${SAMPLE_STAY_ID}`));
    expect(api.startPayment).toHaveBeenCalledTimes(1);
    expect(api.startPayment).toHaveBeenCalledWith(SAMPLE_STAY_ID);
    expect(screen.getByRole("heading", { name: "Confirmation page" })).toBeInTheDocument();
  });

  it("takes a second press while the first is on its way as nothing", async () => {
    fright.view = viewOf("lights-on");
    let resolve: (v: ReturnType<typeof booking>) => void = () => undefined;
    api.startPayment.mockImplementation(() => new Promise((r) => (resolve = r)));
    const router = show({}, live());
    await press();
    await press();
    expect(api.startPayment).toHaveBeenCalledTimes(1);
    await act(async () => resolve(booking()));
    await vi.waitFor(() => expect(router.state.location.pathname).toBe(`/confirmation/${SAMPLE_STAY_ID}`));
  });

  it("plays the hands on the glass for the in-app move at Witching Hour, as a route start stays in the app", async () => {
    fright.view = viewOf("witching-hour");
    const off = pageTurns.mount();
    const handoff = vi.fn(() => true);
    show({ provider: { id: "t", isAvailable: () => true, begin: async () => ({ kind: "route", path: `/confirmation/${SAMPLE_STAY_ID}` }) }, handoff }, live());
    await press();
    await vi.waitFor(() => expect(pageTurns.getSnapshot()).not.toBeNull());
    expect(handoff).toHaveBeenCalledTimes(1);
    off();
  });

  it("a 409 invalid_state reads the stay again, and the page that is still there says payment could not start", async () => {
    fright.view = viewOf("lights-on");
    api.startPayment.mockRejectedValue(apiError("invalid_state", 409));
    const refresh = vi.fn(async () => undefined);
    const router = show({ refresh }, live());
    await press();
    expect(await screen.findByRole("alert")).toHaveTextContent("Payment could not start. Nothing was charged. Try again.");
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(router.state.location.pathname).toBe(`/payment/${SAMPLE_STAY_ID}`);
  });

  it("a rate limit shows the shared notice with its countdown, reads nothing again, and Try again presses Pay once more", async () => {
    fright.view = viewOf("lights-on");
    api.startPayment.mockRejectedValueOnce(apiError("rate_limited", 429, 0)).mockResolvedValueOnce(booking());
    const refresh = vi.fn(async () => undefined);
    const router = show({ refresh }, live());
    await press();
    expect(await screen.findByRole("heading", { name: "The spirits are restless" })).toBeInTheDocument();
    expect(document.querySelector('[data-slot="api-error-countdown"]')).toHaveTextContent("Too many requests. You can try again now.");
    expect(refresh).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    await vi.waitFor(() => expect(router.state.location.pathname).toBe(`/confirmation/${SAMPLE_STAY_ID}`));
    expect(api.startPayment).toHaveBeenCalledTimes(2);
  });

  it("a rate limit holds Try again until its countdown ends", async () => {
    fright.view = viewOf("lights-on");
    api.startPayment.mockRejectedValue(apiError("rate_limited", 429, 8));
    show({}, live());
    await press();
    expect(await screen.findByRole("heading", { name: "The spirits are restless" })).toBeInTheDocument();
    expect(document.querySelector('[data-slot="api-error-countdown"]')).toHaveTextContent("Too many requests. Try again in 8 seconds.");
    expect(screen.getByRole("button", { name: "Try again" })).toHaveAttribute("aria-disabled", "true");
  });

  it("a lost session shows the shared verification notice, and Try again presses Pay once more", async () => {
    fright.view = viewOf("lights-on");
    api.startPayment.mockRejectedValueOnce(apiError("session_rejected", 403)).mockResolvedValueOnce(booking());
    const router = show({}, live());
    await press();
    expect(await screen.findByRole("heading", { name: "The night clerk needs to see your face" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    await vi.waitFor(() => expect(router.state.location.pathname).toBe(`/confirmation/${SAMPLE_STAY_ID}`));
    expect(api.startPayment).toHaveBeenCalledTimes(2);
  });
});
