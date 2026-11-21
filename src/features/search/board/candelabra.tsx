// The candelabra (R07.3.6, R07.3.9): the party of one room as candles on a brass bar, a tall candle per adult and
// a tapered candle per child, one candelabra per room. Decoration only: `aria-hidden`, and the real number inputs
// with their steppers stay where they are. The flames are still; at full motion they may glow slowly (opacity
// only, paused by the ambient flag). The numbers below are drawing units of this module's own viewBox.
import { candlesFor } from "./candle";
import type { Candle } from "./candle";

const PITCH = 14;
const SIDE = 10;
const BAR_Y = 46;
const BAR_H = 5;
const ADULT = { width: 8, height: 34 };
const CHILD = { width: 7, height: 22, tip: 3 };
const VIEW_HEIGHT = 64;

export interface CandelabraProps {
  /** The room number, from 1. */
  room: number;
  adults: number;
  children: number;
}

function CandleShape({ candle, x }: { candle: Candle; x: number }) {
  const adult = candle.kind === "adult";
  const w = adult ? ADULT.width : CHILD.width;
  const h = adult ? ADULT.height : CHILD.height;
  const top = BAR_Y - h;
  const left = x - w / 2;
  const body = adult
    ? `M${left} ${BAR_Y} V${top} H${left + w} V${BAR_Y} Z`
    : // A taper: the wick end is narrower than the foot.
      `M${left} ${BAR_Y} L${x - CHILD.tip / 2} ${top} H${x + CHILD.tip / 2} L${left + w} ${BAR_Y} Z`;
  return (
    <g data-part="candle" data-kind={candle.kind}>
      <path data-part="wax" d={body} />
      <path data-part="flame" d={`M${x} ${top - 9} C${x + 3.5} ${top - 5} ${x + 2.5} ${top - 1} ${x} ${top - 1} C${x - 2.5} ${top - 1} ${x - 3.5} ${top - 5} ${x} ${top - 9} Z`} />
    </g>
  );
}

export function Candelabra({ room, adults, children }: CandelabraProps) {
  const lit = candlesFor([{ adults, children }])[0];
  const candles = lit?.candles ?? [];
  const width = Math.max(candles.length, 2) * PITCH + SIDE * 2;
  const mid = width / 2;
  return (
    <svg
      data-slot="candelabra"
      data-room={room}
      data-candles={candles.length}
      viewBox={`0 0 ${width} ${VIEW_HEIGHT}`}
      focusable="false"
      aria-hidden="true"
    >
      {candles.map((candle, i) => (
        // The row is centred on the bar.
        <CandleShape key={i} candle={candle} x={mid - ((candles.length - 1) * PITCH) / 2 + i * PITCH} />
      ))}
      <rect data-part="bar" x={SIDE / 2} y={BAR_Y} width={width - SIDE} height={BAR_H} rx="2" />
      <path data-part="stem" d={`M${mid - 3} ${BAR_Y + BAR_H} H${mid + 3} L${mid + 2} ${VIEW_HEIGHT - 6} H${mid - 2} Z`} />
      <rect data-part="foot" x={mid - 12} y={VIEW_HEIGHT - 6} width="24" height="4" rx="2" />
    </svg>
  );
}

export default Candelabra;
