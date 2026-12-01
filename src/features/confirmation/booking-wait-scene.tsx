import { needleFor } from "./booking-wait";
import { liftCopy } from "./copy";
import FloorDial from "./lift-dial";

export type LiftStage = "paying" | "booking" | "stopped";

// The car's back wall: two rows of raised panels.
const PANELS = [0, 1, 2, 3, 4, 5];
// The fingers of the hand that grips the gate, wrapped round its bar, in the hand drawing's own units.
const FINGERS: ReadonlyArray<{ y: number; w: number }> = [
  { y: 62, w: 30 },
  { y: 80, w: 33 },
  { y: 98, w: 32 },
  { y: 116, w: 27 },
];

/**
 * The lift (Witching Hour only, never rendered at Lights On), filling the screen under the header (amended 2026-12-01,
 * owner): the inside of an old cage lift car riding down while the desk waits. The floor needle on the dial at the top
 * stands at the stay's state; the lamp flickers from the start, something drags across the roof within a few seconds, a
 * bloody hand grips the gate. A small plate low on the car says the plain status. Stopped, when the hotel refused the
 * booking, it hangs between floors, dark and still, under the plain notice. Scenery for the eye, hidden from assistive
 * technology: the notice's heading and notes say the state in words.
 */
export default function BookingWaitScene({ stage }: { stage: LiftStage }) {
  const needle = needleFor(stage === "stopped" ? "booking_failed" : stage) ?? "between";
  return (
    <div data-part="lift" data-stage={stage} aria-hidden="true">
      <div data-part="lift-walls">
        {PANELS.map((i) => (
          <span key={i} data-part="lift-panel" />
        ))}
      </div>
      <div data-part="lift-light">
        <span data-part="lift-glow" />
        <span data-part="lift-bulb" />
      </div>
      <svg data-part="lift-roof-shadow" viewBox="0 0 200 40" focusable="false" aria-hidden="true">
        <ellipse cx={100} cy={14} rx={70} ry={12} />
        <path d="M 40 8 q 30 8 60 4 M 50 20 q 36 6 70 0 M 120 6 q 20 6 46 4" />
      </svg>
      <div data-part="lift-gate" />
      <svg data-part="lift-hand" viewBox="0 0 120 240" focusable="false" aria-hidden="true">
        <path data-part="lift-hand-palm" d="M 0 50 q 30 -6 54 8 l 0 76 q -26 12 -54 6 z" />
        <rect data-part="lift-hand-bar" x={52} y={0} width={14} height={240} />
        <path data-part="lift-hand-run" d="M 56 128 q 3 40 -1 78 q 5 14 7 0 q 3 -40 2 -78 z" />
        {FINGERS.map(({ y, w }) => (
          <g key={y}>
            <rect data-part="lift-finger" x={44} y={y - 7} width={w} height={14} rx={7} />
            <rect data-part="lift-nail" x={44 + w - 9} y={y - 5} width={7} height={10} rx={3} />
          </g>
        ))}
        <path data-part="lift-hand-stain" d="M 46 58 q 12 -4 22 2 q -6 6 -4 16 q -8 -10 -18 -4 z M 60 112 q 8 4 12 12 q -8 -2 -12 4 z" />
      </svg>
      <div data-part="lift-vignette" />
      <div data-part="lift-dial-mount">
        <FloorDial needle={needle} />
      </div>
      {stage === "stopped" ? null : <p data-part="lift-plate">{liftCopy.plate[stage]}</p>}
    </div>
  );
}
