import type { CSSProperties } from "react";
import ClawMarks from "../../components/claw-marks";
import { useFrightView } from "../../theme/fright";
import { mark } from "../../theme/tokens";
import BladeSign from "./blade-sign";
import { floorScenery, slumpScenery, wallScenery } from "./hall-scenery";
import type { SegmentScenery } from "./scenery-plan";
import type { DoorSlot } from "./types";
import { ThresholdSpill, ThresholdStrip, WAITING_DOORS } from "./waiting-doors";

// The mock draws its claw gouges about 150 px long; the largest mark token comes nearest.
const CLAW_HEIGHT = Number.parseFloat(mark["--nd-mark-4"]);

export interface HallDoorProps {
  /** A door with its hotel, or a waiting door (`hotel: null`) in the slot its hotel will take (R07.4.5). */
  door: DoorSlot;
  current: boolean;
  /** Darkness over this segment, from segmentDarkness. */
  dark: number;
  scenery: SegmentScenery;
  nights: number;
  /** This door was opened: its leaf carries `data-opening` for the camera walk-in (R07.5.3). */
  opening: boolean;
}

/**
 * One segment of the hall with its door (mock `.h-seg`): two walls (one with the hole and the frame, the
 * other with what hangs opposite), floor, ceiling, the Lamp, the leaf with its number plate and knob, and the
 * blade sign. The door number is `index + 1` (R04.11.11).
 *
 * A waiting door is the same segment before its hotel has answered: the leaf is shut with its knob and the
 * Threshold_Strip under it is cold, with no number plate, no blade sign and no Lamp lit. When the hotel
 * lands the same elements take the plate, the sign and the lit Lamp, and the strip turns warm (R07.4.5).
 * The first WAITING_DOORS doors keep their strip for the life of the hall, warm.
 */
export function HallDoor({ door, current, dark, scenery, nights, opening }: HallDoorProps) {
  const { index, side, hotel, lampLit } = door;
  const style = { "--i": index, "--seg-dark": dark } as CSSProperties;
  // No scenery without a hall presentation (the page shows the list at Lights On anyway).
  const dressed = useFrightView().scenery !== "none";
  const claw = dressed ? scenery.claw : null;
  const stripped = index < WAITING_DOORS;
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
      data-waiting={hotel === null ? "" : undefined}
      data-current={current ? "" : undefined}
      style={style}
    >
      {wall("left")}
      {wall("right")}
      <div data-part="floor">
        {dressed && floorScenery(scenery)}
        {stripped && <ThresholdSpill warm={hotel !== null} side={side} />}
      </div>
      <div data-part="ceiling" />
      <i data-part="lamp" data-lit={lampLit ? "" : undefined} aria-hidden="true" />
      <div
        data-part="leaf"
        data-side={side}
        // No index on a waiting leaf (it has no hotel to walk to); the hall ignores presses inside a waiting
        // segment, so the leaf is not mistaken for the hall's background (hall.tsx).
        data-door-index={hotel === null ? undefined : index}
        data-opening={opening ? "" : undefined}
      >
        {claw && (
          <i
            data-part="claw"
            style={{ "--x": `${claw.x}px`, "--y": `${claw.y}px`, "--r": `${claw.rotateDeg}deg` } as CSSProperties}
          >
            <ClawMarks height={CLAW_HEIGHT} />
          </i>
        )}
        {hotel !== null && <b data-part="plate">{index + 1}</b>}
        <i data-part="knob" />
        {stripped && <ThresholdStrip warm={hotel !== null} />}
      </div>
      {hotel !== null && <BladeSign hotel={hotel} side={side} doorIndex={index} />}
      {dressed && slumpScenery(scenery)}
    </div>
  );
}

export default HallDoor;
