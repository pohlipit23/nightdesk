import { useState } from "react";
import type { CSSProperties } from "react";
import type { Runnel, Stroke } from "./raked-strokes";
import { CELL_H, PAD, sliversOf } from "./raked-strokes";

export type RakedState = "rest" | "chosen" | "struck";

export interface RakedDrawingProps {
  value: string;
  strokes: Stroke[];
  runnels: Runnel[];
  strike: Stroke | null;
  box: { width: number; height: number };
  height: number;
  state: RakedState;
  arrive: boolean;
  run: boolean;
}

const indexStyle = (index: number) => ({ "--i": index }) as CSSProperties;

/** A stroke is the same stroke while its place and its shape are the same: React keeps that node, so it is not raked again. */
const strokeKey = (s: Stroke) => `${s.index}:${s.x1},${s.y1},${s.x2},${s.y2}`;

export default function RakedDrawing({ value, strokes, runnels, strike, box, height, state, arrive, run }: RakedDrawingProps) {
  const all = strike ? [...strokes, strike] : strokes;
  // The delay of a stroke is counted from the first stroke that is new, not from the start of the word, and is fixed
  // at the stroke's first render: strokes already drawn stay as they are, and the strokes just typed start at once.
  const [held, setHeld] = useState(() => new Map(all.map((s) => [strokeKey(s), s.index] as const)));
  let delays = held;
  if (all.length !== held.size || all.some((s) => !held.has(strokeKey(s)))) {
    const fresh = all.filter((s) => !held.has(strokeKey(s)));
    const base = fresh.length > 0 ? Math.min(...fresh.map((s) => s.index)) : 0;
    delays = new Map(all.map((s) => [strokeKey(s), held.get(strokeKey(s)) ?? s.index - base] as const));
    setHeld(delays);
  }
  // `height` is the glyph height. The padding and the room for trails sit outside it.
  const scale = height / CELL_H;
  const width = box.width * scale;
  return (
    <span
      data-slot="raked"
      data-mode="drawn"
      data-state={state}
      data-arrive={arrive ? "" : undefined}
      data-run={run ? "" : undefined}
      style={{ width, height }}
    >
      <span className="sr-only" data-slot="raked-value">
        {value}
      </span>
      <svg
        aria-hidden="true"
        focusable="false"
        viewBox={`0 0 ${box.width} ${box.height}`}
        width={width}
        height={box.height * scale}
        style={{ top: -PAD * scale }}
      >
        {all.map((stroke) => (
          <g key={strokeKey(stroke)} data-part="stroke" style={indexStyle(delays.get(strokeKey(stroke)) ?? stroke.index)}>
            {sliversOf(stroke).map((sliver, i) => (
              <path key={`s${i}`} data-part="shadow" d={sliver.shadowD} />
            ))}
            {sliversOf(stroke).map((sliver, i) => (
              <path key={`p${i}`} data-part="sliver" data-role={sliver.role} d={sliver.d} />
            ))}
          </g>
        ))}
        {run &&
          runnels.map((runnel) => (
            <line key={`r${runnel.index}`} data-part="runnel" x1={runnel.x} x2={runnel.x} y1={runnel.y1} y2={runnel.y2} />
          ))}
      </svg>
    </span>
  );
}
