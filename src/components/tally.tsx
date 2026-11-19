import { useFrightView } from "../theme/fright";
import RakedDrawing from "./raked-drawing";
import { MAX_TALLY_MARKS, tallyBox, tallyStrokes } from "./raked-strokes";
import { MIN_MARK_HEIGHT } from "./raked-text";
import "./raked-text.css";

export interface TallyProps {
  count: number;
  height: number;
}

export default function Tally({ count, height }: TallyProps) {
  const { presentation, motion } = useFrightView();
  const h = Math.max(MIN_MARK_HEIGHT, height);
  const strokes = presentation === "plain" ? [] : tallyStrokes(count);

  if (strokes.length === 0 || count > MAX_TALLY_MARKS) {
    return (
      <span data-slot="raked" data-mode="type" data-state="rest">
        {String(count)}
      </span>
    );
  }

  return (
    <RakedDrawing
      value={String(count)}
      strokes={strokes}
      runnels={[]}
      strike={null}
      box={tallyBox(count)}
      height={h}
      state="rest"
      arrive={motion === "full"}
      run={false}
    />
  );
}
