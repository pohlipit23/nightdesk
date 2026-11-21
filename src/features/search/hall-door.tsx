import type { CSSProperties } from "react";
import ClawMarks from "../../components/claw-marks";
import { useFrightView } from "../../theme/fright";
import { mark } from "../../theme/tokens";
import BladeSign from "./blade-sign";
import { floorScenery, slumpScenery, wallScenery } from "./hall-scenery";
import type { SegmentScenery } from "./scenery-plan";
import type { Door } from "./types";

// The mock draws its claw gouges about 150 px long; the largest mark token comes nearest.
const CLAW_HEIGHT = Number.parseFloat(mark["--nd-mark-4"]);

export interface HallDoorProps {
  door: Door;
  current: boolean;
  /** Darkness over this segment, from segmentDarkness. */
  dark: number;
  scenery: SegmentScenery;
  nights: number;
  /** This door was opened: its leaf carries `data-opening` for the walk-in of brief 05. */
  opening: boolean;
}

/**
 * One segment of the hall with its door (mock `.h-seg`): two walls (one with the hole and the frame, the
 * other with what hangs opposite), floor, ceiling, the Lamp, the leaf with its number plate and knob, and the
 * blade sign. The door number is `index + 1` (R04.11.11).
 */
export function HallDoor({ door, current, dark, scenery, nights, opening }: HallDoorProps) {
  const { index, side, hotel, lampLit } = door;
  const style = { "--i": index, "--seg-dark": dark } as CSSProperties;
  // No scenery without a hall presentation (the page shows the list at Lights On anyway).
  const dressed = useFrightView().scenery !== "none";
  const claw = dressed ? scenery.claw : null;
  const wall = (wallSide: "left" | "right") =>
    wallSide === side ? (
      <div data-part="wall" data-side={wallSide} data-hole="">
        <i data-part="frame" />
      </div>
    ) : (
      <div data-part="wall" data-side={wallSide}>
        {dressed && wallScenery(scenery, nights)}
      </div>
    );

  return (
    <div
      data-part="segment"
      data-kind="door"
      data-lit={lampLit ? "" : undefined}
      data-current={current ? "" : undefined}
      style={style}
    >
      {wall("left")}
      {wall("right")}
      <div data-part="floor">{dressed && floorScenery(scenery)}</div>
      <div data-part="ceiling" />
      <i data-part="lamp" data-lit={lampLit ? "" : undefined} aria-hidden="true" />
      <div data-part="leaf" data-side={side} data-door-index={index} data-opening={opening ? "" : undefined}>
        {claw && (
          <i
            data-part="claw"
            style={{ "--x": `${claw.x}px`, "--y": `${claw.y}px`, "--r": `${claw.rotateDeg}deg` } as CSSProperties}
          >
            <ClawMarks height={CLAW_HEIGHT} />
          </i>
        )}
        <b data-part="plate">{index + 1}</b>
        <i data-part="knob" />
      </div>
      <BladeSign hotel={hotel} side={side} doorIndex={index} />
      {dressed && slumpScenery(scenery)}
    </div>
  );
}

export default HallDoor;
