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
import { nextChangeAfter, phaseAt, SMEAR_AT_MS, stageOf } from "./page-turn-timing";
import { dripOrigins, printPlan } from "./print-plan";
import "./page-turn.css";

const PRINT_W = Number.parseFloat(space["--nd-space-8"]);

function useElapsed(turn: TurnState, store: PageTurnStore): number {
  const [elapsed, setElapsed] = useState(() => store.now() - turn.startedAt);
  useEffect(() => {
    // The next boundary after what was rendered, not after what the clock says now: a render at 590 ms whose effect
    // runs at 610 ms must still come to the 600 ms boundary, at once (the delay clamps to zero), and not skip it.
    const next = nextChangeAfter(elapsed);
    if (next === null) return;
    const handle = setTimeout(() => setElapsed(store.now() - turn.startedAt), Math.max(0, next - (store.now() - turn.startedAt)));
    return () => clearTimeout(handle);
  }, [elapsed, store, turn]);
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
  const elapsed = useElapsed(turn, store);
  const phase = phaseAt(elapsed);
  const plan = useMemo(() => printPlan(turn.id), [turn.id]);
  const screen = useScreen();
  // A stage that first mounts after the smear has begun (a cold load of its chunk) would show a cover with nothing
  // to wipe from, so it plays nothing: the page has already cut.
  const [late] = useState(() => elapsed >= SMEAR_AT_MS);
  // A guest who switches to Lights On or reduced motion mid-turn gets a cut (R07.7.5): no cover, no prints, no cue.
  const playing = presentation === "full" && motion === "full" && !late;

  // A turn that is not playing is over, not paused: it must not come back if the preference changes back.
  useEffect(() => {
    if (!playing) store.end(turn.id);
  }, [playing, store, turn.id]);

  // One hand-slap per print that has landed; a stage that arrives late voices what it can (the engine's own gap applies).
  const voiced = useRef(0);
  const { play } = sound;
  useEffect(() => {
    if (!playing || phase.prints <= voiced.current) return;
    voiced.current = phase.prints;
    play("hand-slap");
  }, [playing, phase.prints, play]);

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
