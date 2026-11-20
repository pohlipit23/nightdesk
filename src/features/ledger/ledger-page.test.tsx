import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { StayView, Traveler } from "../../../shared/schemas/stay";
import { expectedTravelers } from "../../../shared/stay-rules";
import { SAMPLE_STAY_ID, sampleOffer, sampleStayView } from "../../../shared/testing/stay-view";
import { createRunGuard, StayGate, type StayGateApi } from "../../components/stay/stay-gate";
import { dialTo, FRIGHT, ledgerTestFields, SAMPLE_NOW, seriousViolations } from "../../components/stay/stay-test-utils";
import { ApiClientError } from "../../lib/api/client";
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

/** Renders the ledger alone, with a gate that records what the page asks of it. */
async function renderLedger(view = sampleStayView(), api = fakeApi(), gate = fakeGate(view)) {
  const playPen = vi.fn();
  inRouter(
    <div data-slot="stay-scene">
      <LedgerPage view={view} gate={gate} api={api} playPen={playPen} />
    </div>,
  );
  await screen.findByRole("group", { name: /Room 1/ });
  return { api, gate, playPen };
}

const SAVED: Traveler[] = expectedTravelers(sampleStayView().search, sampleOffer().rooms).map((t, i) => ({
  ...t,
  values: { title: "Ms", first_name: `Guest${i}`, last_name: "Lovelace" },
}));
const savedView = () =>
  sampleStayView({ state: "contact_saved", travelers: SAVED, contact: { values: { first_name: "Ada", last_name: "Lovelace", email: "ada@example.test" } } });

afterEach(async () => {
  await dialTo("dusk");
  vi.restoreAllMocks();
});

describe("the ledger's shape", () => {
  it("has one group per room and one block per guest, in search order (R06.4.1)", async () => {
    const view = sampleStayView({
      search: { ...sampleStayView().search, rooms: [{ adults: 2, children: [7] }, { adults: 1, children: [] }] },
      offer: sampleOffer({ rooms: [sampleOffer().rooms[0]!, { ...sampleOffer().rooms[0]!, idx: 1, name: "Lamp Room" }] }),
    });
    await renderLedger(view);
    const room1 = screen.getByRole("group", { name: "Room 1 - Garden Twin" });
    expect(within(room1).getAllByRole("group").map((g) => g.querySelector("legend")?.textContent)).toEqual(["Lead guest", "Adult 2", "Child 1, age 7"]);
    expect(within(room1).getByText("Age 7, as searched")).toBeInTheDocument();
    const room2 = screen.getByRole("group", { name: "Room 2 - Lamp Room" });
    expect(within(room2).getAllByRole("group").map((g) => g.querySelector("legend")?.textContent)).toEqual(["Adult 1"]);
  });

  it("names the plate 'Sign the ledger' with its plain meaning and moves focus to it", async () => {
    await renderLedger();
    expect(screen.getByRole("heading", { level: 1, name: "Sign the ledger Guest details" })).toHaveFocus();
  });

  it("gives each line its autocomplete token, scoped per guest after the lead (R06.4.2)", async () => {
    await renderLedger();
    const lead = screen.getByRole("group", { name: "Lead guest" });
    expect(within(lead).getByRole("textbox", { name: /Given name/ })).toHaveAttribute("autocomplete", "given-name");
    expect(within(lead).getByRole("textbox", { name: /Family name/ })).toHaveAttribute("autocomplete", "family-name");
    const second = screen.getByRole("group", { name: "Adult 2" });
    expect(within(second).getByRole("textbox", { name: /Given name/ })).toHaveAttribute("autocomplete", "section-guest2 given-name");
    const contact = screen.getByRole("group", { name: /Booking contact/ });
    expect(within(contact).getByRole("textbox", { name: /Email address/ })).toHaveAttribute("autocomplete", "section-contact email");
    expect(within(contact).getByRole("textbox", { name: /Phone number/ })).toHaveAttribute("autocomplete", "section-contact tel");
  });

  it("marks required lines in words and in ARIA, optional ones not at all", async () => {
    await renderLedger(savedView());
    const contact = screen.getByRole("group", { name: /Booking contact/ });
    const email = within(contact).getByRole("textbox", { name: /Email address/ });
    expect(email).toHaveAccessibleName("Email address required");
    expect(email).toHaveAttribute("aria-required", "true");
    const phone = within(contact).getByRole("textbox", { name: "Phone number" });
    expect(phone).not.toHaveAttribute("aria-required");
  });

  it("puts the confirmation notice beside the email (R06.4.7)", async () => {
    await renderLedger(sampleStayView({ state: "travelers_saved" }));
    expect(screen.getByRole("textbox", { name: /Email address/ })).toHaveAccessibleDescription(
      "Your booking confirmation will be sent to this address by the booking provider",
    );
  });

  it("holds the contact until the guests are saved", async () => {
    await renderLedger();
    const contact = screen.getByRole("group", { name: /Booking contact/ });
    expect(within(contact).getByRole("textbox", { name: /Email address/ })).toBeDisabled();
    expect(within(contact).getByText("Save the guests first")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save contact" })).toHaveAttribute("aria-disabled", "true");
  });
});

describe("validation", () => {
  it("checks a line on blur and links the plain error to it (R06.4.3, R06.4.5)", async () => {
    await renderLedger();
    const given = within(screen.getByRole("group", { name: "Lead guest" })).getByRole("textbox", { name: /Given name/ });
    await userEvent.click(given);
    await userEvent.tab();
    expect(given).toHaveAttribute("aria-invalid", "true");
    expect(given).toHaveAccessibleDescription("Given name - enter this detail.");
    await userEvent.type(given, "Ada");
    expect(given).not.toHaveAttribute("aria-invalid", "true");
  });

  it("on Save guests marks every line, sends nothing and focuses the first invalid line", async () => {
    const { api } = await renderLedger();
    await userEvent.click(screen.getByRole("button", { name: "Save guests" }));
    await waitFor(() => expect(document.activeElement?.closest("[data-key]")).toHaveAttribute("data-key", "t0.title"));
    expect(api.saveTravelers).not.toHaveBeenCalled();
    expect(screen.getAllByText("Family name - enter this detail.")).toHaveLength(2);
  });

  it("plays pen-scratch once when a line first becomes valid", async () => {
    const { playPen } = await renderLedger();
    const lead = screen.getByRole("group", { name: "Lead guest" });
    const given = within(lead).getByRole("textbox", { name: /Given name/ });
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
  for (const [i, group] of [screen.getByRole("group", { name: "Lead guest" }), screen.getByRole("group", { name: "Adult 2" })].entries()) {
    await userEvent.click(within(group).getByRole("combobox", { name: /Title/ }));
    await userEvent.click(await screen.findByRole("option", { name: "Ms" }));
    await userEvent.type(within(group).getByRole("textbox", { name: /Given name/ }), i === 0 ? name : "Grace");
    await userEvent.type(within(group).getByRole("textbox", { name: /Family name/ }), "Hopper");
  }
}

describe("saving", () => {
  it("saves the guests with the envelopes and the typed values, then says so", async () => {
    const { api, gate } = await renderLedger();
    await fillLead();
    await userEvent.click(screen.getByRole("button", { name: "Save guests" }));
    await screen.findByText("Guests entered in the ledger.");
    expect(api.saveTravelers).toHaveBeenCalledWith(SAMPLE_STAY_ID, [
      { room: 0, type: "adult", values: { title: "Ms", first_name: "Ada", last_name: "Hopper" } },
      { room: 0, type: "adult", values: { title: "Ms", first_name: "Grace", last_name: "Hopper" } },
    ]);
    expect(gate.apply).toHaveBeenCalledWith(expect.objectContaining({ state: "travelers_saved" }));
  });

  it("maps the Worker's field errors onto lines and focuses the first", async () => {
    const api = fakeApi({
      saveContact: vi.fn(async () => {
        throw apiError("invalid_request", 400, { fields: { "c.email": "Enter a valid email address" } });
      }),
    });
    await renderLedger(savedView(), api);
    await userEvent.click(screen.getByRole("button", { name: "Save contact" }));
    const email = screen.getByRole("textbox", { name: /Email address/ });
    await waitFor(() => expect(email).toHaveFocus());
    expect(email).toHaveAttribute("aria-invalid", "true");
    expect(email).toHaveAccessibleDescription(expect.stringContaining("Enter a valid email address"));
  });

  it("shows a rejection it cannot tie to a line as a note on the section", async () => {
    const api = fakeApi({
      saveContact: vi.fn(async () => {
        throw apiError("invalid_request", 400);
      }),
    });
    await renderLedger(savedView(), api);
    await userEvent.click(screen.getByRole("button", { name: "Save contact" }));
    const contact = screen.getByRole("group", { name: /Booking contact/ });
    expect(await within(contact).findByRole("alert")).toHaveTextContent("The booking system did not accept these details. Check them and save again.");
  });

  it("reads the stay again when the Worker says the stay moved on", async () => {
    const api = fakeApi({
      saveContact: vi.fn(async () => {
        throw apiError("invalid_state", 409);
      }),
    });
    const { gate } = await renderLedger(savedView(), api);
    await userEvent.click(screen.getByRole("button", { name: "Save contact" }));
    await waitFor(() => expect(gate.refresh).toHaveBeenCalled());
  });

  it("holds every forward action while the price waits, with the reason", async () => {
    await renderLedger(sampleStayView(), fakeApi(), fakeGate(sampleStayView(), { locked: true }));
    for (const name of ["Save guests", "Save contact", "Continue to payment"]) {
      const b = screen.getByRole("button", { name });
      expect(b).toHaveAttribute("aria-disabled", "true");
      expect(b).toHaveAttribute("aria-describedby", "lock-note");
    }
  });

  it("writes no guest value to storage, the URL or history (R06.4.8)", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const push = vi.spyOn(window.history, "pushState");
    const replace = vi.spyOn(window.history, "replaceState");
    await renderLedger();
    await fillLead("Zelda");
    await userEvent.click(screen.getByRole("button", { name: "Save guests" }));
    await screen.findByText("Guests entered in the ledger.");
    const written = [...setItem.mock.calls, ...push.mock.calls, ...replace.mock.calls].map((c) => JSON.stringify(c)).join(" ");
    expect(written).not.toContain("Zelda");
    expect(window.location.href).not.toContain("Zelda");
  });
});

/** The ledger inside the real gate, so routing by the prebook outcome is what the guest would see. */
function renderFlow(prebook: LedgerApi["prebook"]) {
  const api = fakeApi({ prebook: vi.fn(prebook) });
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
  it("prebooks a saved ledger and moves to the payment page", async () => {
    const { api, router } = renderFlow(async () => sampleStayView({ state: "ready_for_payment" }));
    await cont();
    expect(await screen.findByText("Payment page")).toBeInTheDocument();
    expect(api.saveTravelers).not.toHaveBeenCalled();
    expect(router.state.location.pathname).toBe(`/payment/${SAMPLE_STAY_ID}`);
  });

  it("saves unsaved sections first", async () => {
    const { api } = renderFlow(async () => sampleStayView({ state: "ready_for_payment" }));
    const email = await screen.findByRole("textbox", { name: /Email address/ });
    await userEvent.clear(email);
    await userEvent.type(email, "grace@example.test");
    await cont();
    await screen.findByText("Payment page");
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

  it("counts down a rate limit before Try again (R06.10.12)", async () => {
    renderFlow(async () => {
      throw apiError("rate_limited", 429, { retryAfter: 8 });
    });
    await cont();
    expect(await screen.findByRole("heading", { name: "The spirits are restless" })).toBeInTheDocument();
    expect(document.querySelector('[data-slot="api-error-countdown"]')).toHaveTextContent("Too many requests. Try again in 8 seconds.");
    expect(screen.getByRole("button", { name: "Try again" })).toHaveAttribute("aria-disabled", "true");
  });
});

describe("review fixes", () => {
  it("keeps the Worker's rejection on a line until its value changes", async () => {
    const api = fakeApi({
      saveContact: vi.fn(async () => {
        throw apiError("invalid_request", 400, { fields: { "c.email": "The booking system did not accept this detail." } });
      }),
    });
    await renderLedger(savedView(), api);
    await userEvent.click(screen.getByRole("button", { name: "Save contact" }));
    const email = screen.getByRole("textbox", { name: /Email address/ });
    await waitFor(() => expect(email).toHaveFocus());
    await userEvent.tab();
    expect(email).toHaveAttribute("aria-invalid", "true");
    await userEvent.type(email, "x");
    expect(email).not.toHaveAttribute("aria-invalid", "true");
  });

  it("holds every action through a rate limit, not only Try again", async () => {
    renderFlow(async () => {
      throw apiError("rate_limited", 429, { retryAfter: 8 });
    });
    await cont();
    await screen.findByRole("heading", { name: "The spirits are restless" });
    for (const name of ["Save guests", "Continue to payment"]) expect(screen.getByRole("button", { name })).toHaveAttribute("aria-disabled", "true");
  });

  it("asks for the details again when the price check answers 409 and the stay stays on the ledger", async () => {
    renderFlow(async () => {
      throw apiError("invalid_state", 409);
    });
    await cont();
    expect(await screen.findByText(/asked for these details again/)).toBeInTheDocument();
  });

  it("counts a save that timed out as unsaved, so Continue sends it again", async () => {
    let calls = 0;
    const api = fakeApi({
      saveContact: vi.fn(async () => {
        calls += 1;
        if (calls === 1) throw apiError("partner_timeout", 504);
        return sampleStayView({ state: "contact_saved" });
      }),
    });
    await renderLedger(savedView(), api);
    await userEvent.click(screen.getByRole("button", { name: "Save contact" }));
    expect(await screen.findByText("The line went quiet. The desk could not confirm the save - try again.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Continue to payment" }));
    await waitFor(() => expect(api.prebook).toHaveBeenCalled());
    expect(api.saveContact).toHaveBeenCalledTimes(2);
  });

  it("fills saved children by age, whatever order they were saved in", async () => {
    const search = { ...sampleStayView().search, rooms: [{ adults: 1, children: [7, 10] }] };
    const saved: Traveler[] = [
      { room: 0, type: "adult", values: { first_name: "Ada" } },
      { room: 0, type: "child", age: 10, values: { first_name: "Ten" } },
      { room: 0, type: "child", age: 7, values: { first_name: "Seven" } },
    ];
    await renderLedger(sampleStayView({ search, state: "travelers_saved", travelers: saved }));
    const seven = screen.getByRole("group", { name: "Child 1, age 7" });
    expect(within(seven).getByRole("textbox", { name: /Given name/ })).toHaveValue("Seven");
    const ten = screen.getByRole("group", { name: "Child 2, age 10" });
    expect(within(ten).getByRole("textbox", { name: /Given name/ })).toHaveValue("Ten");
  });
});

describe("accessibility", () => {
  it.each(FRIGHT)("has no serious or critical axe violations at %s, with errors showing", async (level) => {
    await dialTo(level);
    await renderLedger();
    expect(await seriousViolations()).toEqual([]);
    await userEvent.click(screen.getByRole("button", { name: "Save guests" }));
    await screen.findAllByText("Family name - enter this detail.");
    expect(await seriousViolations()).toEqual([]);
  });
});
