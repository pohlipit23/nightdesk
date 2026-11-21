import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { StayView, Traveler } from "../../../shared/schemas/stay";
import { expectedTravelers } from "../../../shared/stay-rules";
import { SAMPLE_STAY_ID, sampleOffer, sampleStayView } from "../../../shared/testing/stay-view";
import { createRunGuard, StayGate, type StayGateApi } from "../../components/stay/stay-gate";
import { lampTo, FRIGHT, ledgerTestFields, SAMPLE_NOW, seriousViolations } from "../../components/stay/stay-test-utils";
import { ApiClientError } from "../../lib/api/client";
import { hotelUrl } from "../../lib/stay/hotel-url";
import { LedgerPage, type LedgerApi } from "./ledger-page";

const apiError = (code: ApiClientError["body"]["code"], status: number, extra: Partial<ApiClientError["body"]> = {}) =>
  new ApiClientError({ code, message: "m", correlationId: "c", ...extra }, status);

function fakeApi(over: Partial<LedgerApi> = {}): LedgerApi & { [K in keyof LedgerApi]: ReturnType<typeof vi.fn> } {
  return {
    getStayFields: vi.fn(async () => ledgerTestFields()),
    saveTravelers: vi.fn(async () => sampleStayView({ state: "travelers_saved" })),
    saveContact: vi.fn(async () => sampleStayView({ state: "contact_saved" })),
    prebook: vi.fn(async () => sampleStayView({ state: "ready_for_payment" })),
    ...over,
  } as never;
}

function fakeGate(view: StayView, over: Partial<StayGateApi> = {}): StayGateApi {
  return {
    view,
    apply: vi.fn(),
    refresh: vi.fn(async () => undefined),
    run: createRunGuard(() => undefined).run,
    busy: false,
    locked: false,
    lockNoteId: "lock-note",
    now: () => SAMPLE_NOW,
    ...over,
  };
}

function inRouter(node: ReactNode) {
  render(<RouterProvider router={createMemoryRouter([{ path: "*", element: node }])} />);
}

const leadGroup = () => screen.getByRole("group", { name: /^Lead guest/ });

/** Renders the ledger alone, with a gate that records what the page asks of it. */
async function renderLedger(view = sampleStayView(), api = fakeApi(), gate = fakeGate(view)) {
  const playPen = vi.fn();
  inRouter(
    <div data-slot="stay-scene">
      <LedgerPage view={view} gate={gate} api={api} playPen={playPen} />
    </div>,
  );
  await screen.findByRole("group", { name: /^Lead guest/ });
  return { api, gate, playPen };
}

const SAVED: Traveler[] = expectedTravelers(sampleStayView().search, sampleOffer().rooms).map((t, i) =>
  i === 0 ? { ...t, values: { title: "Ms", first_name: "Ada", last_name: "Lovelace" } } : t,
);
const savedView = () =>
  sampleStayView({ state: "contact_saved", travelers: SAVED, contact: { values: { first_name: "Ada", last_name: "Lovelace", email: "ada@example.test" } } });

afterEach(async () => {
  await lampTo("witching-hour");
  vi.restoreAllMocks();
});

describe("the ledger's shape (R06.4.1, amended 2026-11-21, owner UAT)", () => {
  it("asks for the lead guest's title, names and email only, and lists the rest of the party as read-only lines", async () => {
    const view = sampleStayView({
      search: { ...sampleStayView().search, rooms: [{ adults: 2, children: [7] }, { adults: 1, children: [] }] },
      offer: sampleOffer({ rooms: [sampleOffer().rooms[0]!, { ...sampleOffer().rooms[0]!, idx: 1, name: "Lamp Room" }] }),
    });
    await renderLedger(view);
    expect(screen.getAllByRole("group").map((g) => g.querySelector("legend")?.textContent)).toEqual(["Lead guest Also the booking contact"]);
    const lead = leadGroup();
    expect(within(lead).getAllByRole("textbox").map((t) => t.getAttribute("autocomplete"))).toEqual(["given-name", "family-name", "email"]);
    expect(within(lead).getAllByRole("combobox", { name: /Title/ })).toHaveLength(1);
    expect(screen.queryByRole("textbox", { name: /Phone/ })).toBeNull();
    const party = screen.getByRole("region", { name: "Your party" });
    expect(within(party).getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["Room 1 - Garden Twin", "Room 2 - Lamp Room"]);
    expect(within(party).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Lead guest", "Adult 2", "Child 1, age 7", "Adult 1"]);
    expect(within(party).queryByRole("textbox")).toBeNull();
  });

  it("names the plate 'Sign the ledger' with its plain meaning and moves focus to it", async () => {
    await renderLedger();
    expect(screen.getByRole("heading", { level: 1, name: "Sign the ledger Guest details" })).toHaveFocus();
  });

  it("marks every line required in words and in ARIA", async () => {
    await renderLedger(savedView());
    const email = within(leadGroup()).getByRole("textbox", { name: /Email address/ });
    expect(email).toHaveAccessibleName("Email address required");
    expect(email).toHaveAttribute("aria-required", "true");
    for (const box of within(leadGroup()).getAllByRole("textbox")) expect(box).toHaveAttribute("aria-required", "true");
  });

  it("puts the confirmation notice beside the email (R06.4.7)", async () => {
    await renderLedger();
    expect(screen.getByRole("textbox", { name: /Email address/ })).toHaveAccessibleDescription(
      "Your booking confirmation will be sent to this address by the booking provider",
    );
  });

  it("has one action, Continue to payment", async () => {
    await renderLedger();
    expect(screen.queryByRole("button", { name: "Save guests" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Save contact" })).toBeNull();
    expect(screen.getByRole("button", { name: "Continue to payment" })).toBeInTheDocument();
  });
});

describe("validation", () => {
  it("checks a line on blur and links the plain error to it (R06.4.3, R06.4.5)", async () => {
    await renderLedger();
    const given = within(leadGroup()).getByRole("textbox", { name: /Given name/ });
    await userEvent.click(given);
    await userEvent.tab();
    expect(given).toHaveAttribute("aria-invalid", "true");
    expect(given).toHaveAccessibleDescription("Given name - enter this detail.");
    await userEvent.type(given, "Ada");
    expect(given).not.toHaveAttribute("aria-invalid", "true");
  });

  it("on Continue marks every line, sends nothing and focuses the first invalid line", async () => {
    const { api } = await renderLedger();
    await userEvent.click(screen.getByRole("button", { name: "Continue to payment" }));
    await waitFor(() => expect(document.activeElement?.closest("[data-key]")).toHaveAttribute("data-key", "lead.title"));
    expect(api.saveTravelers).not.toHaveBeenCalled();
    expect(screen.getByText("Family name - enter this detail.")).toBeInTheDocument();
    expect(screen.getByText("Email address - enter this detail.")).toBeInTheDocument();
  });

  it("plays pen-scratch once when a line first becomes valid", async () => {
    const { playPen } = await renderLedger();
    const given = within(leadGroup()).getByRole("textbox", { name: /Given name/ });
    await userEvent.type(given, "Ada");
    await userEvent.tab();
    expect(playPen).toHaveBeenCalledTimes(1);
    await userEvent.clear(given);
    await userEvent.type(given, "Ida");
    await userEvent.tab();
    expect(playPen).toHaveBeenCalledTimes(1);
  });
});

async function fillLead(name = "Ada") {
  const lead = leadGroup();
  await userEvent.click(within(lead).getByRole("combobox", { name: /Title/ }));
  await userEvent.click(await screen.findByRole("option", { name: "Ms" }));
  await userEvent.type(within(lead).getByRole("textbox", { name: /Given name/ }), name);
  await userEvent.type(within(lead).getByRole("textbox", { name: /Family name/ }), "Hopper");
  await userEvent.type(within(lead).getByRole("textbox", { name: /Email address/ }), "ada@example.test");
}

describe("saving", () => {
  it("sends the lead guest's lines to the lead traveler and the contact, the other guest bare, then prebooks", async () => {
    const { api, gate } = await renderLedger();
    await fillLead();
    await userEvent.click(screen.getByRole("button", { name: "Continue to payment" }));
    await waitFor(() => expect(api.prebook).toHaveBeenCalledTimes(1));
    expect(api.saveTravelers).toHaveBeenCalledWith(SAMPLE_STAY_ID, [
      { room: 0, type: "adult", values: { title: "Ms", first_name: "Ada", last_name: "Hopper" } },
      { room: 0, type: "adult", values: {} },
    ]);
    expect(api.saveContact).toHaveBeenCalledWith(SAMPLE_STAY_ID, { values: { first_name: "Ada", last_name: "Hopper", email: "ada@example.test" } });
    expect(api.saveTravelers.mock.invocationCallOrder[0]).toBeLessThan(api.saveContact.mock.invocationCallOrder[0]!);
    expect(gate.apply).toHaveBeenCalledWith(expect.objectContaining({ state: "travelers_saved" }));
    expect(gate.apply).toHaveBeenCalledWith(expect.objectContaining({ state: "ready_for_payment" }));
  });

  it("maps the Worker's field errors onto the line they came from and focuses it", async () => {
    const api = fakeApi({
      saveTravelers: vi.fn(async () => {
        throw apiError("invalid_request", 400, { fields: { "t0.last_name": "Family name - use 1 to 60 characters." } });
      }),
    });
    await renderLedger(sampleStayView(), api);
    await fillLead();
    await userEvent.click(screen.getByRole("button", { name: "Continue to payment" }));
    const family = within(leadGroup()).getByRole("textbox", { name: /Family name/ });
    await waitFor(() => expect(family).toHaveFocus());
    expect(family).toHaveAttribute("aria-invalid", "true");
    expect(api.saveContact).not.toHaveBeenCalled();
  });

  it("shows a refusal of a detail the ledger does not ask for as a note on the block, focused", async () => {
    const api = fakeApi({
      saveContact: vi.fn(async () => {
        throw apiError("invalid_request", 400, { fields: { "c.postcode": "The booking system did not accept this detail." } });
      }),
    });
    await renderLedger(sampleStayView(), api);
    await fillLead();
    await userEvent.click(screen.getByRole("button", { name: "Continue to payment" }));
    const note = await screen.findByRole("alert");
    expect(note).toHaveTextContent("The booking system did not accept this booking's details. Try again, or choose another room.");
    await waitFor(() => expect(note).toHaveFocus());
    expect(api.prebook).not.toHaveBeenCalled();
    expect(screen.getByRole("link", { name: "Choose another room" })).toHaveAttribute("href", hotelUrl(sampleStayView()));
  });

  it("keeps a traveler save through a contact save that went quiet: the retry sends the contact only, then prebooks", async () => {
    let calls = 0;
    const api = fakeApi({
      saveContact: vi.fn(async () => {
        calls += 1;
        if (calls === 1) throw apiError("partner_timeout", 504);
        return sampleStayView({ state: "contact_saved" });
      }),
    });
    await renderLedger(sampleStayView(), api);
    await fillLead();
    await userEvent.click(screen.getByRole("button", { name: "Continue to payment" }));
    expect(await screen.findByText("The line went quiet. The desk could not confirm the save - try again.")).toBeInTheDocument();
    expect(api.prebook).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(api.prebook).toHaveBeenCalledTimes(1));
    expect(api.saveTravelers).toHaveBeenCalledTimes(1);
    expect(api.saveContact).toHaveBeenCalledTimes(2);
    expect(api.saveContact.mock.invocationCallOrder[1]).toBeLessThan(api.prebook.mock.invocationCallOrder[0]!);
  });

  it("resends a contact the Worker reports changed elsewhere when the guests are saved", async () => {
    const elsewhere = { values: { first_name: "Ada", last_name: "Lovelace", email: "other@example.test" } };
    const api = fakeApi({ saveTravelers: vi.fn(async () => sampleStayView({ state: "contact_saved", travelers: SAVED, contact: elsewhere })) });
    await renderLedger(savedView(), api);
    await userEvent.click(within(leadGroup()).getByRole("combobox", { name: /Title/ }));
    await userEvent.click(await screen.findByRole("option", { name: "Dr" }));
    await userEvent.click(screen.getByRole("button", { name: "Continue to payment" }));
    await waitFor(() => expect(api.prebook).toHaveBeenCalledTimes(1));
    expect(api.saveContact).toHaveBeenCalledWith(SAMPLE_STAY_ID, { values: { first_name: "Ada", last_name: "Lovelace", email: "ada@example.test" } });
  });

  it("shows a refusal with no field as a note on the block", async () => {
    const api = fakeApi({
      saveContact: vi.fn(async () => {
        throw apiError("invalid_request", 400);
      }),
    });
    await renderLedger(sampleStayView(), api);
    await fillLead();
    await userEvent.click(screen.getByRole("button", { name: "Continue to payment" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("The booking system did not accept these details. Check them and try again.");
  });

  it("holds the action while the price waits, with the reason", async () => {
    await renderLedger(sampleStayView(), fakeApi(), fakeGate(sampleStayView(), { locked: true }));
    const b = screen.getByRole("button", { name: "Continue to payment" });
    expect(b).toHaveAttribute("aria-disabled", "true");
    expect(b).toHaveAttribute("aria-describedby", "lock-note");
  });

  it("writes no guest value to storage, the URL or history (R06.4.8)", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const push = vi.spyOn(window.history, "pushState");
    const replace = vi.spyOn(window.history, "replaceState");
    const { api } = await renderLedger();
    await fillLead("Zelda");
    await userEvent.click(screen.getByRole("button", { name: "Continue to payment" }));
    await waitFor(() => expect(api.prebook).toHaveBeenCalled());
    const written = [...setItem.mock.calls, ...push.mock.calls, ...replace.mock.calls].map((c) => JSON.stringify(c)).join(" ");
    expect(written).not.toContain("Zelda");
    expect(window.location.href).not.toContain("Zelda");
  });
});

/** The ledger inside the real gate, so routing by the prebook outcome is what the guest would see. */
function renderFlow(prebook: LedgerApi["prebook"], over: Partial<LedgerApi> = {}) {
  const api = fakeApi({ prebook: vi.fn(prebook), ...over });
  const getStay = vi.fn(async () => savedView());
  const router = createMemoryRouter(
    [
      {
        path: "/ledger/:stayId",
        element: (
          <StayGate stayId={SAMPLE_STAY_ID} expect="ledger" deps={{ getStay, now: () => SAMPLE_NOW }}>
            {(view, _apply, gate) => <LedgerPage view={view} gate={gate} api={api} playPen={() => undefined} />}
          </StayGate>
        ),
      },
      { path: "/payment/:stayId", element: <p>Payment page</p> },
    ],
    { initialEntries: [`/ledger/${SAMPLE_STAY_ID}`] },
  );
  render(<RouterProvider router={router} />);
  return { api, router };
}

const cont = async () => userEvent.click(await screen.findByRole("button", { name: "Continue to payment" }));

describe("Continue to payment (R06.6.6)", () => {
  it("fills a saved ledger from the stay, prebooks it and moves to the payment page", async () => {
    const { api, router } = renderFlow(async () => sampleStayView({ state: "ready_for_payment" }));
    expect(await screen.findByRole("textbox", { name: /Given name/ })).toHaveValue("Ada");
    expect(screen.getByRole("textbox", { name: /Email address/ })).toHaveValue("ada@example.test");
    await cont();
    expect(await screen.findByText("Payment page")).toBeInTheDocument();
    expect(api.saveTravelers).not.toHaveBeenCalled();
    expect(api.saveContact).not.toHaveBeenCalled();
    expect(router.state.location.pathname).toBe(`/payment/${SAMPLE_STAY_ID}`);
  });

  it("saves only the section a change touches", async () => {
    const { api } = renderFlow(async () => sampleStayView({ state: "ready_for_payment" }));
    const email = await screen.findByRole("textbox", { name: /Email address/ });
    await userEvent.clear(email);
    await userEvent.type(email, "grace@example.test");
    await cont();
    await screen.findByText("Payment page");
    expect(api.saveTravelers).not.toHaveBeenCalled();
    expect(api.saveContact).toHaveBeenCalledTimes(1);
    expect(api.prebook).toHaveBeenCalledTimes(1);
  });

  it("goes to the payment page with the price dialog when the prebook total moved", async () => {
    renderFlow(async () =>
      sampleStayView({
        state: "price_changed",
        total: { amount: 51000, currency: "USD" },
        priceChange: { previous: { amount: 48600, currency: "USD" }, current: { amount: 51000, currency: "USD" }, resumeTo: "ready_for_payment" },
      }),
    );
    await cont();
    expect(await screen.findByText("Payment page")).toBeInTheDocument();
  });

  it("shows 'This room slipped away' when the prebook finds error items", async () => {
    renderFlow(async () => sampleStayView({ state: "failed", failure: "room_unavailable" }));
    await cont();
    expect(await screen.findByRole("heading", { name: /This room slipped away/ })).toBeInTheDocument();
  });

  it("says the line went quiet on a timeout and offers Try again", async () => {
    let calls = 0;
    renderFlow(async () => {
      calls += 1;
      if (calls === 1) throw apiError("partner_timeout", 504);
      return sampleStayView({ state: "ready_for_payment" });
    });
    await cont();
    expect(await screen.findByText("The line went quiet. The price check did not finish - try again.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Payment page")).toBeInTheDocument();
  });

  it("counts down a rate limit before Try again, and holds Continue too (R06.10.12)", async () => {
    renderFlow(async () => {
      throw apiError("rate_limited", 429, { retryAfter: 8 });
    });
    await cont();
    expect(await screen.findByRole("heading", { name: "The spirits are restless" })).toBeInTheDocument();
    expect(document.querySelector('[data-slot="api-error-countdown"]')).toHaveTextContent("Too many requests. Try again in 8 seconds.");
    expect(screen.getByRole("button", { name: "Try again" })).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("button", { name: "Continue to payment" })).toHaveAttribute("aria-disabled", "true");
  });

  it("asks for the details again when the price check answers 409 and the stay stays on the ledger", async () => {
    renderFlow(async () => {
      throw apiError("invalid_state", 409);
    });
    await cont();
    expect(await screen.findByText(/asked for these details again/)).toBeInTheDocument();
  });

  it("counts a save that timed out as unsaved, so the next Continue sends it again", async () => {
    let calls = 0;
    const { api } = renderFlow(async () => sampleStayView({ state: "ready_for_payment" }), {
      saveContact: vi.fn(async () => {
        calls += 1;
        if (calls === 1) throw apiError("partner_timeout", 504);
        return sampleStayView({ state: "contact_saved" });
      }),
    });
    const email = await screen.findByRole("textbox", { name: /Email address/ });
    await userEvent.clear(email);
    await userEvent.type(email, "grace@example.test");
    await cont();
    expect(await screen.findByText("The line went quiet. The desk could not confirm the save - try again.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByText("Payment page");
    expect(api.saveContact).toHaveBeenCalledTimes(2);
  });

  it("keeps the Worker's rejection on a line until its value changes", async () => {
    renderFlow(async () => sampleStayView({ state: "ready_for_payment" }), {
      saveContact: vi.fn(async () => {
        throw apiError("invalid_request", 400, { fields: { "c.email": "The booking system did not accept this detail." } });
      }),
    });
    const email = await screen.findByRole("textbox", { name: /Email address/ });
    await userEvent.clear(email);
    await userEvent.type(email, "grace@example.test");
    await cont();
    await waitFor(() => expect(email).toHaveFocus());
    await userEvent.tab();
    expect(email).toHaveAttribute("aria-invalid", "true");
    await userEvent.type(email, "x");
    expect(email).not.toHaveAttribute("aria-invalid", "true");
  });
});

describe("accessibility", () => {
  it.each(FRIGHT)("has no serious or critical axe violations at %s, with errors showing", async (level) => {
    await lampTo(level);
    await renderLedger();
    expect(await seriousViolations()).toEqual([]);
    await userEvent.click(screen.getByRole("button", { name: "Continue to payment" }));
    await screen.findByText("Family name - enter this detail.");
    expect(await seriousViolations()).toEqual([]);
  });
});
