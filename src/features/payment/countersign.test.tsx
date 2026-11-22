import { readFileSync } from "node:fs";
import { join } from "node:path";
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { viewOf } from "../../theme/fright";
import type { FrightView } from "../../theme/fright";
import Countersign from "./countersign";

const fright = vi.hoisted(() => ({ view: null as FrightView | null }));
vi.mock("../../theme/fright", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../theme/fright")>();
  return { ...actual, useFrightView: () => fright.view ?? actual.viewOf("witching-hour", false) };
});

afterEach(() => {
  fright.view = null;
});

describe("Countersign, the contract's foot (R07.9.1)", () => {
  it("sets the lead guest's dried thumbprint beside the desk's countersignature at Witching Hour", () => {
    const { container } = render(<Countersign />);
    expect(screen.getByText("Signed by the lead guest")).toBeVisible();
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

  it("is dried and still at reduced motion: no running blood anywhere in it", () => {
    fright.view = viewOf("witching-hour", true);
    const { container } = render(<Countersign />);
    expect(container.querySelector("canvas, [data-slot='blood-canvas'], [data-slot='blood-echo']")).toBeNull();
    expect(container.querySelector('[data-slot="desk-mark"]')).not.toHaveAttribute("data-wet");
  });

  it("keeps the same two lines of words at Lights On, with neither mark drawn", () => {
    fright.view = viewOf("lights-on", false);
    const { container } = render(<Countersign />);
    expect(screen.getByText("Signed by the lead guest")).toBeVisible();
    expect(screen.getByText("Countersigned by the night desk")).toBeVisible();
    expect(container.querySelector("svg")).toBeNull();
  });

  it("says nothing is booked, and shows no money, date or term (R07.9.3)", () => {
    const { container } = render(<Countersign />);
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
