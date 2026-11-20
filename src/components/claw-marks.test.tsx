import { render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FrightView } from "../theme/fright";

const state = vi.hoisted(() => ({
  view: { presentation: "full", scenery: "still", motion: "full" } as FrightView,
}));

vi.mock("../theme/fright", () => ({ useFrightView: () => state.view }));

import ClawMarks from "./claw-marks";
import { tallyStrokes } from "./raked-strokes";

const DUSK: FrightView = { presentation: "full", scenery: "still", motion: "full" };
const WITCHING: FrightView = { presentation: "full", scenery: "changing", motion: "full" };
const LIGHTS_ON: FrightView = { presentation: "plain", scenery: "none", motion: "reduced" };

afterEach(() => {
  state.view = DUSK;
});

const FOCUSABLE = "a[href], button, input, select, textarea, [tabindex], [contenteditable]";

describe("ClawMarks", () => {
  it("renders nothing at Lights On", () => {
    state.view = LIGHTS_ON;
    const { container } = render(<ClawMarks height={56} />);
    expect(container.innerHTML).toBe("");
  });

  it("draws four claw gouges through RakedDrawing inside an aria-hidden wrapper", () => {
    for (const view of [DUSK, WITCHING]) {
      state.view = view;
      const { container, unmount } = render(<ClawMarks height={56} />);
      const wrapper = container.firstElementChild as HTMLElement;
      expect(wrapper.getAttribute("aria-hidden")).toBe("true");
      const raked = wrapper.querySelector('[data-slot="raked"]') as HTMLElement;
      expect(raked.dataset.mode).toBe("drawn");
      expect(raked.dataset.state).toBe("rest");
      expect(container.querySelectorAll('[data-part="stroke"]')).toHaveLength(tallyStrokes(4).length);
      expect(tallyStrokes(4)).toHaveLength(4);
      unmount();
    }
  });

  it("carries no value, no trails and no arrival animation", () => {
    state.view = WITCHING;
    const { container } = render(<ClawMarks height={56} />);
    expect(container.textContent).toBe("");
    expect(container.querySelector('[data-slot="raked-value"]')?.textContent).toBe("");
    expect(container.querySelectorAll('[data-part="runnel"]')).toHaveLength(0);
    const raked = container.querySelector('[data-slot="raked"]') as HTMLElement;
    expect(raked.hasAttribute("data-arrive")).toBe(false);
    expect(raked.hasAttribute("data-run")).toBe(false);
  });

  it("has no focusable element", () => {
    const { container } = render(<ClawMarks height={56} />);
    expect(container.querySelectorAll(FOCUSABLE)).toHaveLength(0);
    expect(container.querySelector("svg")?.getAttribute("focusable")).toBe("false");
  });

  it("draws the glyph at the stated height", () => {
    const { container } = render(<ClawMarks height={72} />);
    expect((container.querySelector('[data-slot="raked"]') as HTMLElement).style.height).toBe("72px");
  });
});
