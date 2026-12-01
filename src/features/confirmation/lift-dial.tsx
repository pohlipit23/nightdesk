import type { NeedleStop } from "./booking-wait";
import { liftCopy } from "./copy";

// The dial's geometry, in its own drawing units: the needle turns about the hub at the foot of the arc.
const HUB = { x: 60, y: 56 };
const LABEL_R = 46;
const TICK = { from: 34, to: 40 };
const LABEL_SIZE = 9;
const MARKS: ReadonlyArray<{ stop: Exclude<NeedleStop, "between">; deg: number }> = [
  { stop: "paying", deg: -55 },
  { stop: "booking", deg: 0 },
  { stop: "ground", deg: 55 },
];

const at = (deg: number, r: number) => {
  const rad = (deg * Math.PI) / 180;
  return { x: HUB.x + r * Math.sin(rad), y: HUB.y - r * Math.cos(rad) };
};

/**
 * The brass floor dial over the lift gate. The needle's place is the stay's state (paying, booking, the ground floor
 * once it is confirmed, stuck between floors when the hotel refused it); its angle per stop is set in lift.css, so a
 * change of state swings it. Drawn for the eye only: the notice heading says the state in words.
 */
export default function FloorDial({ needle }: { needle: NeedleStop }) {
  return (
    <svg data-part="lift-dial" viewBox="0 0 120 64" focusable="false" aria-hidden="true">
      <path data-part="lift-dial-face" d={`M ${at(-80, 52).x} ${at(-80, 52).y} A 52 52 0 0 1 ${at(80, 52).x} ${at(80, 52).y} Z`} />
      {MARKS.map(({ stop, deg }) => {
        const a = at(deg, TICK.from);
        const b = at(deg, TICK.to);
        const label = at(deg, LABEL_R);
        return (
          <g key={stop}>
            <line data-part="lift-dial-tick" x1={a.x} y1={a.y} x2={b.x} y2={b.y} />
            <text data-part="lift-dial-label" x={label.x} y={label.y} fontSize={LABEL_SIZE} textAnchor="middle" dominantBaseline="central">
              {liftCopy.dial[stop]}
            </text>
          </g>
        );
      })}
      <g data-part="lift-needle" data-needle={needle}>
        <line x1={HUB.x} y1={HUB.y} x2={HUB.x} y2={HUB.y - 32} />
      </g>
      <circle data-part="lift-dial-hub" cx={HUB.x} cy={HUB.y} r={4} />
    </svg>
  );
}
