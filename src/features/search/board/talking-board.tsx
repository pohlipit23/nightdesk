// The talking board (R07.3.1 to R07.3.3, R07.3.9): an arc of the letters A to Z and the digits 0 to 9 over the
// real destination field, a planchette that glides to each typed letter, and the destination's matches along
// the bottom edge. Decoration only: `aria-hidden`, never focusable, and the Combobox under it keeps its own text,
// role and keyboard behaviour. The glide is a `transform` transition set in board.css; under reduced motion the
// planchette jumps to the last letter at once and the transition is off.
import { useEffect, useState } from "react";
import type { CSSProperties } from "react";
import { BOARD_HOME, BOARD_LETTERS, BOARD_VIEW, boardPath, LETTER_SIZE } from "./board-path";

/** At most one letter per this many ms (R07.3.2). */
export const LETTER_STEP_MS = 120;
/** The matches that fit along the bottom edge. */
export const MATCHES_SHOWN = 3;

export interface TalkingBoardProps {
  /** What the guest has typed, as it stands. */
  text: string;
  /** The Combobox's current place names, plain text along the bottom edge. */
  matches: readonly string[];
  motion: "full" | "reduced";
  /** The pause between letters; a test passes its own. */
  stepMs?: number;
}

/** A crescent in a 24 by 24 box, for the corner of the board opposite the sun. */
const CRESCENT = "M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z";

/** The planchette: a rounded teardrop with a window to read a letter through, drawn about its own origin. */
function Planchette() {
  return (
    <g data-part="planchette-shape">
      <path d="M0 -15 C9 -15 14 -7 12 1 C10 9 4 14 0 17 C-4 14 -10 9 -12 1 C-14 -7 -9 -15 0 -15 Z" />
      <circle data-part="window" cx="0" cy="-2" r="5.5" />
    </g>
  );
}

export function TalkingBoard({ text, matches, motion, stepMs = LETTER_STEP_MS }: TalkingBoardProps) {
  const path = boardPath(text);
  const [step, setStep] = useState(0);
  // A step the path no longer has (text deleted) is dropped during render, so typing again starts from the new end.
  if (step > path.length) setStep(path.length);
  // Backspacing clamps at once; reduced motion shows the last stop with no steps between.
  const shown = motion === "reduced" ? path.length : Math.min(step, path.length);

  useEffect(() => {
    if (motion === "reduced" || step >= path.length) return;
    // The first letter moves at once; each letter after it waits one step, so a fast typist is never outrun.
    const timer = setTimeout(() => setStep((s) => s + 1), step === 0 ? 0 : stepMs);
    return () => clearTimeout(timer);
  }, [motion, step, path.length, stepMs]);

  const stop = shown === 0 ? BOARD_HOME : (path[shown - 1] ?? BOARD_HOME);
  const lit = shown === 0 ? null : (path[shown - 1]?.char ?? null);
  const listed = matches.slice(0, MATCHES_SHOWN);

  return (
    <div data-slot="talking-board" data-glide={motion === "full" ? "on" : "off"} aria-hidden="true">
      <svg viewBox={`0 0 ${BOARD_VIEW.width} ${BOARD_VIEW.height}`} focusable="false">
        <path data-part="edge" d={`M4 ${BOARD_VIEW.height} V40 Q4 4 40 4 H${BOARD_VIEW.width - 40} Q${BOARD_VIEW.width - 4} 4 ${BOARD_VIEW.width - 4} 40 V${BOARD_VIEW.height}`} />
        <circle data-part="sun" cx="22" cy="22" r="7" />
        <path data-part="moon" d={CRESCENT} transform={`translate(${BOARD_VIEW.width - 34} 10) scale(0.6)`} />
        {BOARD_LETTERS.map((p) => (
          <text key={p.char} data-part="letter" data-lit={p.char === lit ? "" : undefined} x={p.x} y={p.y} fontSize={LETTER_SIZE} textAnchor="middle" dominantBaseline="central">
            {p.char}
          </text>
        ))}
        <g data-part="planchette" style={{ "--px": stop.x, "--py": stop.y } as CSSProperties}>
          <Planchette />
        </g>
      </svg>
      <ul data-part="matches">
        {listed.map((name) => (
          <li key={name}>{name}</li>
        ))}
      </ul>
    </div>
  );
}

export default TalkingBoard;
