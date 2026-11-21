import { act, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FrightView } from "../../theme/fright";

const state = vi.hoisted(() => ({ view: { presentation: "full", scenery: "changing", motion: "full" } as FrightView }));
vi.mock("../../theme/fright", () => ({ useFrightView: () => state.view }));

import { RoomReadyContext } from "./stage-signals";
import type { StageReverse } from "./stage-signals";
import { CameraRise, useCameraGate, WalkIn, walkOut } from "./walk-in";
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

function Rising({ moving, onDone }: { moving: boolean; onDone: () => void }) {
  return (
    <article data-slot="room-door" data-walk="idle">
      <h1 tabIndex={-1}>Alder Quay Hotel</h1>
      <button type="button">Back to the hall</button>
      <CameraRise moving={moving} onDone={onDone} />
    </article>
  );
}

describe("CameraRise (the room's side of the camera walk-in)", () => {
  it("draws nothing of its own: the page is inert and rises out of the light while the stage's move plays", () => {
    const onDone = vi.fn();
    render(<Rising moving onDone={onDone} />);
    const page = document.querySelector<HTMLElement>('[data-slot="room-door"]')!;
    expect(document.querySelector('[data-slot="walk-in"]')).toBeNull();
    expect(page.inert).toBe(true);
    expect(page).toHaveAttribute("data-walk", "in");
    // One animation, the page's: it waits clear for the turn, then rises over the push (R07.5.3).
    expect(animations).toHaveLength(1);
    const rise = animations[0]!;
    expect(partOf(rise)).toBe("room-door");
    expect(rise.options.delay).toBe(1000);
    expect(rise.options.duration).toBe(600);
    expect(rise.options.fill).toBe("backwards");
    expect(Object.keys(rise.keyframes[0]!).sort()).toEqual(["opacity", "transform"]);
    expect(onDone).not.toHaveBeenCalled();
  });

  it("gives the page back and the focus to the h1 when the stage's move ends", () => {
    const onDone = vi.fn();
    const { rerender } = render(<Rising moving onDone={onDone} />);
    rerender(<Rising moving={false} onDone={onDone} />);
    expect(onDone).toHaveBeenCalledTimes(1);
    const page = document.querySelector<HTMLElement>('[data-slot="room-door"]')!;
    expect(page.inert).toBe(false);
    expect(page).toHaveAttribute("data-walk", "idle");
    expect(screen.getByRole("heading", { level: 1 })).toHaveFocus();
    expect(animations.every((a) => a.cancelled)).toBe(true);
  });

  it("ends at the 1.6 s cap whatever the stage does, and only once", () => {
    const onDone = vi.fn();
    const { rerender } = render(<Rising moving onDone={onDone} />);
    act(() => vi.advanceTimersByTime(WALK_IN_MAX_MS - 1));
    expect(onDone).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(document.querySelector<HTMLElement>('[data-slot="room-door"]')!.inert).toBe(false);
    rerender(<Rising moving={false} onDone={onDone} />);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("is a cut when the walk duration is zero, once, also under StrictMode", async () => {
    document.documentElement.style.setProperty("--nd-dur-walk", "0s");
    const onDone = vi.fn();
    render(
      <StrictMode>
        <Rising moving onDone={onDone} />
      </StrictMode>,
    );
    await flush();
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(animations).toHaveLength(0);
  });

  it("tells the stage the room is ready when it commits, once per mount, and not before", () => {
    const ready = vi.fn();
    const { rerender } = render(
      <RoomReadyContext.Provider value={ready}>
        <Rising moving onDone={vi.fn()} />
      </RoomReadyContext.Provider>,
    );
    expect(ready).toHaveBeenCalledTimes(1);
    rerender(
      <RoomReadyContext.Provider value={ready}>
        <Rising moving={false} onDone={vi.fn()} />
      </RoomReadyContext.Provider>,
    );
    expect(ready).toHaveBeenCalledTimes(1);
  });

  it("needs no stage: with none above it, being ready is nothing to say", () => {
    expect(() => render(<Rising moving onDone={vi.fn()} />)).not.toThrow();
  });
  it("stops without reporting done when the page leaves mid-move", () => {
    const onDone = vi.fn();
    const { unmount } = render(<Rising moving onDone={onDone} />);
    unmount();
    act(() => vi.advanceTimersByTime(WALK_IN_MAX_MS * 2));
    expect(onDone).not.toHaveBeenCalled();
  });
});

const nav = { v: 1, searchId: "s.1", searchStartedAt: 1, hotelName: "Alder Quay Hotel", doorIndex: 0 };

function Gate({ hallPlays = false }: { hallPlays?: boolean }) {
  const location = useLocation();
  const { walking, byHall } = useCameraGate(location.state, hallPlays);
  return <p>{walking ? (byHall ? "walking by the hall" : "walking") : "cut"}</p>;
}

function Hall() {
  const navigate = useNavigate();
  return (
    <button type="button" onClick={() => navigate("/hotel/1", { state: nav })}>
      Open the door
    </button>
  );
}

function app(initial: { pathname: string; state?: unknown }, hallPlays = false) {
  return (
    <MemoryRouter initialEntries={[initial]}>
      <Routes>
        <Route path="/results" element={<Hall />} />
        <Route path="/hotel/:id" element={<Gate hallPlays={hallPlays} />} />
      </Routes>
    </MemoryRouter>
  );
}

describe("useCameraGate", () => {
  beforeEach(() => vi.useRealTimers());

  it("walks in after a PUSH from the hall with full motion, by the overlay when no hall plays it", async () => {
    render(app({ pathname: "/results" }));
    await userEvent.click(screen.getByRole("button", { name: "Open the door" }));
    expect(screen.getByText("walking")).toBeInTheDocument();
  });

  it("hands the move to the hall when the stage holds one, by the same rule", async () => {
    render(app({ pathname: "/results" }, true));
    await userEvent.click(screen.getByRole("button", { name: "Open the door" }));
    expect(screen.getByText("walking by the hall")).toBeInTheDocument();
  });

  it("never hands a cut to the hall: the same rule, so a POP or reduced motion still shows the room at once", async () => {
    render(app({ pathname: "/hotel/1", state: nav }, true));
    expect(screen.getByText("cut")).toBeInTheDocument();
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

  // The camera move in reverse (R07.5.5): the stage plays it over the page, and the step back waits for it.
  describe("with a held hall to play the move backwards", () => {
    function stageWith() {
      let settle: () => void = () => undefined;
      const cancel = vi.fn();
      const handoff = vi.fn();
      const reverse = vi.fn<() => StageReverse | null>(() => ({
        done: new Promise<void>((resolve) => {
          settle = resolve;
        }),
        cancel,
        handoff,
        cut: false,
      }));
      return { stage: { reverse }, reverse, cancel, handoff, settle: () => settle() };
    }

    it("starts the reverse move at once and goes only when both the page and the camera have finished", async () => {
      const page = attached();
      const go = vi.fn();
      const { stage, reverse, settle } = stageWith();
      const done = walkOut(page, go, stage);
      expect(reverse).toHaveBeenCalledTimes(1);
      animations[0]!.resolve();
      await flush();
      // The page is out of the way, but the camera is still backing out.
      expect(go).not.toHaveBeenCalled();
      settle();
      await done;
      expect(go).toHaveBeenCalledTimes(1);
    });

    it("goes at the cap even if the camera never reports, and removes the camera when the step back does not happen", async () => {
      const page = attached();
      const go = vi.fn();
      const { stage, cancel } = stageWith();
      const done = walkOut(page, go, stage);
      vi.advanceTimersByTime(WALK_IN_MAX_MS);
      await done;
      expect(go).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(WALK_IN_MAX_MS);
      expect(page.inert).toBe(false);
      expect(cancel).toHaveBeenCalledTimes(1);
    });

    it("takes the step back with no reverse move when there is no held hall, as before", async () => {
      const page = attached();
      const go = vi.fn();
      const done = walkOut(page, go, { reverse: () => null });
      animations[0]!.resolve();
      await done;
      expect(go).toHaveBeenCalledTimes(1);
    });

    it("is a cut, with no reverse move, when motion is cut", async () => {
      document.documentElement.style.setProperty("--nd-dur-walk", "0s");
      const go = vi.fn();
      const { stage, reverse } = stageWith();
      await walkOut(document.createElement("article"), go, stage);
      expect(go).toHaveBeenCalledTimes(1);
      expect(reverse).not.toHaveBeenCalled();
    });

    it("cancels the page's shrink and takes the step back at once when motion is cut during the reverse move", async () => {
      const page = attached();
      const go = vi.fn();
      const { stage, settle } = stageWith();
      const done = walkOut(page, go, stage);
      const shrink = animations[0]!;
      // Reduced motion comes on: the travel goes to nothing, and the stage's copy ends its move.
      document.documentElement.style.setProperty("--nd-motion-travel", "0");
      settle();
      await done;
      // The page's own animation is cancelled, not left to run out its length with the page inert.
      expect(shrink.cancelled).toBe(true);
      expect(go).toHaveBeenCalledTimes(1);
    });

    it("lets the page's shrink run out when the camera ends its move in the ordinary way", async () => {
      const page = attached();
      const go = vi.fn();
      const { stage, settle } = stageWith();
      const done = walkOut(page, go, stage);
      const shrink = animations[0]!;
      settle();
      await flush();
      expect(shrink.cancelled).toBe(false);
      expect(go).not.toHaveBeenCalled();
      shrink.resolve();
      await done;
      expect(go).toHaveBeenCalledTimes(1);
      expect(shrink.cancelled).toBe(false);
    });

    it("tells the stage it takes the step back, just before it goes, when the camera ended its move", async () => {
      const page = attached();
      const order: string[] = [];
      const { stage, handoff, settle } = stageWith();
      handoff.mockImplementation(() => order.push("handoff"));
      const done = walkOut(page, () => void order.push("go"), stage);
      settle();
      animations[0]!.resolve();
      await done;
      expect(order).toEqual(["handoff", "go"]);
    });

    it("tells the stage at the cap too, when the camera never reported", async () => {
      const page = attached();
      const go = vi.fn();
      const { stage, handoff } = stageWith();
      const done = walkOut(page, go, stage);
      expect(handoff).not.toHaveBeenCalled();
      vi.advanceTimersByTime(WALK_IN_MAX_MS);
      await done;
      expect(handoff).toHaveBeenCalledTimes(1);
      expect(go).toHaveBeenCalledTimes(1);
    });

    it("does not tell the stage when the guest already left (browser history): that is no step back of the room's", async () => {
      const page = attached();
      const { stage, handoff, cancel } = stageWith();
      const done = walkOut(page, vi.fn(), stage);
      page.remove();
      animations[0]!.resolve();
      await flush();
      vi.advanceTimersByTime(WALK_IN_MAX_MS);
      await done;
      expect(handoff).not.toHaveBeenCalled();
      expect(cancel).toHaveBeenCalled();
    });

    it("takes the step back at once, with no shrink and no fade of its own, when the stage says the hall's place is stale (a cut)", async () => {
      const page = attached();
      const go = vi.fn();
      const cancel = vi.fn();
      const handoff = vi.fn();
      const stage = { reverse: () => ({ done: Promise.resolve(), cancel, handoff, cut: true }) satisfies StageReverse };
      await walkOut(page, go, stage);
      expect(go).toHaveBeenCalledTimes(1);
      // Not the stand-alone fade of a missing hall: the page is never made inert and nothing is animated.
      expect(animations).toHaveLength(0);
      expect(page.inert).not.toBe(true);
      expect(page).not.toHaveAttribute("data-walk", "out");
    });

    it("still plays its own fade when the stage has no hall at all (null), unlike a cut", async () => {
      const page = attached();
      const go = vi.fn();
      const done = walkOut(page, go, { reverse: () => null });
      expect(animations).toHaveLength(1);
      expect(page.inert).toBe(true);
      animations[0]!.resolve();
      await done;
      expect(go).toHaveBeenCalledTimes(1);
    });

    it("goes anyway, with no unhandled rejection, when the camera's done rejects", async () => {
      const page = attached();
      const go = vi.fn();
      const failing = Promise.reject(new Error("preview failed"));
      const stage = { reverse: () => ({ done: failing, cancel: vi.fn(), handoff: vi.fn(), cut: false }) satisfies StageReverse };
      const done = walkOut(page, go, stage);
      animations[0]!.resolve();
      await done;
      expect(go).toHaveBeenCalledTimes(1);
    });

    it("goes anyway, with no unhandled rejection, when motion is cut during the move and the camera's done rejects", async () => {
      const page = attached();
      const go = vi.fn();
      let rejectDone: (e: unknown) => void = () => undefined;
      const stage = {
        reverse: () => ({
          done: new Promise<void>((_, reject) => {
            rejectDone = reject;
          }),
          cancel: vi.fn(),
          handoff: vi.fn(),
          cut: false,
        }),
      };
      const done = walkOut(page, go, stage);
      document.documentElement.style.setProperty("--nd-motion-travel", "0");
      rejectDone(new Error("preview failed"));
      await done;
      expect(go).toHaveBeenCalledTimes(1);
    });
    it("removes the camera when the guest already left during the fade", async () => {
      const page = attached();
      const go = vi.fn();
      const { stage, cancel } = stageWith();
      const done = walkOut(page, go, stage);
      page.remove();
      animations[0]!.resolve();
      await flush();
      vi.advanceTimersByTime(WALK_IN_MAX_MS);
      await done;
      expect(go).not.toHaveBeenCalled();
      expect(cancel).toHaveBeenCalled();
    });
  });
});
