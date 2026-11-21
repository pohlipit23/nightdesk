import { readFileSync } from "node:fs";
import fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";
import { doorSideOf } from "../../lib/handoff/door-signal";
import { PUSH_SHARE } from "../property/walk-timing";
import {
  CAMERA_SWING_DEG,
  CAMERA_WALK,
  CAMERA_YAW_DEG,
  DOOR_W,
  LEAF_Z,
  SEGMENT_DEPTH,
  STAND_BACK,
  cameraStyle,
  hallStyle,
} from "./hall-geometry";
import { forgetHallBox, hallBoxFits, peekHallBox, rememberHallBox, translateZOf } from "./hall-box";

const css = (name: string) => readFileSync(new URL(name, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const keyframes = (source: string, name: string) => new RegExp(`@keyframes\\s+${name}\\s*\\{([\\s\\S]*?)\\n\\}`).exec(source)?.[1] ?? "";

describe("the camera's numbers (hall-geometry.ts)", () => {
  it("walks to the middle of the opened door's leaf, then turns to its side", () => {
    // The eye stands STAND_BACK before the segment; the leaf spans -LEAF_Z - DOOR_W to -LEAF_Z deep into it.
    const doorMiddleFromEye = STAND_BACK + (-LEAF_Z - DOOR_W / 2);
    expect(CAMERA_WALK).toBe(doorMiddleFromEye);
    expect(CAMERA_WALK).toBeLessThan(STAND_BACK + SEGMENT_DEPTH);
    expect(CAMERA_YAW_DEG).toBeGreaterThan(0);
    expect(CAMERA_YAW_DEG).toBeLessThanOrEqual(90);
    expect(CAMERA_SWING_DEG).toBeGreaterThan(0);
  });

  it("signs the yaw from the door's side: left negative, right positive", () => {
    for (let index = 0; index < 12; index++) {
      const yaw = Number.parseFloat(String((cameraStyle(doorSideOf(index)) as Record<string, string>)["--hall-yaw"]));
      expect(yaw).toBe(doorSideOf(index) === "left" ? -CAMERA_YAW_DEG : CAMERA_YAW_DEG);
    }
    expect((cameraStyle("left") as Record<string, string>)["--hall-push"]).toBe("1");
  });

  it("hands the walk, the push and the swing to the stylesheet through the hall's own properties", () => {
    const style = hallStyle() as Record<string, string>;
    expect(style["--hall-walk"]).toBe(`${CAMERA_WALK}px`);
    expect(style["--hall-swing"]).toBe(`${CAMERA_SWING_DEG}deg`);
    expect(Number.parseFloat(style["--hall-through"] ?? "")).toBeGreaterThan(0);
  });
});

describe("the camera's stylesheets", () => {
  const hall = css("./hall.css");
  const stage = css("./hall-stage.css");
  const turnEnd = `${(100 / (1 + PUSH_SHARE)).toString()}%`;

  it("splits the move where walkPhases does: the turn ends at 62.5% in every part that plays it", () => {
    expect(turnEnd).toBe("62.5%");
    for (const name of ["hall-camera", "hall-swing-right", "hall-swing-left", "hall-fill"]) {
      expect(keyframes(hall, name), name).toContain(turnEnd);
    }
  });

  it("lasts the walk duration and the push's share of it, from the token", () => {
    const total = `calc(var(--nd-dur-walk) * ${1 + PUSH_SHARE})`;
    expect(hall).toContain(`--hall-move: ${total}`);
    expect(stage).toContain(`animation: held-hall-fade ${total} linear both`);
  });

  it("plays only where there is a camera, and backwards for Back", () => {
    expect(hall).toMatch(/\[data-camera\] \[data-part="eye"\][^}]*animation: hall-camera/);
    expect(hall).toMatch(/\[data-camera="out"\][^{]*\{[^}]*animation-direction: reverse/);
    expect(stage).toMatch(/\[data-direction="out"\][^}]*animation-direction: reverse/);
  });

  it("reverses the opening leaf on Back too: its own rules set the animation shorthand, so the reverse rule matches them", () => {
    // The side rules are [data-slot][data-camera] [data-part=leaf][data-opening][data-side=...]: five attributes.
    // A rule that names fewer loses to them for `animation-direction`, whatever its order.
    const sideRule = /\[data-slot="hall"\]\[data-camera\] \[data-part="leaf"\]\[data-opening\]\[data-side="(left|right)"\] \{/g;
    expect([...hall.matchAll(sideRule)]).toHaveLength(2);
    const reverse = /(\[data-slot="hall"\]\[data-camera="out"\] \[data-part="leaf"\]\[data-opening\]\[data-side\]) \{([^}]*)\}/.exec(hall);
    expect(reverse?.[2]).toContain("animation-direction: reverse");
    const attributes = (selector: string) => (selector.match(/\[/g) ?? []).length;
    expect(attributes(reverse?.[1] ?? "")).toBeGreaterThanOrEqual(attributes('[data-slot="hall"][data-camera] [data-part="leaf"][data-opening][data-side="left"]'));
    // And it comes after them.
    expect(hall.indexOf(reverse?.[1] ?? "?")).toBeGreaterThan(hall.lastIndexOf('[data-opening][data-side="left"] {'));
  });

  it("starts the camera as far back as the track still had to travel, and not at all on Back (the copy sets no lag)", () => {
    expect(keyframes(hall, "hall-camera")).toMatch(/0% \{[^}]*translateZ\(var\(--hall-track-lag, 0px\)\);/);
  });

  it("scopes the stage's wrapper rules to its own frame, not the door frames inside the hall", () => {
    expect(stage).toContain('[data-slot="held-hall"] > [data-part="frame"] {');
    expect(stage).toContain('[data-slot="held-hall"][data-boxed] > [data-part="frame"] {');
    expect(stage).not.toMatch(/\[data-slot="held-hall"\](\[data-boxed\])? \[data-part="frame"\]/);
  });

  it("cuts: every distance and angle of the move is scaled by --nd-motion-travel, and the lamplight by it as well", () => {
    for (const name of ["hall-camera", "hall-swing-right", "hall-swing-left"]) {
      expect(keyframes(hall, name), name).toContain("var(--nd-motion-travel)");
    }
    expect(keyframes(hall, "hall-fill")).toContain("opacity: var(--nd-motion-travel)");
  });

  it("lays the frozen hall over the page without taking a press", () => {
    const rule = /\[data-slot="held-hall"\]\s*\{([^}]*)\}/.exec(stage)?.[1] ?? "";
    expect(rule).toContain("position: fixed");
    expect(rule).toContain("pointer-events: none");
    expect(rule).toContain("z-index: var(--nd-z-scene)");
  });
});

describe("the hall's remembered place", () => {
  const fakeHall = (rect: Partial<DOMRect>, tilt?: [string, string]) => {
    const el = document.createElement("div");
    el.getBoundingClientRect = () => ({ top: 0, left: 0, width: 0, height: 0, right: 0, bottom: 0, x: 0, y: 0, toJSON: () => ({}), ...rect });
    if (tilt) {
      el.style.setProperty("--hall-tilt-x", tilt[0]);
      el.style.setProperty("--hall-tilt-y", tilt[1]);
    }
    return el;
  };

  it("remembers the box and the tilt of the live hall at the moment a door opens", () => {
    forgetHallBox();
    expect(peekHallBox()).toBeNull();
    rememberHallBox(fakeHall({ top: 60, left: 4, width: 1200, height: 740 }, ["-0.100", "0.250"]));
    expect(peekHallBox()).toEqual({
      top: 60,
      left: 4,
      width: 1200,
      height: 740,
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      tiltX: "-0.100",
      tiltY: "0.250",
      trackLag: 0,
      waiting: false,
      creep: 0,
    });
  });

  it("starts the tilt at none, and forgets when there is no hall or it has no size", () => {
    rememberHallBox(fakeHall({ width: 800, height: 600 }));
    expect(peekHallBox()).toMatchObject({ tiltX: "0", tiltY: "0" });
    rememberHallBox(null);
    expect(peekHallBox()).toBeNull();
    rememberHallBox(fakeHall({ width: 800, height: 600 }));
    rememberHallBox(fakeHall({ width: 0, height: 0 }));
    expect(peekHallBox()).toBeNull();
  });
});

describe("the hall's remembered place, per entry", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    forgetHallBox();
  });

  const sized = (extra: (el: HTMLElement) => void = () => undefined) => {
    const el = document.createElement("div");
    el.getBoundingClientRect = () => ({ top: 1, left: 2, width: 800, height: 600, right: 802, bottom: 601, x: 2, y: 1, toJSON: () => ({}) });
    extra(el);
    return el;
  };

  it("keeps a box for each entry, so a room reached from an older search gets that search's place", () => {
    const old = { key: "k-old", propertyId: "h1" };
    const next = { key: "k-new", propertyId: "h1" };
    rememberHallBox(sized((el) => el.style.setProperty("--hall-tilt-x", "0.1")), old);
    rememberHallBox(sized((el) => el.style.setProperty("--hall-tilt-x", "0.4")), next);
    expect(peekHallBox(old)?.tiltX).toBe("0.1");
    expect(peekHallBox(next)?.tiltX).toBe("0.4");
    // Without an entry, the last open's; an entry nothing was remembered for has none.
    expect(peekHallBox()?.tiltX).toBe("0.4");
    expect(peekHallBox({ key: "k-new", propertyId: "other" })).toBeNull();
    rememberHallBox(null, old);
    expect(peekHallBox(old)).toBeNull();
    expect(peekHallBox(next)?.tiltX).toBe("0.4");
  });

  it("keeps the newest few, as the held runs do", () => {
    for (let i = 0; i < 5; i++) rememberHallBox(sized(), { key: `k${i}`, propertyId: "h" });
    expect(peekHallBox({ key: "k0", propertyId: "h" })).toBeNull();
    expect(peekHallBox({ key: "k1", propertyId: "h" })).toBeNull();
    expect(peekHallBox({ key: "k2", propertyId: "h" })).not.toBeNull();
    expect(peekHallBox({ key: "k4", propertyId: "h" })).not.toBeNull();
  });

  it("keeps one box per held search key, as the held runs do: three doors of one search do not push out another search that is still held", () => {
    const a1 = { key: "search-a", propertyId: "a1" };
    const tilt = (value: string) => sized((el) => el.style.setProperty("--hall-tilt-x", value));
    rememberHallBox(tilt("0.1"), a1);
    // Search B is held too (the store keeps three), and three of its doors are opened in turn.
    rememberHallBox(tilt("0.2"), { key: "search-b", propertyId: "b1" });
    rememberHallBox(tilt("0.3"), { key: "search-b", propertyId: "b2" });
    rememberHallBox(tilt("0.4"), { key: "search-b", propertyId: "b3" });
    // Back to A1: its place is still there, and B holds only the door opened last.
    expect(peekHallBox(a1)?.tiltX).toBe("0.1");
    expect(peekHallBox({ key: "search-b", propertyId: "b3" })?.tiltX).toBe("0.4");
    expect(peekHallBox({ key: "search-b", propertyId: "b1" })).toBeNull();
    expect(peekHallBox({ key: "search-b", propertyId: "b2" })).toBeNull();
  });

  it("finds a box only for the hotel it was taken for, whatever else is held under that search", () => {
    rememberHallBox(sized(), { key: "search-a", propertyId: "a1" });
    expect(peekHallBox({ key: "search-a", propertyId: "a1" })).not.toBeNull();
    expect(peekHallBox({ key: "search-a", propertyId: "a2" })).toBeNull();
    // Opening another door of the search replaces its box, and a failed measurement forgets it.
    rememberHallBox(sized(), { key: "search-a", propertyId: "a2" });
    expect(peekHallBox({ key: "search-a", propertyId: "a1" })).toBeNull();
    expect(peekHallBox({ key: "search-a", propertyId: "a2" })).not.toBeNull();
    rememberHallBox(null, { key: "search-a", propertyId: "a3" });
    expect(peekHallBox({ key: "search-a", propertyId: "a2" })).toBeNull();
  });

  it("remembers the layout the hall was drawn with: the waiting slots and the creep", () => {
    rememberHallBox(
      sized((el) => {
        el.setAttribute("data-waiting", "");
        el.setAttribute("data-layout-creep", "4");
      }),
    );
    expect(peekHallBox()).toMatchObject({ waiting: true, creep: 4 });
    rememberHallBox(sized((el) => el.setAttribute("data-layout-creep", "not a number")));
    expect(peekHallBox()).toMatchObject({ waiting: false, creep: 0 });
  });

  it("fits only the window it was measured in", () => {
    rememberHallBox(sized());
    const box = peekHallBox();
    expect(box).not.toBeNull();
    expect(hallBoxFits(box as NonNullable<typeof box>)).toBe(true);
    fc.assert(
      fc.property(fc.integer({ min: -400, max: 400 }), fc.integer({ min: -400, max: 400 }), (dw, dh) => {
        const original = { w: window.innerWidth, h: window.innerHeight };
        Object.defineProperty(window, "innerWidth", { configurable: true, value: original.w + dw });
        Object.defineProperty(window, "innerHeight", { configurable: true, value: original.h + dh });
        try {
          return hallBoxFits(box as NonNullable<typeof box>) === (dw === 0 && dh === 0);
        } finally {
          Object.defineProperty(window, "innerWidth", { configurable: true, value: original.w });
          Object.defineProperty(window, "innerHeight", { configurable: true, value: original.h });
        }
      }),
    );
  });
});

describe("the track's lag at the moment a door opens", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    forgetHallBox();
  });

  const matrix = (z: number) => `matrix3d(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, ${z}, 1)`;

  it("reads the z translation of a computed matrix, and 0 of anything else", () => {
    expect(translateZOf(matrix(-340))).toBe(-340);
    expect(translateZOf(matrix(12.5))).toBe(12.5);
    for (const other of ["none", "", "matrix(1, 0, 0, 1, 0, 0)", "translateZ(4px)", "matrix3d(1, 2)", null, undefined, 7]) {
      expect(translateZOf(other)).toBe(0);
    }
    fc.assert(fc.property(fc.double({ min: -5000, max: 5000, noNaN: true }), (z) => translateZOf(matrix(z)) === z));
  });

  const hallWithTrack = (animations: unknown[] | null) => {
    const root = document.createElement("div");
    root.getBoundingClientRect = () => ({ top: 0, left: 0, width: 800, height: 600, right: 800, bottom: 600, x: 0, y: 0, toJSON: () => ({}) });
    const track = document.createElement("div");
    track.setAttribute("data-part", "track");
    if (animations !== null) track.getAnimations = () => animations as Animation[];
    root.append(track);
    return root;
  };
  const step = (to: number, over: Record<string, unknown> = {}) => ({
    transitionProperty: "transform",
    playState: "running",
    effect: { getKeyframes: () => [{ transform: matrix(0) }, { transform: matrix(to) }] },
    ...over,
  });

  it("is how far the interpolated offset still is from the one the step ends on", () => {
    vi.spyOn(window, "getComputedStyle").mockReturnValue({ transform: matrix(700) } as unknown as CSSStyleDeclaration);
    rememberHallBox(hallWithTrack([step(1000)]));
    expect(peekHallBox()?.trackLag).toBe(-300);
  });

  const translate3d = (z: number) => `translate3d(0px, 0px, ${z}px)`;

  it("reads the lag from a transition endpoint given as a translate list, as well as a matrix", () => {
    vi.spyOn(window, "getComputedStyle").mockReturnValue({ transform: matrix(700) } as unknown as CSSStyleDeclaration);
    const toList = (z: number) => ({
      transitionProperty: "transform",
      playState: "running",
      effect: { getKeyframes: () => [{ transform: translate3d(0) }, { transform: translate3d(z) }] },
    });
    rememberHallBox(hallWithTrack([toList(1000)]));
    // The track is at 700 and ends at 1000: the camera starts 300 back, not 700 forward.
    expect(peekHallBox()?.trackLag).toBe(-300);
    // The current value too may be a translate list (a computed style that has not resolved to a matrix).
    vi.mocked(window.getComputedStyle).mockReturnValue({ transform: translate3d(700) } as unknown as CSSStyleDeclaration);
    rememberHallBox(hallWithTrack([toList(1000)]));
    expect(peekHallBox()?.trackLag).toBe(-300);
    rememberHallBox(hallWithTrack([step(1000)]));
    expect(peekHallBox()?.trackLag).toBe(-300);
    for (const form of ["translate3d(0, 0, 1000px)", "translateZ(1000px)", "translate3d(0px, 0px, 1e3px)"]) {
      rememberHallBox(
        hallWithTrack([{ transitionProperty: "transform", playState: "running", effect: { getKeyframes: () => [{ transform: form }] } }]),
      );
      expect(peekHallBox()?.trackLag).toBe(-300);
    }
  });

  it("is no lag at all when either value cannot be read, not the other value's whole offset", () => {
    const at = (transform: string, end: unknown) => {
      vi.spyOn(window, "getComputedStyle").mockReturnValue({ transform } as unknown as CSSStyleDeclaration);
      rememberHallBox(
        hallWithTrack([{ transitionProperty: "transform", playState: "running", effect: { getKeyframes: () => [{ transform: end }] } }]),
      );
      return peekHallBox()?.trackLag;
    };
    expect(at(matrix(700), "rotateY(10deg)")).toBe(0);
    expect(at(matrix(700), "translate3d(0px, 0px, calc(var(--x) * 1px))")).toBe(0);
    expect(at(matrix(700), undefined)).toBe(0);
    expect(at("garbage", matrix(1000))).toBe(0);
    expect(at("", translate3d(1000))).toBe(0);
    // An end that is plainly none, or a 2D matrix, is a readable zero.
    expect(at(matrix(700), "none")).toBe(700);
    expect(at(matrix(700), "matrix(1, 0, 0, 1, 0, 0)")).toBe(700);
  });

  it("is nothing when the track has settled, runs no transform step, or the browser cannot say", () => {
    vi.spyOn(window, "getComputedStyle").mockReturnValue({ transform: matrix(700) } as unknown as CSSStyleDeclaration);
    for (const animations of [[], [step(1000, { playState: "finished" })], [step(1000, { transitionProperty: "opacity" })], null]) {
      rememberHallBox(hallWithTrack(animations));
      expect(peekHallBox()?.trackLag).toBe(0);
    }
  });
});
