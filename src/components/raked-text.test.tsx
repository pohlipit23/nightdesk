import { cleanup, render } from "@testing-library/react";
import fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FrightView } from "../theme/fright";

const state = vi.hoisted(() => ({
  view: { presentation: "full", scenery: "changing", motion: "full" } as FrightView,
}));

vi.mock("../theme/fright", () => ({ useFrightView: () => state.view }));

import { CELL_H } from "./raked-strokes";
import RakedText from "./raked-text";
import Tally from "./tally";

const FULL_MOTION: FrightView = { presentation: "full", scenery: "changing", motion: "full" };
const viewArb = fc.record({
  presentation: fc.constantFrom("plain", "full"),
  scenery: fc.constantFrom("none", "changing"),
  motion: fc.constantFrom("reduced", "full"),
}) as fc.Arbitrary<FrightView>;

afterEach(() => {
  state.view = FULL_MOTION;
  cleanup();
});

const slot = (c: HTMLElement) => c.querySelector('[data-slot="raked"]') as HTMLElement;

describe("properties", () => {
  // Feature: design-system, Property 7: The real text equals the value
  it("P02.7 renders the value unchanged as real text and hides the drawing", () => {
    fc.assert(
      fc.property(fc.oneof(fc.string({ maxLength: 20 }), fc.string({ unit: "grapheme", maxLength: 20 })), fc.integer({ min: -3, max: 30 }), viewArb, (text, count, view) => {
        state.view = view;
        const a = render(<RakedText text={text} height={56} />);
        expect(a.container.textContent).toBe(text);
        for (const svg of a.container.querySelectorAll("svg")) expect(svg.getAttribute("aria-hidden")).toBe("true");
        a.unmount();
        const b = render(<Tally count={count} height={56} />);
        expect(b.container.textContent).toBe(String(count));
        for (const svg of b.container.querySelectorAll("svg")) expect(svg.getAttribute("aria-hidden")).toBe("true");
        b.unmount();
      }),
      { numRuns: 100, examples: [["€412", 3, FULL_MOTION], ["", 0, FULL_MOTION]] },
    );
  });
});

describe("RakedText", () => {
  it("draws in a box reserved before and after, with the real text and an aria-hidden drawing", () => {
    const { container } = render(<RakedText text="1250" height={56} />);
    const el = slot(container);
    expect(el.dataset.mode).toBe("drawn");
    expect(el.style.height).toBe("56px");
    const before = el.style.width;
    expect(container.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
    expect(container.querySelector('[data-slot="raked-value"]')?.textContent).toBe("1250");
    expect(el.style.width).toBe(before);
  });

  it("draws the glyph at the stated height, with padding and trail room outside it", () => {
    fc.assert(
      fc.property(fc.integer({ min: 40, max: 200 }), (h) => {
      const { container, unmount } = render(<RakedText text="1250" height={h} />);
      const svg = container.querySelector("svg") as SVGSVGElement;
      const [, , vbW, vbH] = (svg.getAttribute("viewBox") ?? "").split(" ").map(Number);
      const scale = Number(svg.getAttribute("height")) / (vbH ?? 1);
      expect(scale * CELL_H).toBeCloseTo(h, 5);
      expect(Number(svg.getAttribute("width"))).toBeCloseTo((vbW ?? 0) * scale, 5);
      expect(Number(svg.getAttribute("height"))).toBeGreaterThan(h);
      unmount();
      }),
      { numRuns: 100 },
    );
  });
  it("raises a height below 40 to 40", () => {
    const { container } = render(<RakedText text="12" height={10} />);
    expect(slot(container).style.height).toBe("40px");
  });

  it("renders type only in plain presentation, with no blood-wet and no svg", () => {
    state.view = { presentation: "plain", scenery: "none", motion: "reduced" };
    const { container } = render(<RakedText text="€412" height={56} chosen />);
    expect(slot(container).dataset.mode).toBe("type");
    expect(container.querySelector("svg")).toBeNull();
    expect(container.innerHTML).not.toContain("blood-wet");
    expect(container.textContent).toBe("€412");
  });

  it("shows text over 12 characters in type", () => {
    const { container } = render(<RakedText text="ABCDEFGHIJKLM" height={56} />);
    expect(slot(container).dataset.mode).toBe("type");
  });

  it("shows a value with nothing drawable in type", () => {
    const { container } = render(<RakedText text="日本" height={56} />);
    expect(slot(container).dataset.mode).toBe("type");
    expect(container.textContent).toBe("日本");
  });

  it("draws the drawable part of €412 and keeps the real text whole", () => {
    const { container } = render(<RakedText text="€412" height={56} />);
    expect(slot(container).dataset.mode).toBe("drawn");
    expect(container.textContent).toBe("€412");
  });

  it("sets no animation attribute under reduced motion", () => {
    state.view = { presentation: "full", scenery: "changing", motion: "reduced" };
    const { container } = render(<RakedText text="250" height={56} chosen />);
    expect(slot(container).hasAttribute("data-arrive")).toBe(false);
    expect(slot(container).hasAttribute("data-run")).toBe(false);
  });

  it("arrives with full motion", () => {
    const { container } = render(<RakedText text="250" height={56} />);
    expect(slot(container).hasAttribute("data-arrive")).toBe(true);
  });

  it("runs a chosen mark only at changing scenery with full motion", () => {
    const cases: Array<[FrightView, boolean]> = [
      [{ presentation: "full", scenery: "none", motion: "full" }, false],
      [{ presentation: "full", scenery: "changing", motion: "full" }, true],
      [{ presentation: "full", scenery: "changing", motion: "reduced" }, false],
    ];
    for (const [view, expected] of cases) {
      state.view = view;
      const { container, unmount } = render(<RakedText text="250" height={56} chosen />);
      expect(slot(container).hasAttribute("data-run")).toBe(expected);
      expect(container.querySelectorAll('[data-part="runnel"]').length > 0).toBe(expected);
      unmount();
    }
  });

  it("never runs an unchosen mark", () => {
    state.view = { presentation: "full", scenery: "changing", motion: "full" };
    const { container } = render(<RakedText text="250" height={56} />);
    expect(slot(container).hasAttribute("data-run")).toBe(false);
  });

  it("lets struck beat chosen, add a strike stroke and drop the trails", () => {
    state.view = { presentation: "full", scenery: "changing", motion: "full" };
    const plain = render(<RakedText text="250" height={56} />);
    const strokes = plain.container.querySelectorAll('[data-part="stroke"]').length;
    plain.unmount();
    const { container } = render(<RakedText text="250" height={56} chosen struck />);
    expect(slot(container).dataset.state).toBe("struck");
    expect(container.querySelectorAll('[data-part="stroke"]').length).toBe(strokes + 1);
    expect(slot(container).hasAttribute("data-run")).toBe(false);
  });

  it("marks the chosen state", () => {
    const { container } = render(<RakedText text="250" height={56} chosen />);
    expect(slot(container).dataset.state).toBe("chosen");
  });

  it("styles chosen and struck type without the drawing", () => {
    state.view = { presentation: "plain", scenery: "none", motion: "reduced" };
    const { container } = render(<RakedText text="250" height={56} struck />);
    expect(slot(container).dataset.state).toBe("struck");
  });
});

describe("RakedText while typing", () => {
  const strokeNodes = (c: HTMLElement) => Array.from(c.querySelectorAll<SVGGElement>('[data-part="stroke"]'));
  const delayIndex = (g: Element) => (g as SVGGElement).style.getPropertyValue("--i");

  it("keeps the strokes of the letters already raked when a letter is appended, and rakes only the new one", () => {
    const { container, rerender } = render(<RakedText text="KUALA" height={56} />);
    const before = strokeNodes(container);
    const delaysBefore = before.map(delayIndex);
    rerender(<RakedText text="KUALAL" height={56} />);
    const after = strokeNodes(container);
    expect(after.length).toBeGreaterThan(before.length);
    // The very same DOM nodes: an element that stays mounted does not restart its animation.
    before.forEach((node, i) => expect(after[i]).toBe(node));
    expect(before.map(delayIndex)).toEqual(delaysBefore);
    // The new letter's strokes are fresh nodes whose delay counts from the first new stroke.
    const added = after.slice(before.length);
    expect(added.map(delayIndex)).toEqual(added.map((_, i) => String(i)));
    for (const node of added) expect(before).not.toContain(node);
  });

  it("keeps the same nodes through a space, a re-render at another height and the chosen state", () => {
    const { container, rerender } = render(<RakedText text="KUALA" height={56} />);
    const before = strokeNodes(container);
    rerender(<RakedText text="KUALA " height={56} />);
    expect(strokeNodes(container)).toHaveLength(before.length);
    strokeNodes(container).forEach((node, i) => expect(node).toBe(before[i]));
    rerender(<RakedText text="KUALA " height={64} chosen />);
    strokeNodes(container).forEach((node, i) => expect(node).toBe(before[i]));
  });

  it("removes deleted letters without touching the rest, and rakes a retyped letter again", () => {
    const { container, rerender } = render(<RakedText text="KUALA" height={56} />);
    const full = strokeNodes(container);
    rerender(<RakedText text="KUAL" height={56} />);
    const fewer = strokeNodes(container);
    expect(fewer.length).toBeLessThan(full.length);
    fewer.forEach((node, i) => expect(node).toBe(full[i]));
    rerender(<RakedText text="KUALA" height={56} />);
    const again = strokeNodes(container);
    fewer.forEach((node, i) => expect(again[i]).toBe(node));
    expect(again.slice(fewer.length).map(delayIndex)).toEqual(again.slice(fewer.length).map((_, i) => String(i)));
  });

  it("rakes again from the first changed letter when the word is replaced", () => {
    const { container, rerender } = render(<RakedText text="KUALA" height={56} />);
    const before = strokeNodes(container);
    rerender(<RakedText text="KUBLA" height={56} />);
    const after = strokeNodes(container);
    // K and U are the shared prefix and stay; B and everything after it are new nodes.
    const shared = before.findIndex((node, i) => after[i] !== node);
    expect(shared).toBeGreaterThan(0);
    expect(shared).toBeLessThan(before.length);
    for (const node of after.slice(shared)) expect(before).not.toContain(node);
    expect(after.slice(shared).map(delayIndex)).toEqual(after.slice(shared).map((_, i) => String(i)));
  });

  it("leaves the text twin and the arrive flag as they were", () => {
    const { container, rerender } = render(<RakedText text="KUALA" height={56} />);
    rerender(<RakedText text="KUALAL" height={56} />);
    expect(container.querySelector('[data-slot="raked-value"]')?.textContent).toBe("KUALAL");
    expect(slot(container).hasAttribute("data-arrive")).toBe(true);
  });
});

describe("Tally", () => {
  it("draws one group of marks with the count as real text", () => {
    const { container } = render(<Tally count={5} height={56} />);
    expect(slot(container).dataset.mode).toBe("drawn");
    expect(container.querySelectorAll('[data-part="stroke"]')).toHaveLength(5);
    expect(container.textContent).toBe("5");
  });

  it("draws 20 and shows 21 in type", () => {
    const twenty = render(<Tally count={20} height={56} />);
    expect(twenty.container.querySelectorAll('[data-part="stroke"]')).toHaveLength(20);
    twenty.unmount();
    const { container } = render(<Tally count={21} height={56} />);
    expect(slot(container).dataset.mode).toBe("type");
    expect(container.textContent).toBe("21");
  });

  it("shows zero in type and raises a small height to 40", () => {
    const zero = render(<Tally count={0} height={56} />);
    expect(slot(zero.container).dataset.mode).toBe("type");
    zero.unmount();
    const { container } = render(<Tally count={2} height={8} />);
    expect(slot(container).style.height).toBe("40px");
  });

  it("is plain type in plain presentation", () => {
    state.view = { presentation: "plain", scenery: "none", motion: "reduced" };
    const { container } = render(<Tally count={2} height={56} />);
    expect(container.querySelector("svg")).toBeNull();
    expect(container.textContent).toBe("2");
  });
});
