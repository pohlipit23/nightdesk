import { render } from "@testing-library/react";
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
