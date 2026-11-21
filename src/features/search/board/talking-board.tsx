// The talking board (R07.3.1 to R07.3.3, R07.3.9): an arc of the letters A to Z and the digits 0 to 9 over the
// real destination field, a planchette that glides to each typed letter, and the destination's matches along
// the bottom edge. Decoration only: `aria-hidden`, never focusable, and the Combobox under it keeps its own text,
// role and keyboard behaviour. The glide is a `transform` transition set in board.css; under reduced motion the
// planchette jumps to the last letter at once and the transition is off.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { BOARD_HOME, BOARD_LETTERS, BOARD_VIEW, boardPath, LETTER_SIZE, PLANCHETTE_REACH } from "./board-path";

/** At most one letter per this many ms (R07.3.2). */
export const LETTER_STEP_MS = 120;
/** The matches that fit along the bottom edge. */
export const MATCHES_SHOWN = 3;

/** One match along the bottom edge: the place's stable id and the name drawn for it. */
export interface BoardMatch {
  /** The place's own key. Names can repeat; the key never does, so it is what a row is keyed by. */
  key: string;
  label: string;
}

export interface TalkingBoardProps {
  /** What the guest has typed, as it stands. */
  text: string;
  /** The Combobox's current places, plain text along the bottom edge. */
  matches: readonly BoardMatch[];
  motion: "full" | "reduced";
  /** The pause between letters; a test passes its own. */
  stepMs?: number;
}

/** A crescent in a 24 by 24 box, for the corner of the board opposite the sun. */
const CRESCENT = "M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z";

/** The window to read a letter through, in the planchette's own units. */
const WINDOW = { cx: 0, cy: -2, r: 5.5 } as const;
/**
 * The teardrop with the window cut out of it (even-odd), so the letter beneath shows through a real opening. Its
 * top and bottom points are `PLANCHETTE_REACH`, the extent the board's home and clearance are worked out from.
 */
const PLANCHETTE_BODY =
  `M0 ${-PLANCHETTE_REACH.up} C9 ${-PLANCHETTE_REACH.up} 14 -7 12 1 C10 9 4 14 0 ${PLANCHETTE_REACH.down} ` +
  `C-4 14 -10 9 -12 1 C-14 -7 -9 ${-PLANCHETTE_REACH.up} 0 ${-PLANCHETTE_REACH.up} Z ` +
  `M${WINDOW.cx - WINDOW.r} ${WINDOW.cy} a${WINDOW.r} ${WINDOW.r} 0 1 0 ${WINDOW.r * 2} 0 a${WINDOW.r} ${WINDOW.r} 0 1 0 ${-WINDOW.r * 2} 0 Z`;

/** The planchette: a rounded teardrop with a window to read a letter through, drawn about its own origin. */
function Planchette() {
  return (
    <g data-part="planchette-shape">
      <path d={PLANCHETTE_BODY} fillRule="evenodd" />
      <circle data-part="window" cx={WINDOW.cx} cy={WINDOW.cy} r={WINDOW.r} />
    </g>
  );
}

/** How many leading characters two strings share. */
function sharedPrefix(a: string, b: string): number {
  let n = 0;
  while (n < a.length && n < b.length && a[n] === b[n]) n++;
  return n;
}

export function TalkingBoard({ text, matches, motion, stepMs = LETTER_STEP_MS }: TalkingBoardProps) {
  const path = boardPath(text);
  const chars = path.map((p) => p.char).join("");
  // The stops the planchette has visited, as the letters it touched. Only the part that still matches the path
  // counts: edit `Bri` to `Bath` and it stands on `B` and walks on to `A`, `T`, `H`; it never skips the letters
  // the new word has that the old one did not.
  const [visited, setVisited] = useState("");
  const reached = sharedPrefix(visited, chars);
  // Reduced motion skips the walk, so the cursor is carried to the end: turning full motion back on then starts
  // from the last letter, with nothing to replay. Otherwise a stop the path no longer has is dropped at once.
  const synced = motion === "reduced" ? chars : visited.slice(0, reached);
  if (synced !== visited) setVisited(synced);
  const shown = motion === "reduced" ? path.length : reached;

  // The path as it stands when a queued step fires, so typing on does not restart a step already waiting. Set in
  // the commit itself (a layout effect), so no timer can run between a new path rendering and the ref following it.
  const latest = useRef(chars);
  useLayoutEffect(() => {
    latest.current = chars;
  }, [chars]);
  // When the planchette last took a step, apart from how much of the path it shares: a word replaced before a step
  // has gone by (`B` becomes `A`) still waits out the rest of that step. Null until the first step, which is at once.
  const lastStep = useRef<number | null>(null);
  // Counts the steps taken. A step and a new path can land in one render (the text changed as the timer fired), and
  // then `reached` and `hasNext` are what they were; a step taken is a reason to look again, so it is a dependency.
  const [steps, setSteps] = useState(0);

  const hasNext = reached < path.length;
  useEffect(() => {
    if (motion === "reduced" || !hasNext) return;
    const wait = lastStep.current === null ? 0 : Math.max(0, stepMs - (Date.now() - lastStep.current));
    const timer = setTimeout(() => {
      lastStep.current = Date.now();
      // Read the path here, not inside the updater: the updater is a pure function of the stops seen and this path.
      const target = latest.current;
      setVisited((seen) => {
        const behind = sharedPrefix(seen, target);
        return behind < target.length ? target.slice(0, behind + 1) : seen.slice(0, behind);
      });
      setSteps((n) => n + 1);
    }, wait);
    return () => clearTimeout(timer);
  }, [motion, reached, hasNext, stepMs, steps]);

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
        {listed.map((match) => (
          <li key={match.key}>{match.label}</li>
        ))}
      </ul>
    </div>
  );
}

export default TalkingBoard;
