import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FrightView } from "../../theme/fright";
import type { Source } from "./blood-engine";
import BloodEcho from "./blood-echo";
import { MAX_ECHO_LETTERS } from "./drip-sources";

const FULL: FrightView = { presentation: "full", scenery: "changing", motion: "full" };
const REDUCED: FrightView = { presentation: "full", scenery: "changing", motion: "reduced" };
const PLAIN: FrightView = { presentation: "plain", scenery: "none", motion: "reduced" };
const state = { view: FULL };
vi.mock("../../theme/fright", () => ({ useFrightView: () => state.view }));

// The canvas is not what is under test: it only reports the sources it was given.
const canvas = vi.hoisted(() => ({ sources: [] as Source[][], followLayout: [] as (boolean | undefined)[], settle: null as (() => void) | null }));
vi.mock("./blood-canvas", () => ({
  default: ({ sources, followLayout, onSettled }: { sources: Source[]; followLayout?: boolean; onSettled?: () => void }) => {
    canvas.sources.push(sources);
    canvas.followLayout.push(followLayout);
    canvas.settle = onSettled ?? null;
    return null;
  },
}));

// A name the ledger accepts (up to 60 characters per name field) and one longer than the echo's cap of drip letters.
const LONG_NAME = "Maximiliana Alexandrina Featherstonehaugh-Cholmondeley";
const lastSources = () => canvas.sources[canvas.sources.length - 1] ?? [];

beforeEach(() => {
  state.view = FULL;
  canvas.sources.length = 0;
  canvas.followLayout.length = 0;
  canvas.settle = null;
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(document, "fonts");
});

describe("BloodEcho signature, long names (R07.10.2, R07.9.1)", () => {
  it("is longer than the cap, so the test means something", () => {
    expect([...LONG_NAME].length).toBeGreaterThan(MAX_ECHO_LETTERS);
  });

  it("writes the whole name at full motion, however long, and drips only from the first letters", () => {
    const { container } = render(<BloodEcho value={LONG_NAME} variant="signature" casing="none" />);
    const echo = container.querySelector('[data-slot="blood-echo"]') as HTMLElement;
    expect(echo.textContent).toBe(LONG_NAME);
    expect(echo.querySelectorAll("[data-ch]")).toHaveLength([...LONG_NAME].length);
    const sources = lastSources();
    expect(sources.length).toBeGreaterThan(0);
    for (const s of sources) expect(Number(s.key?.split(":")[0])).toBeLessThan(MAX_ECHO_LETTERS);
  });

  it("writes the whole name at reduced motion", () => {
    state.view = REDUCED;
    const { container } = render(<BloodEcho value={LONG_NAME} variant="signature" casing="none" />);
    expect(container.querySelector('[data-slot="blood-echo"]')?.textContent).toBe(LONG_NAME);
  });

  it("writes the whole name as plain ink at Lights On", () => {
    state.view = PLAIN;
    const { container } = render(<BloodEcho value={LONG_NAME} variant="signature" casing="none" />);
    const echo = container.querySelector('[data-slot="blood-echo"]') as HTMLElement;
    expect(echo).toHaveAttribute("data-presentation", "plain");
    expect(echo.textContent).toBe(LONG_NAME);
  });

  it("writes the whole text for a long line too, and still drips only from the first MAX_ECHO_LETTERS letters", () => {
    const { container } = render(<BloodEcho value={LONG_NAME} />);
    const echo = container.querySelector('[data-slot="blood-echo"]') as HTMLElement;
    expect(echo.textContent).toBe(LONG_NAME);
    expect(echo.querySelectorAll("[data-ch]")).toHaveLength([...LONG_NAME].length);
    const sources = lastSources();
    expect(sources.length).toBeGreaterThan(0);
    for (const s of sources) expect(Number(s.key?.split(":")[0])).toBeLessThan(MAX_ECHO_LETTERS);
  });

  it("offsets measured drip sources by scrollLeft on single-line echoes", () => {
    vi.spyOn(HTMLElement.prototype, "offsetLeft", "get").mockImplementation(function (this: HTMLElement) {
      return this.hasAttribute("data-ch") ? Number(this.getAttribute("data-ch")) * 10 : 0;
    });
    const { rerender } = render(<BloodEcho value={LONG_NAME} scrollLeft={0} />);
    const before = lastSources();
    act(() => rerender(<BloodEcho value={LONG_NAME} scrollLeft={42} />));
    const after = lastSources();
    expect(after.map((s) => s.key)).toEqual(before.map((s) => s.key));
    expect(after.map((s) => s.x)).toEqual(before.map((s) => s.x - 42));
  });
});

describe("BloodEcho measuring (R07.8.2)", () => {
  /** Lays the letters out as the test says: each letter's offsetLeft is `step` times its index. */
  const layout = (step: { value: number }) => {
    vi.spyOn(HTMLElement.prototype, "offsetLeft", "get").mockImplementation(function (this: HTMLElement) {
      return this.hasAttribute("data-ch") ? Number(this.getAttribute("data-ch")) * step.value : 0;
    });
  };
  const fonts = () => {
    const listeners = new Set<() => void>();
    let ready!: () => void;
    const target = {
      ready: new Promise<void>((resolve) => (ready = resolve)),
      addEventListener: vi.fn((_t: string, cb: () => void) => void listeners.add(cb)),
      removeEventListener: vi.fn((_t: string, cb: () => void) => void listeners.delete(cb)),
    };
    Object.defineProperty(document, "fonts", { configurable: true, value: target });
    return { target, ready, loaded: () => [...listeners].forEach((cb) => cb()) };
  };

  it("measures again when the display face finishes loading, keeping the keys", () => {
    const step = { value: 10 };
    layout(step);
    const f = fonts();
    render(<BloodEcho value="Anna Karenina" variant="signature" casing="none" />);
    const before = lastSources();
    expect(before.length).toBeGreaterThan(0);
    step.value = 14;
    act(() => f.loaded());
    const after = lastSources();
    expect(after.map((s) => s.key)).toEqual(before.map((s) => s.key));
    expect(after.map((s) => s.x)).not.toEqual(before.map((s) => s.x));
  });

  it("measures again once the fonts are ready", async () => {
    const step = { value: 10 };
    layout(step);
    const f = fonts();
    render(<BloodEcho value="Anna Karenina" variant="signature" casing="none" />);
    const before = lastSources();
    step.value = 7;
    await act(async () => {
      f.ready();
      await f.target.ready;
    });
    expect(lastSources().map((s) => s.x)).not.toEqual(before.map((s) => s.x));
  });

  it("does not wake the canvas for a measure that found nothing moved", () => {
    layout({ value: 10 });
    const f = fonts();
    render(<BloodEcho value="Anna Karenina" variant="signature" casing="none" />);
    const before = lastSources();
    act(() => f.loaded());
    expect(lastSources()).toBe(before);
  });

  it("measures again when the casing changes, since capitals are wider", () => {
    const step = { value: 10 };
    layout(step);
    const { rerender } = render(<BloodEcho value="Anna Karenina" casing="none" />);
    const before = lastSources();
    step.value = 13;
    act(() => rerender(<BloodEcho value="Anna Karenina" casing="upper" />));
    expect(lastSources().map((s) => s.x)).not.toEqual(before.map((s) => s.x));
  });

  it("measures again when the hand changes, since the script sets its letters elsewhere", () => {
    const step = { value: 10 };
    layout(step);
    const { rerender } = render(<BloodEcho value="Anna Karenina" variant="signature" casing="none" hand="display" />);
    const before = lastSources();
    step.value = 12;
    act(() => rerender(<BloodEcho value="Anna Karenina" variant="signature" casing="none" hand="script" />));
    const after = lastSources();
    expect(after.map((s) => s.key)).toEqual(before.map((s) => s.key));
    expect(after.map((s) => s.x)).not.toEqual(before.map((s) => s.x));
  });

  it("has the canvas follow the layout once the drips are dry, and not while a new letter's drip must run", () => {
    const { rerender } = render(<BloodEcho value="Anna" variant="signature" casing="none" />);
    expect(canvas.followLayout.at(-1)).toBe(false);
    act(() => canvas.settle?.());
    // Dry: a late font or a rewrap redraws the dried drips where the letters now stand.
    expect(canvas.followLayout.at(-1)).toBe(true);
    // A new letter is wet again: its drip runs, it is not drawn dry.
    act(() => rerender(<BloodEcho value="Annabel" variant="signature" casing="none" />));
    expect(canvas.followLayout.at(-1)).toBe(false);
  });

  /** A ResizeObserver the test drives: `fire` is the box changing size. */
  const observer = () => {
    const seen = { callbacks: [] as Array<() => void>, observed: [] as Element[], disconnects: 0 };
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: () => void) {
          seen.callbacks.push(callback);
        }
        observe(el: Element) {
          seen.observed.push(el);
        }
        unobserve() {}
        disconnect() {
          seen.disconnects += 1;
        }
      },
    );
    return { seen, fire: () => seen.callbacks.forEach((cb) => cb()) };
  };

  it("measures again when its box changes size and wraps, with no change of value", () => {
    const step = { value: 10 };
    layout(step);
    const o = observer();
    const { container } = render(<BloodEcho value="Anna Karenina" variant="signature" casing="none" />);
    expect(o.seen.observed).toContain(container.querySelector('[data-slot="blood-echo"]'));
    const before = lastSources();
    step.value = 6;
    act(() => o.fire());
    const after = lastSources();
    expect(after.map((s) => s.key)).toEqual(before.map((s) => s.key));
    expect(after.map((s) => s.x)).not.toEqual(before.map((s) => s.x));
  });

  it("does not wake the canvas for a resize that moved no letter", () => {
    layout({ value: 10 });
    const o = observer();
    render(<BloodEcho value="Anna Karenina" variant="signature" casing="none" />);
    const before = lastSources();
    act(() => o.fire());
    expect(lastSources()).toBe(before);
  });

  it("stops observing its box on unmount, and does not observe at reduced motion", () => {
    const o = observer();
    const { unmount } = render(<BloodEcho value="Anna" />);
    expect(o.seen.disconnects).toBe(0);
    unmount();
    expect(o.seen.disconnects).toBe(1);
    state.view = REDUCED;
    const reduced = observer();
    render(<BloodEcho value="Anna" />);
    expect(reduced.seen.observed).toHaveLength(0);
  });

  it("stops listening for fonts on unmount", () => {
    const f = fonts();
    const { unmount } = render(<BloodEcho value="Anna" />);
    expect(f.target.addEventListener).toHaveBeenCalledWith("loadingdone", expect.any(Function));
    unmount();
    expect(f.target.removeEventListener).toHaveBeenCalledWith("loadingdone", expect.any(Function));
  });
});