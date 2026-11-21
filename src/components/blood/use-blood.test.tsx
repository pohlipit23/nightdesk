import { act, render } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FrightView } from "../../theme/fright";
import type { Source } from "./blood-engine";
import { useBlood } from "./use-blood";
import type { BloodEnv, UseBloodOptions } from "./use-blood";

const FULL: FrightView = { presentation: "full", scenery: "changing", motion: "full" };
const REDUCED: FrightView = { presentation: "full", scenery: "changing", motion: "reduced" };
const PLAIN: FrightView = { presentation: "plain", scenery: "none", motion: "reduced" };
const state = { view: FULL };
vi.mock("../../theme/fright", () => ({ useFrightView: () => state.view }));

function fakePen() {
  return {
    clearRect: vi.fn(),
    fillRect: vi.fn(),
    beginPath: vi.fn(),
    ellipse: vi.fn(),
    fill: vi.fn(),
    setTransform: vi.fn(),
    fillStyle: "",
    globalAlpha: 1,
  };
}

function fakeEnv(visible = true) {
  let next = 1;
  const pending = new Map<number, (t: number) => void>();
  const listeners = new Set<() => void>();
  const doc = {
    visibilityState: (visible ? "visible" : "hidden") as DocumentVisibilityState,
    addEventListener: vi.fn((_type: string, cb: () => void) => void listeners.add(cb)),
    removeEventListener: vi.fn((_type: string, cb: () => void) => void listeners.delete(cb)),
  };
  const env: BloodEnv = {
    raf: vi.fn((cb) => {
      const id = next++;
      pending.set(id, cb);
      return id;
    }),
    caf: vi.fn((id) => void pending.delete(id)),
    doc: doc as unknown as BloodEnv["doc"],
    dpr: () => 3,
  };
  let clock = 0;
  return {
    env,
    pending: () => pending.size,
    /** Runs every queued frame once, 16 ms later. */
    flush(ms = 16) {
      clock += ms;
      const queued = [...pending.entries()];
      pending.clear();
      for (const [, cb] of queued) cb(clock);
    },
    setVisible(v: boolean) {
      doc.visibilityState = v ? "visible" : "hidden";
      for (const l of [...listeners]) l();
    },
  };
}

function Probe(props: UseBloodOptions) {
  const ref = useRef<HTMLCanvasElement>(null);
  useBlood(ref, props);
  return <canvas ref={ref} />;
}

const SOURCES: Source[] = [{ x: 20, y: 4, rate: 30, drops: 3 }];
let pen = fakePen();

beforeEach(() => {
  state.view = FULL;
  pen = fakePen();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(pen as never);
});
afterEach(() => vi.restoreAllMocks());

describe("useBlood (R07.6.4, R07.6.5)", () => {
  it("runs one frame loop at full motion while the document is visible, and draws each frame", () => {
    const f = fakeEnv();
    render(<Probe sources={SOURCES} seed={1} env={f.env} />);
    expect(f.pending()).toBe(1);
    f.flush();
    f.flush();
    expect(f.pending()).toBe(1);
    expect(pen.clearRect).toHaveBeenCalledTimes(2);
  });

  it("sizes the canvas to its box at the pixel ratio, capped", () => {
    const f = fakeEnv();
    const { container } = render(<Probe sources={SOURCES} seed={1} env={f.env} />);
    const canvas = container.querySelector("canvas") as HTMLCanvasElement;
    // jsdom has no layout, so the box is the canvas's own 300 by 150; the ratio of 3 is capped at 2.
    expect(canvas.width).toBe(600);
    expect(canvas.height).toBe(300);
    expect(pen.setTransform).toHaveBeenCalledWith(2, 0, 0, 2, 0, 0);
  });

  it("does not start while the document is hidden, starts when it shows and stops when it hides", () => {
    const f = fakeEnv(false);
    render(<Probe sources={SOURCES} seed={1} env={f.env} />);
    expect(f.pending()).toBe(0);
    f.setVisible(true);
    expect(f.pending()).toBe(1);
    f.setVisible(false);
    expect(f.pending()).toBe(0);
    expect(f.env.caf).toHaveBeenCalled();
  });

  it("stops its loop and its listener on unmount", () => {
    const f = fakeEnv();
    const { unmount } = render(<Probe sources={SOURCES} seed={1} env={f.env} />);
    expect(f.pending()).toBe(1);
    unmount();
    expect(f.pending()).toBe(0);
    expect(f.env.doc.removeEventListener).toHaveBeenCalledWith("visibilitychange", expect.any(Function));
  });

  it("stops by itself once the blood has settled, and says so once", () => {
    const f = fakeEnv();
    const onSettled = vi.fn();
    render(<Probe sources={SOURCES} seed={1} env={f.env} config={{ drain: 100, stick: 60 }} onSettled={onSettled} />);
    for (let i = 0; i < 3000 && f.pending() > 0; i++) f.flush(50);
    expect(f.pending()).toBe(0);
    expect(onSettled).toHaveBeenCalledTimes(1);
  });

  it("starts the loop again when new sources arrive after it settled", () => {
    const f = fakeEnv();
    const { rerender } = render(<Probe sources={[]} seed={1} env={f.env} config={{ drain: 100 }} />);
    for (let i = 0; i < 20 && f.pending() > 0; i++) f.flush(50);
    expect(f.pending()).toBe(0);
    rerender(<Probe sources={[{ x: 10, y: 4, rate: 50, drops: 1, key: "late" }]} seed={1} env={f.env} config={{ drain: 100 }} />);
    expect(f.pending()).toBe(1);
  });

  it("at reduced motion draws one settled frame and runs no loop", () => {
    state.view = REDUCED;
    const f = fakeEnv();
    const onSettled = vi.fn();
    render(<Probe sources={SOURCES} seed={1} env={f.env} onSettled={onSettled} />);
    expect(f.env.raf).not.toHaveBeenCalled();
    expect(pen.clearRect).toHaveBeenCalledTimes(1);
    expect(onSettled).toHaveBeenCalledTimes(1);
  });

  it("at Lights On touches no canvas at all", () => {
    state.view = PLAIN;
    const f = fakeEnv();
    render(<Probe sources={SOURCES} seed={1} env={f.env} />);
    expect(HTMLCanvasElement.prototype.getContext).not.toHaveBeenCalled();
    expect(f.env.raf).not.toHaveBeenCalled();
  });
});

describe("useBlood resizing and sources (R07.6.4, R07.6.5)", () => {
  let resized: (() => void) | null = null;
  beforeEach(() => {
    resized = null;
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: () => void) {
          resized = callback;
        }
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  const sizeOf = (canvas: HTMLCanvasElement, width: number, height: number) => {
    Object.defineProperty(canvas, "clientWidth", { configurable: true, value: width });
    Object.defineProperty(canvas, "clientHeight", { configurable: true, value: height });
  };
  const resize = () => act(() => resized?.());
  /** What has been drawn: beads and the sheet behind them. */
  const ink = () => pen.ellipse.mock.calls.length + pen.fillRect.mock.calls.length;
  const settleAll = (f: ReturnType<typeof fakeEnv>) => {
    for (let i = 0; i < 3000 && f.pending() > 0; i++) f.flush(50);
    expect(f.pending()).toBe(0);
  };

  it("draws a settled canvas again after a real resize, without restarting the simulation", () => {
    const f = fakeEnv();
    const { container } = render(<Probe sources={SOURCES} seed={1} env={f.env} config={{ drain: 100, stick: 60 }} />);
    const canvas = container.querySelector("canvas") as HTMLCanvasElement;
    settleAll(f);
    const frames = vi.mocked(f.env.raf).mock.calls.length;
    const drawn = pen.clearRect.mock.calls.length;
    sizeOf(canvas, 200, 80);
    resize();
    expect(canvas.width).toBe(400);
    expect(canvas.height).toBe(160);
    expect(pen.clearRect.mock.calls.length).toBe(drawn + 1);
    expect(vi.mocked(f.env.raf).mock.calls.length).toBe(frames);
    expect(f.pending()).toBe(0);
  });

  it("leaves the canvas alone when the observer reports the size it already has", () => {
    const f = fakeEnv();
    const { container } = render(<Probe sources={SOURCES} seed={1} env={f.env} config={{ drain: 100, stick: 60 }} />);
    const canvas = container.querySelector("canvas") as HTMLCanvasElement;
    sizeOf(canvas, 200, 80);
    resize();
    settleAll(f);
    const drawn = pen.clearRect.mock.calls.length;
    resize();
    expect(pen.clearRect.mock.calls.length).toBe(drawn);
    expect(canvas.width).toBe(400);
  });

  it("never reads its own scaled bitmap back as CSS pixels while it has no box", () => {
    const f = fakeEnv();
    const { container } = render(<Probe sources={SOURCES} seed={1} env={f.env} />);
    const canvas = container.querySelector("canvas") as HTMLCanvasElement;
    sizeOf(canvas, 300, 150);
    resize();
    expect(canvas.width).toBe(600);
    sizeOf(canvas, 0, 0);
    resize();
    resize();
    expect(canvas.width).toBe(600);
    expect(canvas.height).toBe(300);
    sizeOf(canvas, 100, 50);
    resize();
    expect(canvas.width).toBe(200);
  });

  it("at reduced motion draws the still frame again when the sources change, and runs no loop", () => {
    state.view = REDUCED;
    const f = fakeEnv();
    const onSettled = vi.fn();
    const { rerender } = render(<Probe sources={SOURCES} seed={1} env={f.env} onSettled={onSettled} />);
    expect(pen.clearRect).toHaveBeenCalledTimes(1);
    rerender(<Probe sources={[{ x: 60, y: 4, rate: 30, drops: 2, key: "later" }]} seed={1} env={f.env} onSettled={onSettled} />);
    expect(pen.clearRect).toHaveBeenCalledTimes(2);
    expect(onSettled).toHaveBeenCalledTimes(2);
    expect(f.env.raf).not.toHaveBeenCalled();
  });

  it("at reduced motion keeps its still frame through a resize", () => {
    state.view = REDUCED;
    const f = fakeEnv();
    const { container } = render(<Probe sources={SOURCES} seed={1} env={f.env} />);
    const canvas = container.querySelector("canvas") as HTMLCanvasElement;
    expect(resized).not.toBeNull();
    sizeOf(canvas, 120, 60);
    resize();
    expect(canvas.width).toBe(240);
    expect(pen.clearRect).toHaveBeenCalledTimes(2);
    expect(f.env.raf).not.toHaveBeenCalled();
  });

  it("at reduced motion measures the box before settling new sources, so a source in the grown box keeps its beads", () => {
    state.view = REDUCED;
    const f = fakeEnv();
    const { container, rerender } = render(<Probe sources={[]} seed={1} env={f.env} />);
    const canvas = container.querySelector("canvas") as HTMLCanvasElement;
    // The box grew and the sources moved into the new part before the observer said so: no resize call here.
    sizeOf(canvas, 300, 400);
    rerender(<Probe sources={[{ x: 20, y: 180, rate: 30, drops: 1, key: "low" }]} seed={1} env={f.env} />);
    expect(canvas.height).toBe(800);
    expect(ink()).toBeGreaterThan(0);
  });

  it("at reduced motion leaves out a source that never gives all it has: nothing wet is drawn and nothing is reported settled", () => {
    state.view = REDUCED;
    const f = fakeEnv();
    const onSettled = vi.fn();
    render(<Probe sources={[{ x: 20, y: 4, rate: 20 }]} seed={1} env={f.env} onSettled={onSettled} />);
    expect(onSettled).not.toHaveBeenCalled();
    expect(pen.ellipse).not.toHaveBeenCalled();
    expect(pen.fillRect).not.toHaveBeenCalled();
    expect(f.env.raf).not.toHaveBeenCalled();
  });

  describe("followLayout, for sources that move with the layout", () => {
    const at = (x: number, y = 4): Source[] => [{ x, y, rate: 30, drops: 3, key: "k" }];
    const config = { drain: 100, stick: 60 };
    const xs = () => [...pen.ellipse.mock.calls, ...pen.fillRect.mock.calls].map((call) => call[0] as number);

    it("at reduced motion draws the still frame again from the sources when the box changes size", () => {
      state.view = REDUCED;
      const f = fakeEnv();
      const { container } = render(<Probe sources={at(20, 180)} seed={1} env={f.env} followLayout />);
      const canvas = container.querySelector("canvas") as HTMLCanvasElement;
      // In the first box the source is below the bottom, so its bead has left and nothing was drawn.
      expect(ink()).toBe(0);
      sizeOf(canvas, 300, 400);
      resize();
      expect(ink()).toBeGreaterThan(0);
      expect(f.env.raf).not.toHaveBeenCalled();
    });

    it("at reduced motion only repaints the same frame on a resize without it", () => {
      state.view = REDUCED;
      const f = fakeEnv();
      const { container } = render(<Probe sources={at(20, 180)} seed={1} env={f.env} />);
      const canvas = container.querySelector("canvas") as HTMLCanvasElement;
      sizeOf(canvas, 300, 400);
      resize();
      expect(ink()).toBe(0);
    });

    it("at full motion draws a settled frame again, dry and without a loop, when a source moves under its key", () => {
      const f = fakeEnv();
      const { rerender } = render(<Probe sources={at(20)} seed={1} env={f.env} config={config} followLayout />);
      settleAll(f);
      const frames = vi.mocked(f.env.raf).mock.calls.length;
      pen.ellipse.mockClear();
      pen.fillRect.mockClear();
      rerender(<Probe sources={at(150)} seed={1} env={f.env} config={config} followLayout />);
      expect(f.pending()).toBe(0);
      expect(vi.mocked(f.env.raf).mock.calls.length).toBe(frames);
      expect(xs().length).toBeGreaterThan(0);
      for (const x of xs()) expect(x).toBeGreaterThan(100);
    });

    it("at full motion draws a settled frame again when the box changes size", () => {
      const f = fakeEnv();
      const { container } = render(<Probe sources={at(20, 180)} seed={1} env={f.env} config={config} followLayout />);
      const canvas = container.querySelector("canvas") as HTMLCanvasElement;
      settleAll(f);
      expect(ink()).toBe(0);
      sizeOf(canvas, 300, 400);
      resize();
      expect(ink()).toBeGreaterThan(0);
      expect(f.pending()).toBe(0);
    });

    it("keeps the old behaviour without it: a moved source only restarts the loop for future drops", () => {
      const f = fakeEnv();
      const { rerender } = render(<Probe sources={at(20)} seed={1} env={f.env} config={config} />);
      settleAll(f);
      pen.ellipse.mockClear();
      pen.fillRect.mockClear();
      rerender(<Probe sources={at(150)} seed={1} env={f.env} config={config} />);
      expect(ink()).toBe(0);
      expect(f.pending()).toBe(1);
    });
  });

  it("restarts when sources change after it settled while the tab was hidden, once the tab shows", () => {
    const f = fakeEnv();
    const { rerender } = render(<Probe sources={[]} seed={1} env={f.env} config={{ drain: 100 }} />);
    settleAll(f);
    f.setVisible(false);
    rerender(<Probe sources={[{ x: 10, y: 4, rate: 50, drops: 1, key: "late" }]} seed={1} env={f.env} config={{ drain: 100 }} />);
    expect(f.pending()).toBe(0);
    f.setVisible(true);
    expect(f.pending()).toBe(1);
  });
});
