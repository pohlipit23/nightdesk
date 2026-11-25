import { render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FrightView } from "../../theme/fright";
import BloodCanvas from "./blood-canvas";
import { readColours } from "./blood-draw";

const FULL: FrightView = { presentation: "full", scenery: "changing", motion: "full" };
const REDUCED: FrightView = { presentation: "full", scenery: "changing", motion: "reduced" };
const PLAIN: FrightView = { presentation: "plain", scenery: "none", motion: "reduced" };
const state = { view: FULL };
vi.mock("../../theme/fright", () => ({ useFrightView: () => state.view }));

const pen = {
  clearRect: vi.fn(),
  fillRect: vi.fn(),
  beginPath: vi.fn(),
  ellipse: vi.fn(),
  fill: vi.fn(),
  setTransform: vi.fn(),
  fillStyle: "",
  globalAlpha: 1,
};

beforeEach(() => {
  state.view = FULL;
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(pen as never);
  vi.stubGlobal("requestAnimationFrame", vi.fn(() => 1));
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("BloodCanvas (R07.6.3, R07.6.6)", () => {
  it("is one canvas and one filter, hidden from assistive technology", () => {
    const { container } = render(<BloodCanvas sources={[{ x: 5, y: 5, rate: 1 }]} seed={1} />);
    const canvas = container.querySelector("canvas");
    expect(canvas).toHaveAttribute("aria-hidden", "true");
    expect(container.querySelectorAll("canvas")).toHaveLength(1);
    expect(container.querySelectorAll("filter")).toHaveLength(1);
    expect(container.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
  });

  it("names the filter on the canvas and builds the goo and the shine in it", () => {
    const { container } = render(<BloodCanvas sources={[]} seed={1} />);
    const id = container.querySelector("filter")?.getAttribute("id") ?? "";
    expect(id).toBeTruthy();
    const applied = (container.querySelector("canvas") as HTMLElement).style.filter;
    expect(applied.replace(/["']/g, "")).toBe(`url(#${id})`);
    expect(container.querySelector("feGaussianBlur")).not.toBeNull();
    expect(container.querySelector("feColorMatrix")).not.toBeNull();
    expect(container.querySelector("feSpecularLighting")).not.toBeNull();
  });

  it("can leave the specular part out for a very large surface", () => {
    const { container } = render(<BloodCanvas sources={[]} seed={1} shine={false} />);
    expect(container.querySelector("feSpecularLighting")).toBeNull();
    expect(container.querySelector("feColorMatrix")).not.toBeNull();
  });

  it("omits the specular highlight by default on narrow mobile viewports (< 48rem) unless shine is explicitly enabled", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === "(width < 48rem)",
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    const narrow = render(<BloodCanvas sources={[]} seed={1} />);
    expect(narrow.container.querySelector("feSpecularLighting")).toBeNull();
    expect(narrow.container.querySelector("feColorMatrix")).not.toBeNull();
    narrow.unmount();

    const explicit = render(<BloodCanvas sources={[]} seed={1} shine />);
    expect(explicit.container.querySelector("feSpecularLighting")).not.toBeNull();
  });

  it("holds no colour literal in the filter or the canvas markup", () => {
    const { container } = render(<BloodCanvas sources={[]} seed={1} />);
    expect(container.innerHTML).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i);
  });

  it("runs no animation frame loop at reduced motion", () => {
    state.view = REDUCED;
    render(<BloodCanvas sources={[{ x: 5, y: 5, rate: 1, drops: 1 }]} seed={1} />);
    expect(requestAnimationFrame).not.toHaveBeenCalled();
    expect(pen.clearRect).toHaveBeenCalled();
  });

  it("renders nothing at Lights On", () => {
    state.view = PLAIN;
    const { container } = render(<BloodCanvas sources={[]} seed={1} />);
    expect(container.firstChild).toBeNull();
  });
});

describe("readColours", () => {
  it("reads the wet and dry blood tokens from computed style (the canvas paints with no other) and falls back to the element's own colour", () => {
    const style = { getPropertyValue: (name: string) => ({ "--nd-blood": " unread ", "--nd-blood-wet": "two", "--nd-blood-dry": "" })[name] ?? "" };
    expect(readColours(document.body, () => style)).toEqual({ wet: "two", dry: "currentColor" });
  });
});
