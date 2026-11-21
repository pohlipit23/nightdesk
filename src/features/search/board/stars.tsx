// Stars pricked into a corner of the door (R07.3.7): one row of pinpricks per Stars option, lit for the options the
// guest has checked. It mirrors the checked stars and carries nothing else: `aria-hidden`, never focusable, and
// the CheckboxGroup keeps its own checked state and names. The numbers are drawing units of this module's viewBox.
import type { CSSProperties } from "react";

const PITCH = 11;
const ROW = 12;
const LEFT = 8;
const TOP = 8;

export interface StarsProps {
  /** Every Stars option, in order (3, 4, 5). */
  options: readonly number[];
  /** The checked ones. */
  checked: readonly number[];
}

/** A four-point star about (x, y). */
function star(x: number, y: number, r: number): string {
  const k = r / 3;
  return `M${x} ${y - r} L${x + k} ${y - k} L${x + r} ${y} L${x + k} ${y + k} L${x} ${y + r} L${x - k} ${y + k} L${x - r} ${y} L${x - k} ${y - k} Z`;
}

export function Stars({ options, checked }: StarsProps) {
  const widest = Math.max(1, ...options);
  const width = LEFT * 2 + (widest - 1) * PITCH;
  const height = TOP * 2 + (Math.max(1, options.length) - 1) * ROW;
  return (
    <svg
      data-slot="pricks"
      data-lit={options.filter((o) => checked.includes(o)).length}
      viewBox={`0 0 ${width} ${height}`}
      style={{ "--pricks-w": width, "--pricks-h": height } as CSSProperties}
      focusable="false"
      aria-hidden="true"
    >
      {options.map((count, row) => {
        const on = checked.includes(count);
        const y = TOP + row * ROW;
        return (
          <g key={count} data-part="row" data-on={on ? "" : undefined}>
            {on && <path data-part="thread" d={`M${LEFT} ${y} H${LEFT + (count - 1) * PITCH}`} />}
            {Array.from({ length: count }, (_, i) =>
              on ? <path key={i} data-part="prick" d={star(LEFT + i * PITCH, y, 4)} /> : <circle key={i} data-part="prick" cx={LEFT + i * PITCH} cy={y} r="1.2" />,
            )}
          </g>
        );
      })}
    </svg>
  );
}

export default Stars;
