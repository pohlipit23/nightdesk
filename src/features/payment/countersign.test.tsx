import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createPageTurnStore } from "../../components/blood/page-turn";
import { viewOf } from "../../theme/fright";
import type { FrightView } from "../../theme/fright";
import Countersign, { THUMB_IMPRINT_MS } from "./countersign";

const fright = vi.hoisted(() => ({ view: null as FrightView | null }));
vi.mock("../../theme/fright", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../theme/fright")>();
  return { ...actual, useFrightView: () => fright.view ?? actual.viewOf("witching-hour") };
});

afterEach(() => {
  fright.view = null;
  vi.useRealTimers();
});

describe("Countersign, the contract's foot (R07.9.1)", () => {
  it("sets the lead guest's thumbprint and name beside the desk's countersignature at Witching Hour", () => {
    const { container } = render(<Countersign leadGuest="Ada Thornfield" />);
    expect(screen.getByText("Undersigned")).toBeVisible();
    expect(screen.getByText("Ada Thornfield")).toBeVisible();
    expect(screen.getByText("Countersigned by the night desk")).toBeVisible();
    const print = container.querySelector('[data-part="signed"] svg[data-part="signed-thumb"]');
    expect(print).not.toBeNull();
    expect(print).toHaveAttribute("aria-hidden", "true");
    // Concentric ridges: several nested paths, all one drawing.
    expect(print?.querySelectorAll("path").length).toBeGreaterThanOrEqual(5);
    expect(container.querySelector('[data-part="desk"] [data-slot="desk-mark"]')).not.toBeNull();
    // The print and the mark are one row's two halves: the print comes first.
    const parts = [...container.querySelectorAll('section > [data-part]')].map((el) => el.getAttribute("data-part"));
    expect(parts).toEqual(["signed", "desk"]);
  });

  it("falls back to 'Signed by the lead guest' when no guest name is provided", () => {
    render(<Countersign />);
    expect(screen.getByText("Signed by the lead guest")).toBeVisible();
  });

  it("animates the night desk countersignature after the lead guest's thumbprint finishes, waiting for any active page turn", () => {
    vi.useFakeTimers();
    const store = createPageTurnStore();
    const unmount = store.mount();
    store.start();
    try {
      const { container } = render(<Countersign leadGuest="Ada Thornfield" turnStore={store} />);
      const section = container.querySelector('[data-part="countersign"]') as HTMLElement;
      const desk = container.querySelector('[data-part="desk"]') as HTMLElement;
      // While the 2.7 s page turn is still covering the screen, wait before starting.
      expect(section).toHaveAttribute("data-stage", "waiting");
      expect(desk).not.toHaveAttribute("data-revealed");
      // Once the page turn lifts, the lead guest's thumbprint imprints first.
      const turn = store.getSnapshot();
      act(() => {
        if (turn) store.end(turn.id);
      });
      expect(section).toHaveAttribute("data-stage", "thumb");
      expect(desk).not.toHaveAttribute("data-revealed");
      // After the thumbprint finishes, the night desk countersigns and stamps the wax seal.
      act(() => void vi.advanceTimersByTime(THUMB_IMPRINT_MS));
      expect(section).toHaveAttribute("data-stage", "countersigned");
      expect(desk).toHaveAttribute("data-revealed", "");
      expect(container.querySelector('[data-slot="desk-seal"]')).toHaveAttribute("data-stamp", "");
    } finally {
      unmount();
    }
  });

  // Amended 2026-11-22 (owner ruling): the OS reduced-motion setting is ignored; Lights On is what stops the motion.
  it("keeps the guest's name and the desk line immediately still at Lights On, with neither mark drawn and no running blood", () => {
    fright.view = viewOf("lights-on");
    const { container } = render(<Countersign leadGuest="Ada Thornfield" />);
    expect(container.querySelector("canvas, [data-slot='blood-canvas'], [data-slot='blood-echo']")).toBeNull();
    expect(container.querySelector('[data-part="countersign"]')).toHaveAttribute("data-stage", "countersigned");
    expect(screen.getByText("Undersigned")).toBeVisible();
    expect(screen.getByText("Ada Thornfield")).toBeVisible();
    expect(screen.getByText("Countersigned by the night desk")).toBeVisible();
    expect(container.querySelector("svg")).toBeNull();
  });

  it("says nothing is booked, and shows no money, date or term (R07.9.3)", () => {
    const { container } = render(<Countersign leadGuest="Ada Thornfield" />);
    expect(container.textContent).not.toMatch(/booked|confirmed|USD|\d{4}/i);
  });

  it("draws the print with the page's blood tokens and no motion of its own (stylesheet)", () => {
    const payment = readFileSync(join(process.cwd(), "src/features/payment/payment.css"), "utf8");
    const rule = /\[data-slot="payment-page"\] \[data-part="signed-thumb"\]\s*\{([^}]*)\}/.exec(payment)?.[1] ?? "";
    // Dried blood, a stroke only; it is a mark, so the wet colour never appears in it, and it has no animation.
    expect(rule).toMatch(/stroke:\s*var\(--nd-blood\)/);
    expect(rule).not.toMatch(/nd-blood-wet|animation/);
  });
});
