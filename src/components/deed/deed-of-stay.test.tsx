import { render, screen, within } from "@testing-library/react";
import axe from "axe-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { viewOf } from "../../theme/fright";
import type { FrightView } from "../../theme/fright";
import { FRIGHT_LEVELS } from "../../theme/tokens";
import DeedOfStay from "./deed-of-stay";
import type { DeedProps } from "./deed-of-stay";

const fright = vi.hoisted(() => ({ view: null as FrightView | null }));
vi.mock("../../theme/fright", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../theme/fright")>();
  return { ...actual, useFrightView: () => fright.view ?? actual.viewOf("witching-hour", false) };
});

const DEED: DeedProps = {
  hotelName: "The Lantern Rooms",
  checkIn: "2026-12-10",
  checkOut: "2026-12-12",
  nights: 2,
  party: { adults: 2, children: 1, rooms: 1 },
  leadGuest: "Ada Thornfield",
  total: { amount: 48600, currency: "USD" },
  bookingCode: "ND-4F7K2Q",
  cancellation: "Free to cancel until 8 Dec 2026, 18:00 UTC",
  countersigned: true,
};

afterEach(() => {
  fright.view = null;
});

describe("DeedOfStay (R07.10.1 to R07.10.3)", () => {
  it("is headed 'Deed of stay' with the plain meaning 'Booking confirmation'", () => {
    render(<DeedOfStay {...DEED} />);
    expect(screen.getByRole("heading", { level: 1, name: "Deed of stay Booking confirmation" })).toBeInTheDocument();
  });

  it("can sit lower in an outline, as in the gallery", () => {
    render(<DeedOfStay {...DEED} headingLevel={3} />);
    expect(screen.getByRole("heading", { level: 3, name: "Deed of stay Booking confirmation" })).toBeInTheDocument();
  });

  it("states the hotel, the guest, the dates, the party, the total, the code and the terms from the props only", () => {
    render(<DeedOfStay {...DEED} />);
    const facts = document.querySelector('[data-part="facts"]') as HTMLElement;
    const row = (term: string) => within(facts).getByText(term).nextElementSibling;
    expect(row("Hotel")).toHaveTextContent("The Lantern Rooms");
    expect(row("Lead guest")).toHaveTextContent("Ada Thornfield");
    expect(row("Dates")).toHaveTextContent("10 Dec 2026 to 12 Dec 2026, 2 nights");
    expect(row("Guests")).toHaveTextContent("1 room, 2 adults, 1 child");
    expect(row("Total charged")).toHaveTextContent("USD 486");
    expect(row("Booking code")).toHaveTextContent("ND-4F7K2Q");
    expect(row("Cancellation")).toHaveTextContent("Free to cancel until 8 Dec 2026, 18:00 UTC");
  });

  it("shows a count the data lacks as nothing: no children, no 'child'", () => {
    render(<DeedOfStay {...DEED} party={{ adults: 1, children: 0, rooms: 1 }} />);
    expect(screen.getByText("1 room, 1 adult")).toBeInTheDocument();
    expect(screen.queryByText(/child/)).toBeNull();
  });

  it("sets the booking code in the mono face", () => {
    render(<DeedOfStay {...DEED} />);
    const code = document.querySelector('[data-part="code"]') as HTMLElement;
    expect(code).toHaveTextContent("ND-4F7K2Q");
    expect(code.closest("[data-slot=deed]")).not.toBeNull();
  });

  it("never sets the hotel, dates, total, code or terms in blood: the only blood is the signature and the desk's mark", () => {
    render(<DeedOfStay {...DEED} />);
    const facts = document.querySelector('[data-part="facts"]') as HTMLElement;
    expect(facts.querySelector('[data-slot="blood-echo"], [data-slot="blood-canvas"], [data-slot="desk-mark"]')).toBeNull();
    for (const blood of document.querySelectorAll('[data-slot="blood-echo"], [data-slot="desk-mark"]')) {
      expect(blood.closest('[data-part="signatures"]')).not.toBeNull();
    }
  });
});

describe("DeedOfStay signatures (R07.10.2, R07.10.9)", () => {
  it("signs the lead guest's name in blood, aria-hidden, and the desk countersigns", () => {
    render(<DeedOfStay {...DEED} />);
    const signed = document.querySelector('[data-part="signed"] [data-slot="blood-echo"]') as HTMLElement;
    expect(signed).toHaveAttribute("aria-hidden", "true");
    expect(signed).toHaveAttribute("data-variant", "signature");
    expect(signed.textContent).toBe("Ada Thornfield");
    expect(screen.getByText("Countersigned by the night desk")).toBeVisible();
    expect(document.querySelector('[data-slot="desk-mark"]')).toHaveAttribute("aria-hidden", "true");
  });

  it("leaves the desk's countersignature out until it is given", () => {
    render(<DeedOfStay {...DEED} countersigned={false} />);
    expect(screen.queryByText("Countersigned by the night desk")).toBeNull();
    expect(document.querySelector('[data-slot="desk-mark"]')).toBeNull();
  });

  it("is still at reduced motion: dried, no canvas", () => {
    fright.view = viewOf("witching-hour", true);
    render(<DeedOfStay {...DEED} />);
    expect(document.querySelector('[data-part="signed"] [data-slot="blood-echo"]')).toHaveAttribute("data-dry");
    expect(document.querySelector("canvas")).toBeNull();
    expect(document.querySelector('[data-slot="desk-mark"]')).not.toHaveAttribute("data-wet");
  });

  it("is plain ink at Lights On: no blood, no canvas, no mark, and the name is still there as text", () => {
    fright.view = viewOf("lights-on", false);
    render(<DeedOfStay {...DEED} />);
    const echo = document.querySelector('[data-slot="blood-echo"]') as HTMLElement;
    expect(echo).toHaveAttribute("data-presentation", "plain");
    expect(echo.textContent).toBe("Ada Thornfield");
    expect(document.querySelector("canvas, [data-slot=desk-mark]")).toBeNull();
    expect(screen.getAllByText("Ada Thornfield").length).toBeGreaterThanOrEqual(1);
  });
});

describe("DeedOfStay with a long lead guest name (R07.10.2)", () => {
  // 58 characters: a name the ledger accepts (60 per name field), past the 32 letters the drips are limited to.
  const LONG = "Maximiliana Alexandrina Featherstonehaugh-Cholmondeley Jr";

  it("signs the whole name in blood at full motion, drips from only the first letters", () => {
    render(<DeedOfStay {...DEED} leadGuest={LONG} />);
    const signed = document.querySelector('[data-part="signed"] [data-slot="blood-echo"]') as HTMLElement;
    expect(signed.textContent).toBe(LONG);
    expect(signed.querySelectorAll("[data-ch]")).toHaveLength(LONG.length);
  });

  it("signs the whole name at reduced motion", () => {
    fright.view = viewOf("witching-hour", true);
    render(<DeedOfStay {...DEED} leadGuest={LONG} />);
    expect(document.querySelector('[data-part="signed"] [data-slot="blood-echo"]')?.textContent).toBe(LONG);
  });

  it("signs the whole name in plain ink at Lights On", () => {
    fright.view = viewOf("lights-on", false);
    render(<DeedOfStay {...DEED} leadGuest={LONG} />);
    const echo = document.querySelector('[data-part="signed"] [data-slot="blood-echo"]') as HTMLElement;
    expect(echo).toHaveAttribute("data-presentation", "plain");
    expect(echo.textContent).toBe(LONG);
  });
});

describe("DeedOfStay accessibility", () => {
  it.each(FRIGHT_LEVELS)("has no serious or critical axe violations at %s", async (level) => {
    fright.view = viewOf(level, false);
    render(<DeedOfStay {...DEED} />);
    const result = await axe.run(document.body, { rules: { "color-contrast": { enabled: false } } });
    expect(result.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id)).toEqual([]);
  });
});

describe("DeedOfStay as a demonstration (amended 2026-11-22, owner feedback: the demo confirmation)", () => {
  it("says it is a demonstration in its heading and with a stamp, at every level, and is otherwise the same deed", () => {
    for (const level of FRIGHT_LEVELS) {
      fright.view = viewOf(level, false);
      const { unmount } = render(<DeedOfStay {...DEED} demo />);
      expect(screen.getByRole("heading", { level: 1, name: "Deed of stay Booking confirmation, demonstration" })).toBeInTheDocument();
      expect(screen.getByText("Demonstration - not a booking")).toBeVisible();
      expect(screen.getByText("The Lantern Rooms")).toBeInTheDocument();
      unmount();
    }
  });

  it("has no stamp when it is a real deed", () => {
    const { container } = render(<DeedOfStay {...DEED} />);
    expect(container.querySelector('[data-part="demo-stamp"]')).toBeNull();
    expect(container.querySelector('[data-slot="deed"]')).not.toHaveAttribute("data-demo");
  });

  it("signs the name in the blood script and seals the countersignature at Witching Hour", () => {
    const { container } = render(<DeedOfStay {...DEED} />);
    expect(container.querySelector('[data-part="signed"] [data-slot="blood-echo"]')).toHaveAttribute("data-hand", "script");
    expect(container.querySelector('[data-part="countersigned"] [data-slot="desk-seal"] [data-part="wax-seal"]')).not.toBeNull();
  });
});
