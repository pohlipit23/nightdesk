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

export default function RakedDrawing({ value, strokes, runnels, strike, box, height, state, arrive, run }: RakedDrawingProps) {
  const all = strike ? [...strokes, strike] : strokes;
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
        key={value}
        aria-hidden="true"
        focusable="false"
        viewBox={`0 0 ${box.width} ${box.height}`}
        width={width}
        height={box.height * scale}
        style={{ top: -PAD * scale }}
      >
        {all.map((stroke) => (
          <g key={stroke.index} data-part="stroke" style={indexStyle(stroke.index)}>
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
