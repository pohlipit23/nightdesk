import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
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
import { forgetHallBox, peekHallBox, rememberHallBox } from "./hall-box";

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
    expect(peekHallBox()).toEqual({ top: 60, left: 4, width: 1200, height: 740, tiltX: "-0.100", tiltY: "0.250" });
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
