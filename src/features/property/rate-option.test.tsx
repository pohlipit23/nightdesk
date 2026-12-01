import { cleanup, render, screen } from "@testing-library/react";
import fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SUPPORTED_CURRENCIES } from "../../../shared/currency";
import { formatMoney, majorWholeDigits, WHOLE } from "../../../shared/money";
import type { Money } from "../../../shared/money";
import type { Offer } from "../../../shared/schemas/offer";
import { Listbox } from "../../components/listbox";
import RateOption, { fobText } from "./rate-option";
import type { BlockedReason, OfferView } from "./types";
import type { FrightView } from "../../theme/fright";
import type { FrightLevel } from "../../theme/tokens";

const fright = vi.hoisted(() => ({ view: { presentation: "full", scenery: "changing", motion: "full" } as FrightView }));
vi.mock("../../theme/fright", () => ({ useFrightView: () => fright.view }));

const VIEWS: Record<FrightLevel, FrightView> = {
  "lights-on": { presentation: "plain", scenery: "none", motion: "reduced" },
  "witching-hour": { presentation: "full", scenery: "changing", motion: "full" },
};
// Views are built by hand from the lane 0 types (tasks.md: lane B never builds them with lane A code).
function offerOf(total: Money, patch: Partial<Offer> = {}): Offer {
  return {
    id: "offer-1",
    total,
    tax: null,
    refundable: true,
    freeCancellation: true,
    freeCancellationDeadline: "2026-12-08T18:00:00Z",
    cancellations: [],
    valueAdds: [],
    rooms: [
      {
        idx: 0,
        name: "Garden Twin",
        boardBasis: "Breakfast included",
        boardCode: null,
        beds: ["2 single beds"],
        occupancy: 2,
        areaSqm: null,
        amenities: [],
        images: [],
        propertyRoomId: "r1",
      },
    ],
    ...patch,
  };
}

/** `reason` is the fob's terms note, or `expired`, the one reason that blocks a key. */
function viewOf(total: Money, reason: BlockedReason | null = null, patch: Partial<Offer> = {}, phrase = "free cancellation until 8 Dec 2026, 18:00 UTC"): OfferView {
  const blockedReason = reason === "expired" ? "expired" : null;
  const termsNote = reason === "expired" ? null : reason;
  return {
    offer: offerOf(total, patch),
    selectable: blockedReason === null,
    blockedReason,
    termsNote,
    label: `Garden Twin, breakfast included, 2 single beds, ${phrase}, ${formatMoney(total, WHOLE)} total`,
    board: "Breakfast included",
    groupName: "Garden Twin",
    // As toOfferView words it: the deadline named only when the label says the window ended.
    endedDeadline: termsNote === "deadline_passed" && phrase.startsWith(ENDED) ? phrase.slice(ENDED.length) : null,
  };
}

const ENDED = "free cancellation ended ";

const usd = (amount: number): Money => ({ amount, currency: "USD" });

function renderKey(view: OfferView, opts: { selected?: boolean; drawn?: boolean } = {}) {
  return render(
    <Listbox aria-label="Rates for Garden Twin" activation="manual" value={opts.selected ? view.offer.id : null}>
      <RateOption view={view} selected={opts.selected ?? false} drawn={opts.drawn ?? true} markHeight={80} />
    </Listbox>,
  );
}

function at(level: FrightLevel) {
  fright.view = VIEWS[level];
}

afterEach(() => at("witching-hour"));

describe("RateOption", () => {
  it("is one option named by the full label, with the formatted total as real text", () => {
    const view = viewOf(usd(41237));
    renderKey(view);
    const option = screen.getByRole("option", { name: view.label });
    expect(option).not.toHaveAttribute("aria-disabled");
    expect(option.querySelector('[data-part="label"]')?.textContent).toContain("USD\u00a0412 total");
  });

  it("rakes the whole units rounded from the exact total, types the currency beside them, shows no minor part, and hides the drawing", () => {
    const { container } = renderKey(viewOf(usd(41237)));
    const drawing = container.querySelector('[data-slot="raked"][data-mode="drawn"]');
    expect(drawing).not.toBeNull();
    expect(drawing?.querySelector('[data-slot="raked-value"]')?.textContent).toBe("412");
    expect(drawing?.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
    expect(container.querySelector('[data-part="currency"]')?.textContent).toBe("USD");
    expect(container.querySelector('[data-part="key"]')).toHaveAttribute("data-drawn", "true");
  });

  it("types a negative amount rather than drawing it without its sign", () => {
    const { container } = renderKey(viewOf(usd(-1237)));
    expect(container.querySelector('[data-mode="drawn"]')).toBeNull();
    expect(container.querySelector('[data-part="total-type"]')?.textContent).toBe(formatMoney(usd(-1237), WHOLE));
  });

  it("marks a long drawn total, so a narrow screen gives it the whole first row", () => {
    const long = renderKey(viewOf(usd(1234567)));
    expect(long.container.querySelector('[data-part="key"]')).toHaveAttribute("data-long");
    long.unmount();
    const short = renderKey(viewOf(usd(123456)));
    expect(short.container.querySelector('[data-part="key"]')).not.toHaveAttribute("data-long");
  });

  it("types a total with more whole digits than a mark can hold", () => {
    const { container } = renderKey(viewOf({ amount: 1_234_567_890_123_00, currency: "USD" }));
    expect(container.querySelector('[data-mode="drawn"]')).toBeNull();
    expect(container.querySelector('[data-part="key"]')).not.toHaveAttribute("data-long");
    expect(container.querySelector('[data-part="total-type"]')?.textContent).toBe(formatMoney({ amount: 1_234_567_890_123_00, currency: "USD" }, WHOLE));
  });

  it("rakes and types the same rounded figure: .49 rounds down, .50 up (amended 2026-11-22, whole-number prices)", () => {
    for (const [amount, whole] of [[41249, "412"], [41250, "413"], [99950, "1000"]] as const) {
      const { container, unmount } = renderKey(viewOf(usd(amount)));
      expect(container.querySelector('[data-slot="raked-value"]')?.textContent).toBe(whole);
      expect(container.querySelector('[data-part="label"]')?.textContent).toContain(`${whole.length > 3 ? "1,000" : whole} total`);
      unmount();
      const typed = renderKey(viewOf(usd(amount)), { drawn: false });
      expect(typed.container.querySelector('[data-part="total-type"]')?.textContent).toMatch(/^USD.[\d,]+$/);
      expect(typed.container.querySelector('[data-part="total-type"]')?.textContent?.replace(/[^\d]/g, "")).toBe(whole);
      typed.unmount();
    }
  });

  it("has no minor part, whole amount or not", () => {
    const { container } = renderKey(viewOf(usd(41200)));
    expect(container.querySelector('[data-part="minor"]')).toBeNull();
  });

  it("says total, and in your hand once selected, drawing the selected total as chosen", () => {
    const { container, unmount } = renderKey(viewOf(usd(41237)));
    expect(container.querySelector('[data-part="state"]')?.textContent).toBe("total");
    unmount();
    const selected = renderKey(viewOf(usd(41237)), { selected: true });
    expect(selected.container.querySelector('[data-part="state"]')?.textContent).toBe("in your hand");
    expect(selected.container.querySelector('[data-slot="raked"]')).toHaveAttribute("data-state", "chosen");
  });

  it("shows the board, the free window and the beds in type", () => {
    const { container } = renderKey(viewOf(usd(41237)));
    expect(container.querySelector('[data-part="name"]')?.textContent).toBe("Breakfast included");
    expect(container.querySelector('[data-part="fob"]')?.textContent).toBe("Free to cancel until 8 Dec 2026, 18:00 UTC");
    expect(container.querySelector('[data-part="fob"]')).toHaveAttribute("data-ok", "true");
    expect(container.querySelector('[data-part="beds"]')?.textContent).toBe("2 single beds");
    expect(container.querySelector('[data-part="reason"]')).toBeNull();
  });

  it("names the room when the offer has no board", () => {
    const view = { ...viewOf(usd(41237)), board: null };
    const { container } = renderKey(view);
    expect(container.querySelector('[data-part="name"]')?.textContent).toBe("Garden Twin");
  });

  it("a non-refundable key can be taken, and its fob says it is non-refundable (owner, 2026-11-21)", () => {
    const view = viewOf(usd(38800), "non_refundable", { refundable: false, freeCancellationDeadline: null, cancellations: [{ from: "2026-11-20T00:00:00Z", to: null, fee: usd(38800) }] }, "non-refundable");
    const { container } = renderKey(view);
    const option = screen.getByRole("option", { name: view.label });
    expect(option).not.toHaveAttribute("aria-disabled", "true");
    expect(container.querySelector('[data-slot="raked"]')).not.toHaveAttribute("data-state", "struck");
    expect(container.querySelector('[data-part="fob"]')?.textContent).toBe("Non-refundable");
    expect(container.querySelector('[data-part="fob"]')).toHaveAttribute("data-ok", "false");
    expect(container.querySelector('[data-part="reason"]')).toBeNull();
  });

  it("a passed deadline names the deadline only when the view says it ended", () => {
    const ended = viewOf(usd(45000), "deadline_passed", { freeCancellationDeadline: "2026-11-01T18:00:00Z" }, "free cancellation ended 1 Nov 2026, 18:00 UTC");
    const { container, unmount } = renderKey(ended);
    expect(container.querySelector('[data-part="fob"]')?.textContent).toBe("Free cancellation ended 1 Nov 2026, 18:00 UTC");
    unmount();
    // Each reason a window is not confirmed has its own line, and none of them calls it ended.
    const reasons = {
      unreadable: "The free cancellation deadline could not be read",
      contradicted: "The cancellation terms disagree about when free cancellation ends",
      straddles: "The free cancellation deadline has no time zone, so it may have passed",
    } as const;
    for (const [why, line] of Object.entries(reasons) as [keyof typeof reasons, string][]) {
      const unconfirmed = {
        ...viewOf(usd(45000), "deadline_passed", { freeCancellationDeadline: "2026-11-21T12:00:00" }, `x ${why}`),
        unconfirmedWhy: why,
      };
      expect(fobText(unconfirmed)).toBe(line);
      const other = renderKey(unconfirmed);
      expect(other.container.querySelector('[data-part="fob"]')?.textContent).toBe(line);
      other.unmount();
    }
  });

  it("a key without terms or with expired prices says so", () => {
    const noTerms = viewOf(usd(61050), "no_terms", { freeCancellationDeadline: null }, "no free cancellation");
    const first = renderKey(noTerms);
    expect(first.container.querySelector('[data-part="fob"]')?.textContent).toBe("No cancellation terms were provided");
    expect(first.container.querySelector('[data-part="reason"]')).toBeNull();
    first.unmount();
    const expired = renderKey(viewOf(usd(61050), "expired"));
    expect(expired.container.querySelector('[data-part="fob"]')?.textContent).toBe("This price has expired");
  });

  it("types the total when it is not one of the drawn keys", () => {
    const { container } = renderKey(viewOf(usd(41237)), { drawn: false });
    expect(container.querySelector('[data-slot="raked"]')).toBeNull();
    expect(container.querySelector('[data-part="total-type"]')?.textContent).toBe("USD\u00a0412");
    expect(container.querySelector('[data-part="key"]')).toHaveAttribute("data-drawn", "false");
  });

  it("at Lights On types every total, with the same name, and leaves no scenery", () => {
    at("lights-on");
    const view = viewOf(usd(41237));
    const { container } = renderKey(view, { selected: true });
    expect(screen.getByRole("option", { name: view.label })).toBeInTheDocument();
    expect(container.querySelector('[data-mode="drawn"]')).toBeNull();
    expect(container.querySelector('[data-part="total-type"]')?.textContent).toBe("USD\u00a0412");
    expect(container.querySelector('[data-part="total-type"]')).toHaveAttribute("data-state", "chosen");
    expect(container.querySelector('[data-slot="door-scenery"]')).toBeNull();
  });

  it("leaves the handprint inside the selected key at Witching Hour, hidden from assistive technology", () => {
    const { container, unmount } = renderKey(viewOf(usd(41237)), { selected: true });
    const print = container.querySelector('[data-slot="door-scenery"]');
    expect(print).not.toBeNull();
    expect(print?.closest('[role="option"]')).not.toBeNull();
    expect(print).toHaveAttribute("aria-hidden", "true");
    unmount();
    const plain = renderKey(viewOf(usd(41237)));
    expect(plain.container.querySelector('[data-slot="door-scenery"]')).toBeNull();
  });

  describe("properties", () => {
    const currency = fc.constantFrom(...SUPPORTED_CURRENCIES, "JPY", "KWD");
    const money = fc.record({ amount: fc.integer({ min: 0, max: 1_000_000_000 }), currency });
    const reason = fc.constantFrom<BlockedReason | null>(null, null, "expired", "no_terms", "non_refundable", "no_free_window", "deadline_passed");
    const levels = fc.constantFrom<FrightLevel>("witching-hour", "lights-on");

    // Feature: property-and-key-rack, Property 8: The real text total equals the formatted total, the drawn digits its whole units
    it("P05.8: the real text total equals the formatted total, the drawn digits its whole units", () => {
      fc.assert(
        fc.property(money, reason, fc.boolean(), fc.boolean(), levels, (total, blocked, selected, drawn, level) => {
          at(level);
          const view = viewOf(total, blocked);
          const { container } = renderKey(view, { selected: selected && blocked === null, drawn });
          try {
            const key = container.querySelector('[data-part="key"]') as HTMLElement;
            expect(key.querySelector('[data-part="label"]')?.textContent?.endsWith(`${formatMoney(total, WHOLE)} total`)).toBe(true);
            const drawing = key.querySelector('[data-slot="raked"][data-mode="drawn"]');
            if (level !== "lights-on" && drawn) {
              expect(drawing?.querySelector('[data-slot="raked-value"]')?.textContent).toBe(majorWholeDigits(total, WHOLE));
              expect(key.querySelector('[data-part="currency"]')?.textContent).toBe(total.currency);
              expect(key.querySelector('[data-part="minor"]')).toBeNull();
              expect(key.querySelector('[data-part="total-type"]')).toBeNull();
            } else {
              expect(drawing).toBeNull();
              expect(key.querySelector('[data-part="total-type"]')?.textContent).toBe(formatMoney(total, WHOLE));
            }
          } finally {
            cleanup();
          }
        }),
        { numRuns: 100 },
      );
    }, 60_000);

    // Feature: property-and-key-rack, Property 18: Every drawn total has an equal text twin and is aria-hidden
    it("P05.18: every drawn total has an equal text twin and is aria-hidden", () => {
      fc.assert(
        fc.property(money, reason, fc.boolean(), levels, (total, blocked, selected, level) => {
          at(level);
          const struck = blocked === "expired";
          const { container } = renderKey(viewOf(total, blocked), { selected: selected && !struck });
          try {
            for (const drawing of container.querySelectorAll('[data-slot="raked"][data-mode="drawn"]')) {
              const svg = drawing.querySelector("svg");
              expect(svg).toHaveAttribute("aria-hidden", "true");
              expect(svg).toHaveAttribute("focusable", "false");
              const twin = drawing.querySelector('[data-slot="raked-value"]')?.textContent;
              expect(twin).toBe(majorWholeDigits(total, WHOLE));
              // The digits drawn read as the formatted whole amount, never another one, and no minor part is typed.
              const minor = container.querySelector('[data-part="minor"]')?.textContent ?? "";
              expect(minor).toBe("");
              expect(formatMoney(total, WHOLE).replace(/[^\d.]/g, "")).toBe(twin);
              expect(drawing.getAttribute("data-state")).toBe(struck ? "struck" : selected ? "chosen" : "rest");
            }
          } finally {
            cleanup();
          }
        }),
        { numRuns: 100 },
      );
    }, 60_000);
  });
});
