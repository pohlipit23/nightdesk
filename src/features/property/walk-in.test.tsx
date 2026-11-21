import { act, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FrightView } from "../../theme/fright";

const state = vi.hoisted(() => ({ view: { presentation: "full", scenery: "changing", motion: "full" } as FrightView }));
vi.mock("../../theme/fright", () => ({ useFrightView: () => state.view }));

import { useWalkInGate, WalkIn, walkOut } from "./walk-in";
import { WALK_IN_MAX_MS } from "./walk-timing";

class FakeAnimation {
  finished: Promise<FakeAnimation>;
  resolve!: () => void;
  reject!: (e: unknown) => void;
  cancelled = false;
  constructor(
    public target: Element,
    public keyframes: Keyframe[],
    public options: KeyframeAnimationOptions,
  ) {
    this.finished = new Promise((resolve, reject) => {
      this.resolve = () => resolve(this);
      this.reject = reject;
    });
    // Browsers mark a cancelled animation's finished promise as handled.
    this.finished.catch(() => undefined);
  }
  cancel() {
    this.cancelled = true;
    this.reject(new Error("AbortError"));
  }
}

let animations: FakeAnimation[] = [];
const partOf = (a: FakeAnimation) => a.target.getAttribute("data-part") ?? a.target.getAttribute("data-slot");

beforeEach(() => {
  animations = [];
  state.view = { presentation: "full", scenery: "changing", motion: "full" };
  Element.prototype.animate = function (this: Element, keyframes: Keyframe[] | PropertyIndexedKeyframes | null, options?: number | KeyframeAnimationOptions) {
    const a = new FakeAnimation(this, keyframes as Keyframe[], options as KeyframeAnimationOptions);
    animations.push(a);
    return a as unknown as Animation;
  };
  document.documentElement.style.setProperty("--nd-dur-walk", "1s");
  document.documentElement.style.setProperty("--nd-motion-travel", "1");
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  document.documentElement.style.removeProperty("--nd-dur-walk");
  document.documentElement.style.removeProperty("--nd-motion-travel");
  // @ts-expect-error restore jsdom's missing API
  delete Element.prototype.animate;
});

function Door({ onDone }: { onDone: () => void }) {
  return (
    <article data-slot="room-door" data-walk="idle">
      <h1 tabIndex={-1}>Alder Quay Hotel</h1>
      <button type="button">Back to the hall</button>
      <WalkIn hotelName="Alder Quay Hotel" doorIndex={1} onDone={onDone} />
    </article>
  );
}

const flush = () => act(async () => undefined);

describe("WalkIn", () => {
  it("draws an aria-hidden copy of the door over an inert page, then focuses the h1", async () => {
    const onDone = vi.fn();
    render(<Door onDone={onDone} />);
    const page = document.querySelector<HTMLElement>('[data-slot="room-door"]')!;
    const overlay = document.querySelector('[data-slot="walk-in"]')!;
    expect(overlay).toHaveAttribute("aria-hidden", "true");
    expect(overlay).toHaveAttribute("data-side", "right");
    expect(overlay).toHaveTextContent("Alder Quay Hotel");
    expect(page.contains(overlay)).toBe(false);
    expect(page.inert).toBe(true);
    expect(page).toHaveAttribute("data-walk", "in");

    // Both phases are on one timeline from the start: the turn, then the push a turn's length later.
    const turn = animations[0]!;
    expect(partOf(turn)).toBe("wall");
    expect(turn.options.duration).toBe(1000);
    const pushes = animations.slice(1);
    expect(pushes.map(partOf).sort()).toEqual(["door", "room-door", "walk-in", "wall"]);
    for (const a of pushes) {
      expect(a.options.duration).toBe(600);
      expect(a.options.delay).toBe(1000);
    }
    // The waiting push never holds the wall or the door over the turn.
    for (const a of pushes.filter((a) => partOf(a) !== "room-door")) expect(a.options.fill).toBe("forwards");
    expect(pushes.find((a) => partOf(a) === "room-door")!.options.fill).toBe("backwards");
    act(() => vi.advanceTimersByTime(1000));
    expect(overlay).toHaveAttribute("data-phase", "push");
    expect(page.inert).toBe(true);
    expect(onDone).not.toHaveBeenCalled();

    await act(async () => pushes.find((a) => partOf(a) === "walk-in")!.resolve());
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(page.inert).toBe(false);
    expect(page).toHaveAttribute("data-walk", "idle");
    expect(screen.getByRole("heading", { level: 1 })).toHaveFocus();
    expect(document.querySelector('[data-slot="walk-in"]')).toBeNull();
  });
  it("animates transform and opacity only", async () => {
    render(<Door onDone={() => undefined} />);
    await act(async () => animations[0]!.resolve());
    const props = new Set(animations.flatMap((a) => a.keyframes.flatMap((k) => Object.keys(k))));
    expect([...props].sort()).toEqual(["opacity", "transform"]);
  });

  it("ends at 1.6 s whatever happens, and only once", async () => {
    const onDone = vi.fn();
    render(<Door onDone={onDone} />);
    act(() => vi.advanceTimersByTime(WALK_IN_MAX_MS - 1));
    expect(onDone).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(document.querySelector<HTMLElement>('[data-slot="room-door"]')!.inert).toBe(false);
    expect(screen.getByRole("heading", { level: 1 })).toHaveFocus();
    await act(async () => animations[0]!.resolve());
    act(() => vi.advanceTimersByTime(WALK_IN_MAX_MS));
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(animations.every((a) => a.cancelled)).toBe(true);
  });

  it("cuts to the page when motion is reduced mid-walk", () => {
    const onDone = vi.fn();
    const { rerender } = render(<Door onDone={onDone} />);
    state.view = { presentation: "plain", scenery: "none", motion: "reduced" };
    rerender(<Door onDone={onDone} />);
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(document.querySelector<HTMLElement>('[data-slot="room-door"]')!.inert).toBe(false);
    expect(document.querySelector('[data-slot="walk-in"]')).toBeNull();
  });

  it("reports a cut once under StrictMode", async () => {
    document.documentElement.style.setProperty("--nd-dur-walk", "0s");
    const onDone = vi.fn();
    render(
      <StrictMode>
        <Door onDone={onDone} />
      </StrictMode>,
    );
    await flush();
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("is a cut when the walk duration is zero", async () => {
    document.documentElement.style.setProperty("--nd-dur-walk", "0s");
    const onDone = vi.fn();
    render(<Door onDone={onDone} />);
    await flush();
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(animations).toHaveLength(0);
    expect(document.querySelector('[data-slot="walk-in"]')).toBeNull();
  });

  it("stops without reporting done when the page leaves mid-walk", () => {
    const onDone = vi.fn();
    const { unmount } = render(<Door onDone={onDone} />);
    unmount();
    act(() => vi.advanceTimersByTime(WALK_IN_MAX_MS * 2));
    expect(onDone).not.toHaveBeenCalled();
  });
});

const nav = { v: 1, searchId: "s.1", searchStartedAt: 1, hotelName: "Alder Quay Hotel", doorIndex: 0 };

function Gate() {
  const location = useLocation();
  const { walking } = useWalkInGate(location.state);
  return <p>{walking ? "walking" : "cut"}</p>;
}

function Hall() {
  const navigate = useNavigate();
  return (
    <button type="button" onClick={() => navigate("/hotel/1", { state: nav })}>
      Open the door
    </button>
  );
}

function app(initial: { pathname: string; state?: unknown }) {
  return (
    <MemoryRouter initialEntries={[initial]}>
      <Routes>
        <Route path="/results" element={<Hall />} />
        <Route path="/hotel/:id" element={<Gate />} />
      </Routes>
    </MemoryRouter>
  );
}

describe("useWalkInGate", () => {
  beforeEach(() => vi.useRealTimers());

  it("walks in after a PUSH from the hall with full motion", async () => {
    render(app({ pathname: "/results" }));
    await userEvent.click(screen.getByRole("button", { name: "Open the door" }));
    expect(screen.getByText("walking")).toBeInTheDocument();
  });

  it("cuts under reduced motion", async () => {
    state.view = { presentation: "full", scenery: "changing", motion: "reduced" };
    render(app({ pathname: "/results" }));
    await userEvent.click(screen.getByRole("button", { name: "Open the door" }));
    expect(screen.getByText("cut")).toBeInTheDocument();
  });

  it("cuts on a load or reload of the hotel entry (POP), even with a navigation state", () => {
    render(app({ pathname: "/hotel/1", state: nav }));
    expect(screen.getByText("cut")).toBeInTheDocument();
  });
});

const attached = () => document.body.appendChild(document.createElement("article"));

describe("walkOut", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("shrinks and fades the page over the push, then goes", async () => {
    const page = attached();
    const go = vi.fn();
    const done = walkOut(page, go);
    expect(page.inert).toBe(true);
    expect(go).not.toHaveBeenCalled();
    const out = animations[0]!;
    expect(out.options.duration).toBe(600);
    expect(Object.keys(out.keyframes[1]!).sort()).toEqual(["opacity", "transform"]);
    out.resolve();
    await done;
    expect(go).toHaveBeenCalledTimes(1);
  });

  it("goes at once when motion is cut", async () => {
    document.documentElement.style.setProperty("--nd-dur-walk", "0s");
    const go = vi.fn();
    await walkOut(document.createElement("article"), go);
    expect(go).toHaveBeenCalledTimes(1);
    expect(animations).toHaveLength(0);
  });

  it("goes by the cap if the animation never ends", async () => {
    const go = vi.fn();
    const done = walkOut(attached(), go);
    vi.advanceTimersByTime(WALK_IN_MAX_MS);
    await done;
    expect(go).toHaveBeenCalledTimes(1);
  });

  it("does not go back again when the guest already left during the fade", async () => {
    const page = attached();
    const go = vi.fn();
    const done = walkOut(page, go);
    page.remove();
    animations[0]!.resolve();
    await done;
    expect(go).not.toHaveBeenCalled();
  });

  it("restores the page and settles when the navigation throws", async () => {
    const page = attached();
    const back = page.appendChild(document.createElement("button"));
    back.focus();
    const done = walkOut(page, () => {
      throw new Error("blocked");
    });
    animations[0]!.resolve();
    await done;
    expect(page.inert).toBe(false);
    expect(back).toHaveFocus();
  });

  it("restores the page when the navigation does not happen", async () => {
    const page = attached();
    const done = walkOut(page, () => undefined);
    animations[0]!.resolve();
    await done;
    expect(page.inert).toBe(true);
    vi.advanceTimersByTime(WALK_IN_MAX_MS);
    expect(page.inert).toBe(false);
    expect(page).toHaveAttribute("data-walk", "idle");
    expect(animations[0]!.cancelled).toBe(true);
  });
});
