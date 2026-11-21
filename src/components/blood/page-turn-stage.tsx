// The stage of a page turn (R07.7.2): up to four handprints on a whole-screen glass layer, a hand-slap cue for each,
// then a smear that crosses and covers, then the cover fades by opacity. Loaded on demand by page-turn.tsx. The
// layer is aria-hidden and inert and never takes a press; it ends on the store's timer cap (R07.7.7).

import { useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { handprint } from "../../features/search/hall-scenery";
import { useSound } from "../../sound/use-sound";
import { useFrightView } from "../../theme/fright";
import { space } from "../../theme/tokens";
import BloodCanvas from "./blood-canvas";
import type { Source } from "./blood-engine";
import type { PageTurnStore, TurnState } from "./page-turn";
import { nextChangeAfter, phaseAt } from "./page-turn-timing";
import { PALM_BOTTOM, PRINT_ASPECT, printPlan } from "./print-plan";
import "./page-turn.css";

const PRINT_W = Number.parseFloat(space["--nd-space-8"]);

function useElapsed(turn: TurnState, store: PageTurnStore): number {
  const [elapsed, setElapsed] = useState(() => store.now() - turn.startedAt);
  useEffect(() => {
    const at = store.now() - turn.startedAt;
    const next = nextChangeAfter(at);
    if (next === null) return;
    const handle = setTimeout(() => setElapsed(store.now() - turn.startedAt), Math.max(0, next - at));
    return () => clearTimeout(handle);
  }, [elapsed, store, turn]);
  return elapsed;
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
  const [screen] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }));

  // One hand-slap per print that has landed; a stage that arrives late voices what it can (the engine's own gap applies).
  const voiced = useRef(0);
  const { play } = sound;
  useEffect(() => {
    if (phase.prints <= voiced.current) return;
    voiced.current = phase.prints;
    play("hand-slap");
  }, [phase.prints, play]);

  const landed = plan.slice(0, phase.prints);
  const sources = useMemo<Source[]>(
    () =>
      landed.flatMap((p, i) => {
        const height = PRINT_W * p.size * PRINT_ASPECT;
        const x = (p.x / 100) * screen.w;
        const y = (p.y / 100) * screen.h - height / 2 + height * PALM_BOTTOM;
        return [
          { x: x - 9, y, rate: 7, drops: 2, key: `print-${i}-a` },
          { x: x + 11, y: y - 4, rate: 6, drops: 2, key: `print-${i}-b` },
        ];
      }),
    // `landed` is a prefix of the plan, so its length says when it changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [plan, landed.length, screen],
  );

  // A guest who switches to Lights On or reduced motion mid-turn gets a cut.
  if (presentation !== "full" || motion !== "full") return null;

  const stage = phase.fade ? "fade" : phase.smear ? "smear" : "cover";
  return (
    <div data-slot="page-turn" data-phase={stage} aria-hidden="true" inert>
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
