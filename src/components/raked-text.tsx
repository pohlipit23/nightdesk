import { mark } from "../theme/tokens";
import { useFrightView } from "../theme/fright";
import RakedDrawing from "./raked-drawing";
import type { RakedState } from "./raked-drawing";
import { rakedBox, rakedStrokes, runnelsOf, strikeStroke } from "./raked-strokes";
import "./raked-text.css";

export const MIN_MARK_HEIGHT = Number.parseFloat(mark["--nd-mark-1"]);

export interface RakedTextProps {
  text: string;
  height: number;
  chosen?: boolean;
  struck?: boolean;
}

export default function RakedText({ text, height, chosen = false, struck = false }: RakedTextProps) {
  const { presentation, scenery, motion } = useFrightView();
  const h = Math.max(MIN_MARK_HEIGHT, height);
  const state: RakedState = struck ? "struck" : chosen ? "chosen" : "rest";
  const strokes = presentation === "plain" ? [] : rakedStrokes(text);

  if (strokes.length === 0) {
    return (
      <span data-slot="raked" data-mode="type" data-state={state}>
        {text}
      </span>
    );
  }

  return (
    <RakedDrawing
      value={text}
      strokes={strokes}
      runnels={runnelsOf(text)}
      strike={struck ? strikeStroke(text) : null}
      box={rakedBox(text)}
      height={h}
      state={state}
      arrive={motion === "full"}
      run={chosen && !struck && scenery === "changing" && motion === "full"}
    />
  );
}
