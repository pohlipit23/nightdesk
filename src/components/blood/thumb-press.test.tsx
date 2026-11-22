import { render } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { viewOf } from "../../theme/fright";
import type { FrightView } from "../../theme/fright";
import { DeskSeal } from "./desk-seal";
import { pressGeometry, ThumbPress, THUMB_PRESS_SIZE } from "./thumb-press";
import type { ThumbPressState } from "./thumb-press";
import { GUEST_THUMB, THUMB_BOX, THUMB_PAD, thumbRidges } from "./thumb-ridges";
import { Thumbprint } from "./thumbprint";

const fright = vi.hoisted(() => ({ view: null as FrightView | null }));
vi.mock("../../theme/fright", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../theme/fright")>();
  return { ...actual, useFrightView: () => fright.view ?? actual.viewOf("witching-hour") };
});

afterEach(() => {
  fright.view = null;
  vi.unstubAllGlobals();
});

/** The system's forced colours, on or off, as matchMedia reports them. */
const forcedColours = (on: boolean) =>
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: on && query === "(forced-colors: active)",
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));

const press =(over: Partial<ThumbPressState> = {}): ThumbPressState => ({ id: 1, x: 30, y: 40, size: 62, depth: 0.5, turn: 4, phase: "pressing", ...over });

describe("thumbRidges (amended 2026-11-22, owner feedback: an actual thumb press)", () => {
  it("is the same thumb for the same seed, and another for another", () => {
    expect(thumbRidges(GUEST_THUMB)).toEqual(thumbRidges(GUEST_THUMB));
    expect(thumbRidges(GUEST_THUMB).ridges).not.toEqual(thumbRidges(GUEST_THUMB + 1).ridges);
  });

  it("masks the pad with a filled rim and no stroke, so the caller's ridge stroke never rings the mask", () => {
    const { container } = render(<Thumbprint part="probe" seed={GUEST_THUMB} />);
    const ellipse = container.querySelector("mask ellipse") as SVGEllipseElement;
    expect(ellipse.getAttribute("fill")).toMatch(/^url\(#nd-thumb-.*-rim\)$/);
    expect(ellipse).toHaveAttribute("stroke", "none");
  });

  it("draws a whorl, its arches and a few islands and forks, every point near the pad", () => {
    const { ridges, minutiae } = thumbRidges(GUEST_THUMB);
    expect(ridges.length).toBeGreaterThanOrEqual(15);
    expect(minutiae.length).toBeGreaterThanOrEqual(4);
    // Worn places: some ridges are drawn in more than one piece.
    expect(ridges.some((d) => (d.match(/M/g) ?? []).length > 1)).toBe(true);
    const numbers = [...ridges, ...minutiae].join(" ").match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? [];
    expect(numbers.every(Number.isFinite)).toBe(true);
    // Nothing strays far outside the drawing's own box (the pad's outline clips what does).
    expect(Math.min(...numbers)).toBeGreaterThan(-10);
    expect(Math.max(...numbers)).toBeLessThan(THUMB_BOX.h + 10);
    expect(THUMB_PAD.ry).toBeGreaterThan(THUMB_PAD.rx);
  });
});

describe("pressGeometry", () => {
  it("follows the contact a touch screen reports, a little wider than the part that touches, within a thumb's range", () => {
    expect(pressGeometry({ width: 40, height: 50, pressure: 0.7, pointerType: "touch" })).toEqual({ size: 65, depth: 0.7 });
    expect(pressGeometry({ width: 200, height: 220, pressure: 1, pointerType: "touch" }).size).toBe(104);
    expect(pressGeometry({ width: 13, height: 12, pressure: 0.2, pointerType: "pen" }).size).toBe(40);
  });

  it("gives a mouse or a pen tip an average thumb, and a mouse an even pressure", () => {
    expect(pressGeometry({ width: 1, height: 1, pressure: 0.5, pointerType: "mouse" })).toEqual({ size: THUMB_PRESS_SIZE, depth: 0.5 });
    expect(pressGeometry({ width: 1, height: 1, pressure: 0.9, pointerType: "mouse" }).depth).toBe(0.5);
    expect(pressGeometry({ width: 0, height: 0, pressure: 0, pointerType: "touch" })).toEqual({ size: THUMB_PRESS_SIZE, depth: 0.5 });
  });

  it("keeps two places of a pressure that arrives as a 32-bit float", () => {
    expect(pressGeometry({ width: 0, height: 0, pressure: Math.fround(0.8), pointerType: "pen" }).depth).toBe(0.8);
  });
});

describe("ThumbPress", () => {
  it("is centred on the contact point, sized and pressed as told, and hidden from assistive technology", () => {
    const { container } = render(<ThumbPress press={press({ x: 12, y: 34, size: 70, depth: 0.9, turn: -6 })} holdMs={900} />);
    const el = container.querySelector('[data-slot="thumb-press"]') as HTMLElement;
    expect(el).toHaveAttribute("aria-hidden", "true");
    expect(el.style.insetInlineStart).toBe("12px");
    expect(el.style.insetBlockStart).toBe("34px");
    expect(el.style.getPropertyValue("--press-size")).toBe("70px");
    expect(el.style.getPropertyValue("--press-depth")).toBe("0.9");
    expect(el.style.getPropertyValue("--press-turn")).toBe("-6deg");
    expect(el.querySelector('[data-part="dent"]')).not.toBeNull();
  });

  it("spreads the blood over exactly the hold while pressing at full motion, and not at Lights On", () => {
    const { container, rerender } = render(<ThumbPress press={press()} holdMs={900} />);
    const blood = () => container.querySelector('[data-part="press-blood"]') as SVGElement;
    expect(blood().style.transitionDuration).toBe("900ms");
    fright.view = viewOf("lights-on");
    rerender(<ThumbPress press={press()} holdMs={900} />);
    expect(blood().style.transitionDuration).toBe("");
  });

  it("lets blood run from a signed print at full motion only: still at Lights On, no canvas", () => {
    const { container, rerender } = render(<ThumbPress press={press({ phase: "signed" })} holdMs={900} />);
    expect(container.querySelector('[data-part="press-drips"] canvas')).not.toBeNull();
    fright.view = viewOf("lights-on");
    rerender(<ThumbPress press={press({ phase: "signed" })} holdMs={900} />);
    expect(container.querySelector("canvas")).toBeNull();
    expect(container.querySelector('[data-slot="thumb-press"]')).toHaveAttribute("data-phase", "signed");
  });

  it("keeps the drips through the fade of a print that did not go on, so they go with it", () => {
    const { container, rerender } = render(<ThumbPress press={press({ phase: "signed" })} holdMs={900} />);
    const canvas = container.querySelector('[data-part="press-drips"] canvas');
    expect(canvas).not.toBeNull();
    rerender(<ThumbPress press={press({ phase: "faded" })} holdMs={900} />);
    expect(container.querySelector('[data-part="press-drips"] canvas')).toBe(canvas);
  });

  it("runs no canvas in forced colours, which hide the press", () => {
    forcedColours(true);
    const { container } = render(<ThumbPress press={press({ phase: "signed" })} holdMs={900} />);
    expect(container.querySelector("canvas")).toBeNull();
    expect(container.querySelector('[data-slot="thumb-press"]')).toHaveAttribute("data-phase", "signed");
  });

  it("animates only transform and opacity, by tokens, and spreads its blood with a clip (stylesheet)", () => {
    const css = readFileSync(join(process.cwd(), "src/components/blood/thumb-press.css"), "utf8");
    expect(css).toMatch(/\[data-phase="pressing"\] \[data-part="press-blood"\] \{[^}]*clip-path: circle\(80%/);
    // It mounts already pressing: the spread starts from nothing at the core, not fully inked.
    expect(css).toMatch(/@starting-style \{\s*\[data-slot="thumb-press"\]\[data-phase="pressing"\] \[data-part="press-blood"\] \{\s*clip-path: circle\(0%/);
    expect(css).toMatch(/@keyframes nd-thumb-press \{\s*from \{[^}]*var\(--nd-motion-travel\)/);
    expect(css).toMatch(/@media \(forced-colors: active\)/);
  });
});

describe("DeskSeal (amended 2026-11-22, owner feedback: wax seal and blood dripping from the countersignature)", () => {
  it("draws the desk's scrawl, a wax seal and blood running from the scrawl at full motion, hidden from assistive technology", () => {
    const { container } = render(<DeskSeal />);
    const seal = container.querySelector('[data-slot="desk-seal"]') as HTMLElement;
    expect(seal).toHaveAttribute("aria-hidden", "true");
    expect(seal.querySelector('[data-slot="desk-mark"]')).toHaveAttribute("data-wet");
    expect(seal.querySelector('[data-part="wax-seal"] [data-part="wax"]')).not.toBeNull();
    expect(seal.querySelector('[data-part="seal-drips"] canvas')).not.toBeNull();
  });

  it("runs no canvas in forced colours, which hide the whole seal", () => {
    forcedColours(true);
    const { container } = render(<DeskSeal />);
    expect(container.querySelector('[data-slot="desk-seal"]')).not.toBeNull();
    expect(container.querySelector("canvas")).toBeNull();
  });

  it("puts the wax under the scrawl on a sheet too narrow for both, and never shrinks the scrawl the drips are placed on", () => {
    const css = readFileSync(join(process.cwd(), "src/components/blood/desk-seal.css"), "utf8");
    expect(css).toMatch(/\[data-slot="desk-seal"\] \{[^}]*flex-wrap: wrap;[^}]*max-inline-size: 100%;/);
    expect(css).toMatch(/\[data-slot="desk-seal"\] \[data-part="seal-mark"\] \{[^}]*flex: none;/);
  });

  // Amended 2026-11-22 (owner ruling): the OS reduced-motion setting is ignored; Lights On is what stops the motion.
  it("is absent at Lights On, so nothing runs", () => {
    fright.view = viewOf("lights-on");
    const { container } = render(<DeskSeal />);
    expect(container.querySelector("canvas")).toBeNull();
    expect(container.innerHTML).toBe("");
  });
});
