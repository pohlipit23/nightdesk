import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { StayView, Traveler } from "../../../shared/schemas/stay";
import { expectedTravelers } from "../../../shared/stay-rules";
import { SAMPLE_STAY_ID, sampleOffer, sampleStayView } from "../../../shared/testing/stay-view";
import { pageTurns } from "../../components/blood/page-turn";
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

// At Witching Hour the step is the hold-to-sign button ("Sign, continue to payment"); at Lights On it is the plain Button.
const CONTINUE = /^(Sign, continue to payment|Continue to payment)$/;
const continueButton = () => screen.getByRole("button", { name: CONTINUE });
/** Presses the step the way every guest can: Enter on the sign button (it signs at once), a click on the plain Button. */
async function pressContinue(button: HTMLElement = continueButton()): Promise<void> {
  if (button.hasAttribute("data-sign")) {
    button.focus();
    await userEvent.keyboard("{Enter}");
  } else await userEvent.click(button);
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
    expect(screen.getAllByRole("group").map((g) => g.querySelector("legend")?.textContent)).toEqual(["Lead guest, also the booking contact"]);
    const lead = leadGroup();
    expect(within(lead).getAllByRole("textbox").map((t) => t.getAttribute("autocomplete"))).toEqual(["given-name", "family-name", "email"]);
    expect(within(lead).getAllByRole("combobox", { name: /Title/ })).toHaveLength(1);
    expect(screen.queryByRole("textbox", { name: /Phone/ })).toBeNull();
    const party = screen.getByRole("region", { name: "Your party" });
    expect(within(party).getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["Room 1 - Garden Twin", "Room 2 - Lamp Room"]);
    // The lead guest is the Name entry; each other guest is a "With" line (amended 2026-11-22, ledger and payment layout).
    expect(within(party).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["With Adult 2", "With Child 1, age 7", "With Adult 1"]);
    expect(within(party).queryByRole("textbox")).toBeNull();
  });

  it("names the party's room only when the party spans more than one, and lists nothing for a party of one", async () => {
    await renderLedger(sampleStayView({ search: { ...sampleStayView().search, rooms: [{ adults: 1, children: [] }] } }));
    expect(screen.queryByRole("region", { name: "Your party" })).toBeNull();
    expect(screen.queryByText(/need not write their names/)).toBeNull();
  });

  it("names the plate 'Sign the ledger' with its plain meaning and moves focus to it", async () => {
    await renderLedger();
    expect(screen.getByRole("heading", { level: 1, name: "Sign the ledger Guest details" })).toHaveFocus();
  });

  it("marks every line required in words and in ARIA", async () => {
    await renderLedger(savedView());
    const email = within(leadGroup()).getByRole("textbox", { name: /Email address/ });
    // The row's visible words first (WCAG 2.5.3), then the field's own label and the word "required".
    expect(email).toHaveAccessibleName("Letters to: Email address required");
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
    expect(continueButton()).toBeInTheDocument();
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
    await pressContinue();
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
    await pressContinue();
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
    await pressContinue();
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
    await pressContinue();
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
    await pressContinue();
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
    await pressContinue();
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
    await pressContinue();
    expect(await screen.findByRole("alert")).toHaveTextContent("The booking system did not accept these details. Check them and try again.");
  });

  it("holds the action while the price waits, with the reason", async () => {
    await renderLedger(sampleStayView(), fakeApi(), fakeGate(sampleStayView(), { locked: true }));
    const b = continueButton();
    expect(b).toHaveAttribute("aria-disabled", "true");
    // The sign button is also described by its hint (R07.8.5); the lock note is still there to say why it is held.
    expect((b.getAttribute("aria-describedby") ?? "").split(" ")).toContain("lock-note");
  });

  it("writes no guest value to storage, the URL or history (R06.4.8)", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const push = vi.spyOn(window.history, "pushState");
    const replace = vi.spyOn(window.history, "replaceState");
    const { api } = await renderLedger();
    await fillLead("Zelda");
    await pressContinue();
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

const cont = async () => pressContinue(await screen.findByRole("button", { name: CONTINUE }));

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
    expect(continueButton()).toHaveAttribute("aria-disabled", "true");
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
    await pressContinue();
    await screen.findByText("Family name - enter this detail.");
    expect(await seriousViolations()).toEqual([]);
  });
});

describe("signed in blood (R07.8, R07.9)", () => {
  it("names the sheet 'Terms of residence' with its plain meaning, under the plate", async () => {
    await renderLedger();
    expect(screen.getByRole("heading", { level: 2, name: "Terms of residence Guest details" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Sign the ledger Guest details" })).toBeInTheDocument();
  });

  it("has the hold-to-sign control at Witching Hour: its name, its hint and a thumb", async () => {
    await renderLedger();
    const sign = screen.getByRole("button", { name: "Sign, continue to payment" });
    expect(sign).toHaveAccessibleDescription("Hold to sign, or press Enter or Space");
    expect(screen.queryByRole("button", { name: "Continue to payment" })).toBeNull();
  });

  it("signs with Enter at once and runs the same continue path", async () => {
    const { api } = await renderLedger(savedView());
    await pressContinue();
    await waitFor(() => expect(api.prebook).toHaveBeenCalledTimes(1));
  });

  it("signs nothing on a quick press with a pointer", async () => {
    const { api } = await renderLedger(savedView());
    await userEvent.click(continueButton());
    expect(api.prebook).not.toHaveBeenCalled();
    expect(api.saveTravelers).not.toHaveBeenCalled();
  });

  it("plays the thumb-press cue when the guest signs", async () => {
    const playThumb = vi.fn();
    inRouter(
      <div data-slot="stay-scene">
        <LedgerPage view={savedView()} gate={fakeGate(savedView())} api={fakeApi()} playPen={vi.fn()} playThumb={playThumb} />
      </div>,
    );
    await screen.findByRole("group", { name: /^Lead guest/ });
    await pressContinue();
    expect(playThumb).toHaveBeenCalledTimes(1);
  });

  it("keeps the plain Continue button at Lights On, with no thumb and no hint", async () => {
    await lampTo("lights-on");
    const { api } = await renderLedger(savedView());
    const button = screen.getByRole("button", { name: "Continue to payment" });
    expect(button).not.toHaveAttribute("data-sign");
    expect(screen.queryByText(/Hold to sign/)).toBeNull();
    await userEvent.click(button);
    await waitFor(() => expect(api.prebook).toHaveBeenCalledTimes(1));
  });

  it("rewrites what is typed in blood on the field's rule, aria-hidden, and leaves the Input as it was", async () => {
    await renderLedger();
    const given = within(leadGroup()).getByRole("textbox", { name: /Given name/ });
    await userEvent.type(given, "Anna");
    expect(given).toHaveValue("Anna");
    expect(given).toHaveAttribute("autocomplete", "given-name");
    const line = given.closest('[data-key]') as HTMLElement;
    const echo = line.querySelector('[data-slot="blood-echo"]') as HTMLElement;
    expect(echo).toHaveAttribute("aria-hidden", "true");
    expect(echo.textContent).toBe("Anna");
    // It sits above the control, after the label, and is not part of the label or the control.
    expect(echo.compareDocumentPosition(given) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(line).queryByText("Anna")).toBeNull();
  });

  it("renders all characters of a >32-char email in the blood echo and syncs horizontal scrollLeft", async () => {
    await renderLedger();
    const longEmail = "alexandrina.featherstonehaugh@night-desk-estates.example";
    const email = within(leadGroup()).getByRole("textbox", { name: /Email address/ }) as HTMLInputElement;
    await userEvent.type(email, longEmail);
    const line = email.closest("[data-key]") as HTMLElement;
    const echo = line.querySelector('[data-slot="blood-echo"]') as HTMLElement;
    expect(echo.textContent).toBe(longEmail);
    expect(echo.querySelectorAll("[data-ch]")).toHaveLength(longEmail.length);
    Object.defineProperty(email, "scrollLeft", { configurable: true, value: 96 });
    act(() => {
      email.dispatchEvent(new Event("scroll", { bubbles: true }));
    });
    const track = echo.querySelector('[data-part="track"]') as HTMLElement;
    expect(track.style.transform).toBe("translateX(-96px)");
  });

  it("underlines an accepted line in blood and sets an error as a margin note with no blot, the underline hidden from assistive technology", async () => {
    await renderLedger();
    const given = within(leadGroup()).getByRole("textbox", { name: /Given name/ });
    await userEvent.click(given);
    await userEvent.tab();
    const line = given.closest('[data-key]') as HTMLElement;
    // The error is a note carrying the words (and linked to the line), not red text under a box and not a blot.
    const note = line.querySelector('[data-part="error"]') as HTMLElement;
    expect(note).toHaveTextContent("Given name - enter this detail.");
    expect(line.querySelector('[data-slot="blood-blot"]')).toBeNull();
    expect(given).toHaveAccessibleDescription("Given name - enter this detail.");
    await userEvent.type(given, "Ada");
    await userEvent.tab();
    expect(line.querySelector('[data-slot="blood-underline"]')).toHaveAttribute("aria-hidden", "true");
    expect(line.querySelector('[data-part="error"]')).toBeNull();
  });

  it("draws no blood at Lights On", async () => {
    await lampTo("lights-on");
    await renderLedger();
    const given = within(leadGroup()).getByRole("textbox", { name: /Given name/ });
    await userEvent.type(given, "Anna");
    expect(document.querySelector('[data-slot="blood-echo"]')).toBeNull();
    expect(document.querySelector('[data-slot="blood-underline"]')).toBeNull();
  });

  it("never writes money, dates or terms in blood: the stay summary has no echo", async () => {
    await renderLedger();
    const summary = document.querySelector('[data-slot="stay-summary"]');
    expect(summary?.querySelector('[data-slot="blood-echo"], [data-slot="blood-canvas"]') ?? null).toBeNull();
  });

  it("hands the prebooked stay to the gate, as before, when no page turn layer is mounted", async () => {
    const apply = vi.fn();
    await renderLedger(savedView(), fakeApi(), fakeGate(savedView(), { apply }));
    await pressContinue();
    await waitFor(() => expect(apply).toHaveBeenCalledTimes(1));
  });
  describe("hands on the glass for the handoff to payment (R07.7.1, R07.7.7)", () => {
    afterEach(() => {
      const turn = pageTurns.getSnapshot();
      if (turn !== null) pageTurns.end(turn.id);
    });

    function deferredPrebook() {
      let release: (v: StayView) => void = () => undefined;
      const prebook = vi.fn(() => new Promise<StayView>((resolve) => (release = resolve)));
      return { prebook, release: (v: StayView) => release(v) };
    }

    function mountLedger(api: LedgerApi, gate: StayGateApi) {
      const view = savedView();
      return render(
        <RouterProvider
          router={createMemoryRouter([
            {
              path: "*",
              element: (
                <div data-slot="stay-scene">
                  <LedgerPage view={view} gate={gate} api={api} playPen={vi.fn()} />
                </div>
              ),
            },
          ])}
        />,
      );
    }

    it("covers the handoff while the ledger is still there", async () => {
      const off = pageTurns.mount();
      const apply = vi.fn();
      const view = savedView();
      const late = deferredPrebook();
      mountLedger(fakeApi({ prebook: late.prebook as never }), fakeGate(view, { apply }));
      await screen.findByRole("group", { name: /^Lead guest/ });
      await pressContinue();
      await waitFor(() => expect(late.prebook).toHaveBeenCalled());
      await act(async () => late.release(sampleStayView({ state: "ready_for_payment" })));
      expect(apply).toHaveBeenCalledTimes(1);
      expect(pageTurns.getSnapshot()).not.toBeNull();
      off();
    });

    it("reads the motion preference again when the prebook answers: Lights On chosen while it was pending means no cover", async () => {
      await lampTo("witching-hour");
      const off = pageTurns.mount();
      const apply = vi.fn();
      const view = savedView();
      const late = deferredPrebook();
      mountLedger(fakeApi({ prebook: late.prebook as never }), fakeGate(view, { apply }));
      await screen.findByRole("group", { name: /^Lead guest/ });
      await pressContinue();
      await waitFor(() => expect(late.prebook).toHaveBeenCalled());
      await lampTo("lights-on");
      await act(async () => late.release(sampleStayView({ state: "ready_for_payment" })));
      expect(apply).toHaveBeenCalledTimes(1);
      expect(pageTurns.getSnapshot()).toBeNull();
      off();
      await lampTo("witching-hour");
    });

    it("covers the handoff when full motion was chosen while the prebook was pending", async () => {
      await lampTo("lights-on");
      const off = pageTurns.mount();
      const apply = vi.fn();
      const view = savedView();
      const late = deferredPrebook();
      mountLedger(fakeApi({ prebook: late.prebook as never }), fakeGate(view, { apply }));
      await screen.findByRole("group", { name: /^Lead guest/ });
      await pressContinue();
      await waitFor(() => expect(late.prebook).toHaveBeenCalled());
      await lampTo("witching-hour");
      await act(async () => late.release(sampleStayView({ state: "ready_for_payment" })));
      expect(apply).toHaveBeenCalledTimes(1);
      expect(pageTurns.getSnapshot()).not.toBeNull();
      off();
    });

    it("starts no cover for a prebook answer that arrives after the guest left, and still hands the stay to the gate", async () => {
      const off = pageTurns.mount();
      const apply = vi.fn();
      const view = savedView();
      const late = deferredPrebook();
      const { unmount } = mountLedger(fakeApi({ prebook: late.prebook as never }), fakeGate(view, { apply }));
      await screen.findByRole("group", { name: /^Lead guest/ });
      await pressContinue();
      await waitFor(() => expect(late.prebook).toHaveBeenCalled());
      unmount();
      await act(async () => late.release(sampleStayView({ state: "ready_for_payment" })));
      expect(pageTurns.getSnapshot()).toBeNull();
      expect(apply).toHaveBeenCalledTimes(1);
      off();
    });
  });
});


// The contract sheet (the owner's pick "Signed in blood", amended 2026-11-22, ledger and payment layout): one sheet, a
// heading, a sentence of contract from the held stay, entries each with a label and a value on a rule, the thumbprint at
// the foot, and an error as a margin note.
describe("the contract sheet (amended 2026-11-22, ledger and payment layout)", () => {
  const sheet = () => document.querySelector('[data-slot="ledger"] [data-part="sheet"]') as HTMLElement;

  it("is one sheet headed Terms of residence, with its plain meaning beside it", async () => {
    await renderLedger();
    const heading = within(sheet()).getByRole("heading", { level: 2, name: "Terms of residence Guest details" });
    expect(heading).toBeInTheDocument();
    expect(document.querySelectorAll('[data-slot="ledger"] [data-part="sheet"]')).toHaveLength(1);
    // The sheet holds the heading, the clause, the entries and the foot: no second card for the form.
    expect(sheet().querySelector('[data-part="form"]')).not.toBeNull();
  });

  it("opens with a sentence of contract built from the held stay's own room, hotel and nights", async () => {
    const view = sampleStayView();
    await renderLedger(view);
    const clause = sheet().querySelector('[data-part="terms-clause"]') as HTMLElement;
    expect(clause.textContent).toBe(
      `The undersigned takes ${view.offer.rooms[0]!.name} at ${view.hotel.name} for two nights and agrees to the house rules, which are few and are enforced.`,
    );
  });

  it("states nothing the stay does not hold: no hotel name leaves it out, never replaced by one of its own", async () => {
    const view = sampleStayView();
    await renderLedger({ ...view, hotel: { ...view.hotel, name: null } });
    expect(sheet().querySelector('[data-part="terms-clause"]')?.textContent).toBe(
      `The undersigned takes ${view.offer.rooms[0]!.name} for two nights and agrees to the house rules, which are few and are enforced.`,
    );
  });

  it("lays the lead guest out as entries: Name (title, given name, family name) and Letters to (the email), each with a label", async () => {
    await renderLedger();
    const rows = [...sheet().querySelectorAll('[data-part="entry"]')];
    expect(rows.map((row) => row.getAttribute("data-entry"))).toEqual(["name", "email", "with"]);
    const [name, email] = rows as HTMLElement[];
    expect(name!.querySelector('[data-part="entry-label"]')).toHaveTextContent("Name");
    expect(email!.querySelector('[data-part="entry-label"]')).toHaveTextContent("Letters to");
    // The row's own words are in the left column; they are for the eye, the controls carry their own names.
    expect(name!.querySelector('[data-part="entry-label"]')).toHaveAttribute("aria-hidden", "true");
    expect([...name!.querySelectorAll("[data-key]")].map((l) => l.getAttribute("data-key"))).toEqual(["lead.title", "lead.given", "lead.family"]);
    expect([...email!.querySelectorAll("[data-key]")].map((l) => l.getAttribute("data-key"))).toEqual(["lead.email"]);
    expect(within(name!).getByRole("combobox", { name: "Name: Title required" })).toBeInTheDocument();
    expect(within(name!).getByRole("textbox", { name: "Name: Given name required" })).toBeInTheDocument();
    expect(within(email!).getByRole("textbox", { name: "Letters to: Email address required" })).toBeInTheDocument();
  });

  it("shows the empty rule's own name as a faint caption, hidden from assistive technology, until something is written", async () => {
    await renderLedger();
    const given = within(leadGroup()).getByRole("textbox", { name: /Given name/ });
    const line = given.closest("[data-key]") as HTMLElement;
    const caption = line.querySelector('[data-part="caption"]') as HTMLElement;
    expect(caption).toHaveTextContent("Given name (required)");
    expect(caption).toHaveAttribute("aria-hidden", "true");
    await userEvent.type(given, "Ada");
    expect(line.querySelector('[data-part="caption"]')).toBeNull();
  });

  it("has the thumbprint control at the foot, after every entry, with the words beside it", async () => {
    await renderLedger();
    const foot = sheet().querySelector('[data-part="actions"]') as HTMLElement;
    const lastEntry = [...sheet().querySelectorAll('[data-part="entry"]')].pop() as HTMLElement;
    expect(lastEntry.compareDocumentPosition(foot) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const sign = within(foot).getByRole("button", { name: "Sign, continue to payment" });
    // A real button that holds a drawn print of concentric ridges (hidden from assistive technology).
    const print = sign.querySelector('svg[data-part="sign-thumb"]') as SVGElement;
    expect(print).toHaveAttribute("aria-hidden", "true");
    expect(print.querySelectorAll("path").length).toBeGreaterThanOrEqual(5);
    expect(foot).toHaveTextContent("Press and hold your thumb here to sign and go to payment");
    // The description, and the keyboard way, are unchanged.
    expect(sign).toHaveAccessibleDescription("Hold to sign, or press Enter or Space");
  });

  it("sets an error as a margin note under the entry, in words, never as a boxed field with red text", async () => {
    await renderLedger();
    await pressContinue();
    const notes = [...sheet().querySelectorAll('[data-part="error"]')];
    expect(notes.map((n) => n.textContent)).toEqual([
      "Title - enter this detail.",
      "Given name - enter this detail.",
      "Family name - enter this detail.",
      "Email address - enter this detail.",
    ]);
    for (const note of notes) {
      // The note is a sibling of the entry's rule, not inside it; no field in the sheet is a boxed control.
      expect(note.closest('[data-part="ink"]')).toBeNull();
      expect(note.closest('[data-part="entry-value"]')).not.toBeNull();
    }
  });

  it("keeps a plain, accessible version of the same sheet at Lights On: the same rows, no blood, one Continue button", async () => {
    await lampTo("lights-on");
    await renderLedger();
    expect(within(sheet()).getByRole("heading", { level: 2, name: "Terms of residence Guest details" })).toBeInTheDocument();
    expect(sheet().querySelector('[data-part="terms-clause"]')).not.toBeNull();
    expect([...sheet().querySelectorAll('[data-part="entry"]')].map((row) => row.getAttribute("data-entry"))).toEqual(["name", "email", "with"]);
    expect(sheet().querySelector('[data-slot="blood-echo"], [data-slot="blood-underline"], canvas, svg')).toBeNull();
    expect(screen.getByRole("button", { name: "Continue to payment" })).not.toHaveAttribute("data-sign");
  });
});
