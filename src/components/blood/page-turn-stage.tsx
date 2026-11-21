// The stage of a page turn (R07.7.2): up to four handprints on a whole-screen glass layer, a hand-slap cue for each,
// then a smear that crosses and covers, then the cover fades by opacity. Loaded on demand by page-turn.tsx. The
// layer is aria-hidden and inert and never takes a press; it ends on the store's timer cap (R07.7.7).

import { useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { useSound } from "../../sound/use-sound";
import { useFrightView } from "../../theme/fright";
import { space } from "../../theme/tokens";
import BloodCanvas from "./blood-canvas";
import type { Source } from "./blood-engine";
import { handprint } from "./handprint";
import type { PageTurnStore, TurnState } from "./page-turn";
import { cueDelay, nextChangeAfter, phaseAt, SMEAR_AT_MS, stageOf, wipeCanFinish } from "./page-turn-timing";
import { dripOrigins, printPlan } from "./print-plan";
import "./page-turn.css";

const PRINT_W = Number.parseFloat(space["--nd-space-8"]);

interface Elapsed {
  ms: number;
  /** The elapsed time at the first reading that showed the smear: when the wipe began to cross. Null before then. */
  wipeStart: number | null;
}

const reading = (previous: Elapsed | null, ms: number): Elapsed => ({
  ms,
  wipeStart: previous?.wipeStart ?? (ms >= SMEAR_AT_MS ? ms : null),
});

function useElapsed(turn: TurnState, store: PageTurnStore): Elapsed {
  const [elapsed, setElapsed] = useState(() => reading(null, store.now() - turn.startedAt));
  useEffect(() => {
    // The next boundary after what was rendered, not after what the clock says now: a render at 590 ms whose effect
    // runs at 610 ms must still come to the 600 ms boundary, at once (the delay clamps to zero), and not skip it.
    const next = nextChangeAfter(elapsed.ms);
    if (next === null) return;
    const handle = setTimeout(
      () => {
        const ms = store.now() - turn.startedAt;
        setElapsed((previous) => reading(previous, ms));
      },
      Math.max(0, next - (store.now() - turn.startedAt)),
    );
    return () => clearTimeout(handle);
  }, [elapsed.ms, store, turn]);
  return elapsed;
}

/** The viewport, for placing the drips on the hands; it follows a resize while the turn plays. */
function useScreen(): { w: number; h: number } {
  const [screen, setScreen] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }));
  useEffect(() => {
    const onResize = () => setScreen({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  return screen;
}

export interface PageTurnStageProps {
  turn: TurnState;
  store: PageTurnStore;
}

export default function PageTurnStage({ turn, store }: PageTurnStageProps) {
  const { presentation, motion } = useFrightView();
  const sound = useSound();
  const { ms: elapsed, wipeStart } = useElapsed(turn, store);
  const phase = phaseAt(elapsed);
  const plan = useMemo(() => printPlan(turn.id), [turn.id]);
  const screen = useScreen();
  // A stage whose smear first shows too late for the wipe to cross before the fade begins plays nothing: the page has
  // already cut. That is a cold load of the chunk past the smear, and equally a timer that ran from the cover straight
  // into the fade, which would start the wipe and the fade together and never cover the screen.
  const late = wipeStart !== null && !wipeCanFinish(wipeStart);
  // A guest who switches to Lights On or reduced motion mid-turn gets a cut (R07.7.5): no cover, no prints, no cue.
  const playing = presentation === "full" && motion === "full" && !late;

  // A turn that is not playing is over, not paused: it must not come back if the preference changes back.
  useEffect(() => {
    if (!playing) store.end(turn.id);
  }, [playing, store, turn.id]);

  // One hand-slap per print that has landed. The sound engine drops a cue that comes under its gap after the last one
  // played, and counts from when play() is called, not from when a print was due: so each slap is dispatched at least
  // CUE_GAP_MS after the one before it in real time, and one a first slap pushed late waits for its turn.
  const voiced = useRef(0);
  const lastVoicedAt = useRef<number | null>(null);
  const { play } = sound;
  useEffect(() => {
    if (!playing) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const voice = () => {
      timer = undefined;
      if (voiced.current >= phase.prints) return;
      const wait = cueDelay(lastVoicedAt.current, store.now());
      if (wait > 0) {
        timer = setTimeout(voice, wait);
        return;
      }
      voiced.current += 1;
      lastVoicedAt.current = store.now();
      play("hand-slap");
      voice();
    };
    voice();
    return () => clearTimeout(timer);
  }, [playing, phase.prints, play, store]);

  const landedCount = Math.min(phase.prints, plan.length);
  const sources = useMemo<Source[]>(
    () =>
      plan.slice(0, landedCount).flatMap((p, i) =>
        dripOrigins(p, screen, PRINT_W).map((o, k) => ({ x: o.x, y: o.y, rate: k === 0 ? 7 : 6, drops: 2, key: `print-${i}-${k === 0 ? "a" : "b"}` })),
      ),
    [plan, landedCount, screen],
  );

  if (!playing) return null;

  const landed = plan.slice(0, landedCount);
  return (
    <div data-slot="page-turn" data-phase={stageOf(phase)} aria-hidden="true" inert>
      <div data-part="veil" />
      <BloodCanvas sources={sources} seed={turn.id} shine={false} maxDpr={1} config={{ maxBeads: 12, stick: 500 }} />
      {landed.map((p, i) => (
        <i
          key={i}
          data-part="hand"
          style={{ "--x": `${p.x}%`, "--y": `${p.y}%`, "--r": `${p.rotate}deg`, "--size": String(p.size), "--flip": p.mirrored ? "-1" : "1" } as CSSProperties}
        >
          {handprint()}
        </i>
      ))}
      <div data-part="wipe" />
    </div>
  );
}
