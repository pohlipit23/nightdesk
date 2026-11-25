import { act, render } from "@testing-library/react";
import * as fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FrightView } from "../../theme/fright";
import BloodEcho, { echoLetters } from "./blood-echo";
import { dripSources, MAX_DRIPS, MAX_ECHO_LETTERS } from "./drip-sources";

const FULL: FrightView = { presentation: "full", scenery: "changing", motion: "full" };
const REDUCED: FrightView = { presentation: "full", scenery: "changing", motion: "reduced" };
const PLAIN: FrightView = { presentation: "plain", scenery: "none", motion: "reduced" };
const state = { view: FULL };
vi.mock("../../theme/fright", () => ({ useFrightView: () => state.view }));

beforeEach(() => {
  state.view = FULL;
  vi.stubGlobal("requestAnimationFrame", vi.fn(() => 1));
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("BloodEcho (R07.8.2)", () => {
  it("writes what was typed, letter by letter, aria-hidden, as one decoration", () => {
    const { container } = render(<BloodEcho value="Anna" />);
    const echo = container.querySelector('[data-slot="blood-echo"]') as HTMLElement;
    expect(echo).toHaveAttribute("aria-hidden", "true");
    expect(echo.textContent).toBe("Anna");
    expect([...echo.querySelectorAll("[data-ch]")].map((el) => el.textContent)).toEqual(["A", "n", "n", "a"]);
    expect(echo).toHaveAttribute("data-casing", "upper");
  });

  it("holds a canvas of drips at full motion, wet until they have settled", () => {
    const { container } = render(<BloodEcho value="Anna" />);
    expect(container.querySelector("canvas")).not.toBeNull();
    expect(container.querySelector('[data-slot="blood-echo"]')).not.toHaveAttribute("data-dry");
  });

  it("reserves its room when empty and draws no canvas for nothing", () => {
    const { container } = render(<BloodEcho value="  " />);
    const echo = container.querySelector('[data-slot="blood-echo"]') as HTMLElement;
    expect(echo).toHaveAttribute("data-empty");
    expect(container.querySelector("canvas")).toBeNull();
  });

  it("is dried and still at reduced motion: no canvas, no loop", () => {
    state.view = REDUCED;
    const { container } = render(<BloodEcho value="Anna" />);
    expect(container.querySelector('[data-slot="blood-echo"]')).toHaveAttribute("data-dry");
    expect(container.querySelector("canvas")).toBeNull();
    expect(requestAnimationFrame).not.toHaveBeenCalled();
  });

  it("is absent at Lights On for a line, and plain text for a signature", () => {
    state.view = PLAIN;
    const line = render(<BloodEcho value="Anna" />);
    expect(line.container.firstChild).toBeNull();
    line.unmount();
    const signed = render(<BloodEcho value="Ada Thornfield" variant="signature" />);
    const echo = signed.container.querySelector('[data-slot="blood-echo"]') as HTMLElement;
    expect(echo).toHaveAttribute("data-presentation", "plain");
    expect(echo.textContent).toBe("Ada Thornfield");
    expect(signed.container.querySelector("canvas")).toBeNull();
  });

  it("renders every character of a long entry while keeping echoLetters' default cap for callers", () => {
    const long = "x".repeat(80);
    const { container } = render(<BloodEcho value={long} />);
    expect(container.querySelector('[data-slot="blood-echo"]')?.textContent).toHaveLength(80);
    expect(echoLetters(long)).toHaveLength(MAX_ECHO_LETTERS);
  });

  it("shifts the single-line track by scrollLeft so long scrolled inputs stay aligned with the caret", () => {
    const { container, rerender } = render(<BloodEcho value="very.long.guest.address.example@nightdesk.hotel" scrollLeft={64} />);
    const track = container.querySelector('[data-part="track"]') as HTMLElement;
    expect(track.style.transform).toBe("translateX(-64px)");
    act(() => rerender(<BloodEcho value="very.long.guest.address.example@nightdesk.hotel" variant="signature" scrollLeft={64} />));
    expect((container.querySelector('[data-part="track"]') as HTMLElement).style.transform).toBe("");
  });

  it("follows the text as it changes", () => {
    const { container, rerender } = render(<BloodEcho value="An" />);
    act(() => rerender(<BloodEcho value="Anna" />));
    expect(container.querySelector('[data-slot="blood-echo"]')?.textContent).toBe("Anna");
  });
});

describe("dripSources (R07.8.2)", () => {
  const letters = (text: string) => [...text].map((char, i) => ({ char, x: i * 10, y: 20 }));

  it("is deterministic and starts drips from letters, not spaces", () => {
    const a = dripSources(letters("Ada Thornfield"));
    expect(a).toEqual(dripSources(letters("Ada Thornfield")));
    for (const s of a) expect(s.key).not.toMatch(/^\d+: $/);
  });

  it("drips from a short name that no letter of falls on the spacing", () => {
    // "Bob" has no letter on the default spacing of five; the letter nearest to it drips so the line is never dry.
    const out = dripSources(letters("Bob"));
    expect(out).toHaveLength(1);
    expect(out[0]?.key).toMatch(/^\d+:[Bob]$/);
    expect(dripSources(letters("Bob"))).toEqual(out);
  });

  it("drips from nothing only when there is no letter to drip from", () => {
    expect(dripSources([])).toEqual([]);
    expect(dripSources(letters("   "))).toEqual([]);
  });

  // Feature: ui-redesign, Property: a written line always drips from at least one letter
  it("drips from at least one letter, and at most MAX_DRIPS, whenever the text has a letter in it", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 60 }), fc.integer({ min: 1, max: 6 }), (text, every) => {
        const out = dripSources(letters(text), every);
        expect(out.length).toBeLessThanOrEqual(MAX_DRIPS);
        if ([...text].some((ch) => ch.trim() !== "")) expect(out.length).toBeGreaterThanOrEqual(1);
        else expect(out).toEqual([]);
      }),
      { numRuns: 100 },
    );
  });

  // Feature: ui-redesign, Property: a line drips from some letters and from at most a handful
  it("never drips from more than MAX_DRIPS letters, each once, with a stable key", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 60 }), fc.integer({ min: 1, max: 6 }), (text, every) => {
        const out = dripSources(letters(text), every);
        expect(out.length).toBeLessThanOrEqual(MAX_DRIPS);
        for (const s of out) {
          expect(s.drops).toBe(1);
          expect(s.key).toMatch(/^\d+:/);
        }
        expect(new Set(out.map((s) => s.key)).size).toBe(out.length);
      }),
      { numRuns: 100 },
    );
  });
});
