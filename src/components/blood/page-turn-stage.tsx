// The stage of a page turn (R07.7.2, redesigned Alt A): backlit frosted partition glass, up to four anatomical bloody
// handprints with organic wet edges and slow downward drag smears, a hand-slap cue for each, live stick-slip drips,
// then an organic crimson eclipse that covers and lifts cleanly over 2.7 s. Loaded on demand by page-turn.tsx. The
// layer is aria-hidden and inert and never takes a press; it ends on the store's timer cap (R07.7.7).

import { useEffect, useId, useMemo, useRef, useState } from "react";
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
const GLASS_NOTE = "Mind the glass. It was cleaned this evening.";

interface Elapsed {
  ms: number;
  /** The elapsed time at the first reading that showed the eclipse: when coverage began. Null before then. */
  wipeStart: number | null;
}

const reading = (previous: Elapsed | null, ms: number): Elapsed => ({
  ms,
  wipeStart: previous?.wipeStart ?? (ms >= SMEAR_AT_MS ? ms : null),
});

function useElapsed(turn: TurnState, store: PageTurnStore): Elapsed {
  const [elapsed, setElapsed] = useState(() => reading(null, store.now() - turn.startedAt));
  useEffect(() => {
    // The next boundary after what was rendered, not after what the clock says now: a render just before a boundary
    // whose effect runs past it must still come to that boundary at once (delay clamped to zero) and not skip it.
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
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const edgeFilterId = `nd-hand-edge-${uid}`;
  const smearFilterId = `nd-hand-smear-${uid}`;
  const frostFilterId = `nd-glass-frost-${uid}`;
  const { ms: elapsed, wipeStart } = useElapsed(turn, store);
  const phase = phaseAt(elapsed);
  const plan = useMemo(() => printPlan(turn.id), [turn.id]);
  const screen = useScreen();
  // A stage whose eclipse first shows too late to cover before the fade begins plays nothing: the page has already cut.
  const late = wipeStart !== null && !wipeCanFinish(wipeStart);
  // A guest who switches to Lights On or reduced motion mid-turn gets a cut (R07.7.5): no cover, no prints, no cue.
  const playing = presentation === "full" && motion === "full" && !late;

  // A turn that is not playing is over, not paused: it must not come back if the preference changes back.
  useEffect(() => {
    if (!playing) store.end(turn.id);
  }, [playing, store, turn.id]);

  // One hand-slap per print that has landed. Dispatched at least CUE_GAP_MS apart in real time so every slap voices.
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
        dripOrigins(p, screen, PRINT_W).map((o, k) => ({
          x: o.x,
          y: o.y,
          rate: k === 0 ? 6 : 5,
          drops: 3,
          key: `print-${i}-${k === 0 ? "a" : "b"}`,
        })),
      ),
    [plan, landedCount, screen],
  );

  if (!playing) return null;

  const landed = plan.slice(0, landedCount);
  const handSvg = handprint({ edgeFilterId, smearFilterId });

  return (
    <div data-slot="page-turn" data-phase={stageOf(phase)} data-prints={String(landedCount)} aria-hidden="true" inert>
      {/* Shared SVG filters for organic fluid handprint edges, ragged smear streaks, and frosted partition grain. */}
      <svg data-part="defs" focusable="false" width="0" height="0">
        <defs>
          <filter id={edgeFilterId} x="-15%" y="-15%" width="130%" height="135%" colorInterpolationFilters="sRGB">
            <feTurbulence type="fractalNoise" baseFrequency="0.042 0.055" numOctaves={4} seed={turn.id + 7} result="noise" />
            <feDisplacementMap in="SourceGraphic" in2="noise" scale="5" xChannelSelector="R" yChannelSelector="G" result="rough" />
            <feGaussianBlur in="rough" stdDeviation="0.5" result="soft" />
            <feSpecularLighting in="soft" surfaceScale="3" specularConstant="0.8" specularExponent="20" lightingColor="currentColor" result="spec">
              <fePointLight x="140" y="-40" z="140" />
            </feSpecularLighting>
            <feComposite in="spec" in2="rough" operator="in" result="specOn" />
            <feMerge>
              <feMergeNode in="rough" />
              <feMergeNode in="specOn" />
            </feMerge>
          </filter>
          <filter id={smearFilterId} x="-10%" y="-10%" width="120%" height="125%">
            <feTurbulence type="fractalNoise" baseFrequency="0.08 0.015" numOctaves={3} seed={turn.id + 14} result="n" />
            <feDisplacementMap in="SourceGraphic" in2="n" scale="5.5" xChannelSelector="R" yChannelSelector="G" />
          </filter>
          <filter id={frostFilterId} x="0%" y="0%" width="100%" height="100%">
            <feTurbulence type="fractalNoise" baseFrequency="0.65" numOctaves={3} stitchTiles="stitch" />
            <feColorMatrix type="saturate" values="0" />
          </filter>
        </defs>
      </svg>

      {/* Backlit frosted corridor partition glass (amber corridor light behind frost, no halo rings around hands). */}
      <div data-part="veil" />
      <div data-part="frost" style={{ filter: `url(#${frostFilterId})` }} />
      <div data-part="frame" />

      <BloodCanvas sources={sources} seed={turn.id} shine={false} maxDpr={1} config={{ maxBeads: 18, stick: 450, gravity: 155 }} />

      {landed.map((p, i) => (
        <i
          key={i}
          data-part="hand"
          style={
            {
              "--x": `${p.x}%`,
              "--y": `${p.y}%`,
              "--r": `${p.rotate}deg`,
              "--size": String(p.size),
              "--flip": p.mirrored ? "-1" : "1",
              "--drag": String(p.drag),
            } as CSSProperties
          }
        >
          {handSvg}
        </i>
      ))}

      {/* Organic crimson-to-obsidian eclipse veil (replaces the flat zig-zag wipe). */}
      <div data-part="wipe" />

      <p data-part="caption">{GLASS_NOTE}</p>
    </div>
  );
}
