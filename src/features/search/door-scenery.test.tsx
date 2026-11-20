import { render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FrightView } from "../../theme/fright";

const state = vi.hoisted(() => ({
  view: { presentation: "full", scenery: "still", motion: "full" } as FrightView,
}));
vi.mock("../../theme/fright", () => ({ useFrightView: () => state.view }));

import { DoorScenery } from "./door-scenery";

const DUSK: FrightView = { presentation: "full", scenery: "still", motion: "full" };
const WITCHING: FrightView = { presentation: "full", scenery: "changing", motion: "full" };
const LIGHTS_ON: FrightView = { presentation: "plain", scenery: "none", motion: "reduced" };
const FOCUSABLE = "a[href], button, input, select, textarea, [tabindex], [contenteditable]";

afterEach(() => {
  state.view = DUSK;
});

describe("DoorScenery", () => {
  it("draws two handprints and the raked COME IN inside one aria-hidden root at Dusk and Witching Hour", () => {
    for (const view of [DUSK, WITCHING]) {
      state.view = view;
      const { container, unmount } = render(<DoorScenery />);
      const root = container.firstElementChild as HTMLElement;
      expect(root.getAttribute("aria-hidden")).toBe("true");
      expect(root.querySelectorAll('[data-part="hand"]')).toHaveLength(2);
      const word = root.querySelector('[data-part="odd"] [data-slot="raked"]') as HTMLElement;
      expect(word.dataset.mode).toBe("drawn");
      expect(word.querySelector('[data-slot="raked-value"]')?.textContent).toBe("COME IN");
      expect(root.querySelector(FOCUSABLE)).toBeNull();
      unmount();
    }
  });

  it("renders nothing at Lights On, so no typeset COME IN appears", () => {
    state.view = LIGHTS_ON;
    const { container } = render(<DoorScenery />);
    expect(container.innerHTML).toBe("");
  });
});
